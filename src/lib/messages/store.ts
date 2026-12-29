/**
 * Contact-message storage, handling and delivery.
 *
 * Why this module exists: until Phase 1b the contact form wrote a row and
 * nothing ever read it. The functions below make the whole path explicit —
 * save, queue, attempt, retry, record, show — and every one of them takes a
 * `MessageStore`, so the same code that runs in a server action is exercised by
 * the tests against a real PostgreSQL engine (PGlite).
 *
 * Two invariants are structural, not aspirational:
 *
 *   1. **The message is saved before anything else happens.** Outbox rows are
 *      written afterwards, and a failure to queue is reported to the caller
 *      without touching the saved message.
 *   2. **Nothing is deleted.** There is no DELETE statement in this module. A
 *      message can be archived and reopened; its text, sender details and
 *      handling history survive.
 */
import { can, rolesWithPermission, type Actor } from "@/lib/rbac";
import { PROVIDER_NOT_CONFIGURED, type EmailTransport } from "./email";
import { bestEffort, isUniqueViolation } from "./resilience";
import { recipientsForCategory } from "./routing";
import {
  MESSAGE_CATEGORIES,
  canTransition,
  categoryLabel,
  isMessageCategory,
  isMessageStatus,
  newReference,
  referenceFor,
  type MessageCategory,
  type MessageStatus,
} from "./types";

/** The tiny query surface both drivers already provide. */
export interface MessageStore {
  query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T[]>;
}

export interface NewContactMessage {
  fullName: string;
  email: string;
  phone?: string | null;
  subject?: string | null;
  message: string;
  category: MessageCategory;
}

export interface SavedMessage {
  id: string;
  reference: string;
  queuedNotifications: number;
  /**
   * Secondary writes (timeline, queue) that failed. The message is still saved.
   * Each one is also written to `contact_message_write_failures` so an
   * administrator can see it, not just a caller who happened to be listening.
   */
  secondaryFailures: number;
  /** Which secondary writes failed, so a caller can log them by name. */
  failureKinds: WriteFailureKind[];
}

/* --------------------------------------------------- secondary write failures */

export type WriteFailureKind = "timeline" | "queue" | "activity";

export const WRITE_FAILURE_LABELS: Record<WriteFailureKind, string> = {
  timeline: "handling history",
  queue: "notification queue",
  activity: "activity log",
};

export interface WriteFailure {
  id: string;
  message_id: string | null;
  reference: string | null;
  kind: WriteFailureKind;
  detail: string | null;
  created_at: string;
  resolved_at: string | null;
}

/**
 * What may be written down about a failure.
 *
 * Only the error's class and code. `error.message` is deliberately excluded: a
 * database error can quote the statement, and this table is read by people, not
 * parsed by machines — it must never become a second copy of a private message
 * or of somebody's name, email or phone number.
 */
function safeFailureDetail(error: unknown): string {
  const name = error instanceof Error && error.name ? error.name : "Error";
  const code = (error as { code?: unknown } | null)?.code;
  const detail = typeof code === "string" ? `${name} ${code}` : name;
  return detail.slice(0, 120);
}

/**
 * Record that a secondary write failed. Best effort — the failure table can be
 * unreachable for exactly the reason the write failed — and never throws.
 *
 * When even this cannot be written, a single line goes to the server log with
 * the kind and the reference. The reference is a handle the visitor already
 * holds; no content, name, email or phone number is ever logged, and the
 * limitation (a lost record is lost) is documented in OPERATIONS.md.
 */
export async function recordWriteFailure(
  db: MessageStore,
  failure: { messageId: string | null; reference: string | null; kind: WriteFailureKind; error?: unknown },
): Promise<boolean> {
  try {
    await db.query(
      `INSERT INTO contact_message_write_failures (message_id, reference, kind, detail)
       VALUES ($1, $2, $3, $4)`,
      [failure.messageId, failure.reference, failure.kind, safeFailureDetail(failure.error)],
    );
    return true;
  } catch {
    console.error(
      `[messages] a ${failure.kind} write failed for message ${failure.reference ?? "(unknown reference)"} ` +
        "and could not be recorded; the message itself is saved",
    );
    return false;
  }
}

/** Unresolved secondary-write failures, newest first. */
export async function listWriteFailures(db: MessageStore, limit = 20): Promise<WriteFailure[]> {
  return db.query<WriteFailure>(
    `SELECT id, message_id, reference, kind, detail, created_at, resolved_at
       FROM contact_message_write_failures
      WHERE resolved_at IS NULL
      ORDER BY created_at DESC
      LIMIT $1`,
    [limit],
  );
}

/** How many secondary-write failures are still unresolved. */
export async function writeFailureCount(db: MessageStore): Promise<number> {
  const rows = await db.query<{ count: number | string }>(
    `SELECT count(*)::int AS count FROM contact_message_write_failures WHERE resolved_at IS NULL`,
  );
  return Number(rows[0]?.count ?? 0);
}

/** The failures recorded against one message, newest first. */
export async function writeFailuresForMessage(db: MessageStore, messageId: string): Promise<WriteFailure[]> {
  return db.query<WriteFailure>(
    `SELECT id, message_id, reference, kind, detail, created_at, resolved_at
       FROM contact_message_write_failures
      WHERE message_id = $1
      ORDER BY created_at DESC`,
    [messageId],
  );
}

/**
 * Mark failures as reviewed. The record is kept — this is an acknowledgement,
 * not a deletion — and the administrator who reviewed it is stored.
 */
export async function resolveWriteFailures(
  db: MessageStore,
  input: { ids: string[]; actorId: string | null },
): Promise<number> {
  if (input.ids.length === 0) return 0;
  const rows = await db.query<{ id: string }>(
    `UPDATE contact_message_write_failures
        SET resolved_at = now(), resolved_by = $2
      WHERE resolved_at IS NULL AND id = ANY($1::uuid[])
      RETURNING id`,
    [input.ids, input.actorId],
  );
  return rows.length;
}

/* ------------------------------------------------------------------ saving */

/**
 * Save one contact message and queue its notification.
 *
 * The reference is derived from the id before the insert, so a single INSERT is
 * enough and the visitor is never shown a reference that does not exist.
 */
export async function createContactMessage(
  db: MessageStore,
  input: NewContactMessage,
): Promise<SavedMessage> {
  const category = isMessageCategory(input.category) ? input.category : "general";

  /*
   * 80 bits, so a collision is about 1 in six billion at 20 million messages —
   * but "very unlikely" is not "impossible", and the unique index is the real
   * guarantee. Three independent attempts make a collision a non-event rather
   * than an error the visitor would see.
   */
  let id = "";
  let reference = "";
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    id = crypto.randomUUID();
    reference = newReference();
    try {
      await db.query(
        `INSERT INTO contact_messages
           (id, full_name, email, phone, subject, message, category, reference, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'new')`,
        [
          id,
          input.fullName,
          input.email,
          input.phone ?? null,
          input.subject ?? categoryLabel(category),
          input.message,
          category,
          reference,
        ],
      );
      break;
    } catch (error) {
      const collided = isUniqueViolation(error) && /reference/i.test(String(error));
      if (!collided || attempt === 3) throw error;
      // A different id yields a different reference; try again.
    }
  }

  /*
   * Everything below is secondary. The message is already saved, so a failure
   * here is recorded as a missing timeline entry — never as a failed submission.
   *
   * Each failure is written to `contact_message_write_failures` so the office
   * sees it in the inbox, and counted here so the caller can log it. A failure
   * to record the failure does not change either answer: the message is saved.
   */
  const failureKinds: WriteFailureKind[] = [];
  const received = await bestEffort(() =>
    db.query(
      `INSERT INTO contact_message_events (message_id, action, to_status, detail)
       VALUES ($1, 'message.received', 'new', $2)`,
      [id, `Saved with reference ${reference}`],
    ),
  );
  if (!received) failureKinds.push("timeline");

  let queued = 0;
  let queueError: unknown = null;
  try {
    /*
     * The queue writes its own timeline entries; those are collector-supplied
     * failures too, so a timeline outage is reported as a timeline outage
     * rather than disguised as a queue outage.
     */
    queued = await enqueueNotifications(db, { id, reference, category }, failureKinds);
  } catch (error) {
    /*
     * The message is already saved. A queue failure must never lose it or turn
     * a successful submission into an error the visitor sees; the inbox shows
     * "no notification queued" and an administrator can queue one manually.
     */
    queueError = error;
    failureKinds.push("queue");
    await bestEffort(() =>
      db.query(
        `INSERT INTO contact_message_events (message_id, action, detail)
         VALUES ($1, 'delivery.queue_failed', 'The notification could not be queued. The message itself is saved.')`,
        [id],
      ),
    );
  }

  /*
   * One record per kind, so a single outage does not fill the inbox with
   * duplicates, and the administrator sees *what* failed rather than a count.
   */
  const kinds = [...new Set(failureKinds)];
  for (const kind of kinds) {
    await recordWriteFailure(db, {
      messageId: id,
      reference,
      kind,
      error: kind === "queue" && queueError ? queueError : new Error(`${kind} write rejected`),
    });
  }

  return {
    id,
    reference,
    queuedNotifications: queued,
    secondaryFailures: kinds.length,
    failureKinds: kinds,
  };
}

/**
 * Queue the church's notification copy. Idempotent: `dedupe_key` is unique per
 * (message, kind, recipient), so calling this twice creates one row and a
 * replayed request cannot produce a duplicate email.
 */
export async function enqueueNotifications(
  db: MessageStore,
  message: { id: string; reference: string; category: MessageCategory | string },
  /**
   * Optional collector: a failure to write the "queued" timeline entry is a
   * *timeline* failure, not a queue failure, and the caller decides what to do
   * with it.
   */
  failureKinds?: WriteFailureKind[],
): Promise<number> {
  let queued = 0;
  for (const target of recipientsForCategory(message.category)) {
    const dedupe = `${message.id}:notification:${target.recipient}`;
    const rows = await db.query<{ id: string }>(
      `INSERT INTO message_outbox (message_id, recipient, dedupe_key, kind, channel)
       VALUES ($1, $2, $3, 'notification', 'email')
       ON CONFLICT (dedupe_key) DO NOTHING
       RETURNING id`,
      [message.id, target.recipient, dedupe],
    );
    if (rows.length > 0) {
      queued += 1;
      const logged = await bestEffort(() =>
        db.query(
          `INSERT INTO contact_message_events (message_id, action, detail)
           VALUES ($1, 'delivery.queued', $2)`,
          [message.id, `Notification queued for ${target.recipient}`],
        ),
      );
      if (!logged) failureKinds?.push("timeline");
    }
  }
  return queued;
}

/* ----------------------------------------------------------------- reading */

export interface MessageListFilters {
  search?: string;
  status?: string;
  category?: string;
  unreadOnly?: boolean;
  /** Inclusive `YYYY-MM-DD`, interpreted in the church's timezone by the caller. */
  from?: string | null;
  to?: string | null;
  limit?: number;
}

export interface MessageListRow {
  id: string;
  reference: string | null;
  full_name: string;
  email: string;
  subject: string | null;
  message: string;
  category: string | null;
  status: string;
  created_at: string;
  first_read_at: string | null;
  assigned_name: string | null;
  notifications_total: number;
  notifications_sent: number;
  notifications_pending: number;
  notifications_failed: number;
}

const LIST_COLUMNS = `
  m.id, m.reference, m.full_name, m.email, m.subject, m.message, m.category,
  m.status, m.created_at, m.first_read_at, m.updated_at,
  p.full_name AS assigned_name,
  COALESCE(o.total, 0)::int   AS notifications_total,
  COALESCE(o.sent, 0)::int    AS notifications_sent,
  COALESCE(o.pending, 0)::int AS notifications_pending,
  COALESCE(o.failed, 0)::int  AS notifications_failed`;

const OUTBOX_AGGREGATE = `
  LEFT JOIN LATERAL (
    SELECT count(*) AS total,
           count(*) FILTER (WHERE w.state = 'sent') AS sent,
           count(*) FILTER (WHERE w.state IN ('pending', 'sending')) AS pending,
           count(*) FILTER (WHERE w.state IN ('failed', 'abandoned')) AS failed
      FROM message_outbox w
     WHERE w.message_id = m.id
  ) o ON TRUE`;

export async function listMessages(
  db: MessageStore,
  filters: MessageListFilters = {},
): Promise<MessageListRow[]> {
  const search = (filters.search ?? "").trim();
  const status = isMessageStatus(filters.status) ? filters.status : "";
  const category = isMessageCategory(filters.category) ? filters.category : "";
  const unreadOnly = filters.unreadOnly === true;
  const from = filters.from || null;
  const to = filters.to || null;
  const limit = Math.min(Math.max(filters.limit ?? 100, 1), 200);

  return db.query<MessageListRow>(
    `SELECT ${LIST_COLUMNS}
       FROM contact_messages m
       LEFT JOIN profiles p ON p.id = m.assigned_to
       ${OUTBOX_AGGREGATE}
      WHERE ($1 = ''
             OR m.full_name ILIKE '%' || $1 || '%'
             OR m.email ILIKE '%' || $1 || '%'
             OR COALESCE(m.subject, '') ILIKE '%' || $1 || '%'
             OR m.reference ILIKE '%' || $1 || '%')
        AND ($2 = '' OR m.status = $2)
        AND ($3 = '' OR m.category = $3)
        AND ($4 = false OR m.first_read_at IS NULL)
        AND ($5::timestamptz IS NULL OR m.created_at >= $5::timestamptz)
        AND ($6::timestamptz IS NULL OR m.created_at < ($6::timestamptz + interval '1 day'))
      ORDER BY (m.status = 'archived') ASC, m.created_at DESC
      LIMIT $7`,
    [search, status, category, unreadOnly, from, to, limit],
  );
}

export interface MessageCounts {
  total: number;
  unread: number;
  new: number;
  inProgress: number;
  responded: number;
  archived: number;
  deliveryFailed: number;
  deliveryPending: number;
}

export async function messageCounts(db: MessageStore): Promise<MessageCounts> {
  const rows = await db.query<{
    total: number;
    unread: number;
    new: number;
    in_progress: number;
    responded: number;
    archived: number;
    delivery_failed: number;
    delivery_pending: number;
  }>(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE m.first_read_at IS NULL)::int AS unread,
            count(*) FILTER (WHERE m.status = 'new')::int AS new,
            count(*) FILTER (WHERE m.status = 'in_progress')::int AS in_progress,
            count(*) FILTER (WHERE m.status = 'responded')::int AS responded,
            count(*) FILTER (WHERE m.status = 'archived')::int AS archived,
            COALESCE((SELECT count(*) FROM message_outbox w
                       WHERE w.state IN ('failed', 'abandoned')), 0)::int AS delivery_failed,
            COALESCE((SELECT count(*) FROM message_outbox w
                       WHERE w.state IN ('pending', 'sending')), 0)::int AS delivery_pending
       FROM contact_messages m`,
  );
  const row = rows[0];
  return {
    total: row?.total ?? 0,
    unread: row?.unread ?? 0,
    new: row?.new ?? 0,
    inProgress: row?.in_progress ?? 0,
    responded: row?.responded ?? 0,
    archived: row?.archived ?? 0,
    deliveryFailed: row?.delivery_failed ?? 0,
    deliveryPending: row?.delivery_pending ?? 0,
  };
}

export interface MessageDetail extends MessageListRow {
  phone: string | null;
  assigned_to: string | null;
  responded_at: string | null;
  archived_at: string | null;
}

export async function getMessage(db: MessageStore, id: string): Promise<MessageDetail | null> {
  const rows = await db.query<MessageDetail>(
    `SELECT ${LIST_COLUMNS}, m.phone, m.assigned_to, m.responded_at, m.archived_at
       FROM contact_messages m
       LEFT JOIN profiles p ON p.id = m.assigned_to
       ${OUTBOX_AGGREGATE}
      WHERE m.id = $1
      LIMIT 1`,
    [id],
  );
  return rows[0] ?? null;
}

export interface MessageNote {
  id: string;
  body: string;
  created_at: string;
  author_name: string | null;
}

export async function getNotes(db: MessageStore, messageId: string): Promise<MessageNote[]> {
  return db.query<MessageNote>(
    `SELECT n.id, n.body, n.created_at, p.full_name AS author_name
       FROM contact_message_notes n
       LEFT JOIN profiles p ON p.id = n.author_id
      WHERE n.message_id = $1
      ORDER BY n.created_at ASC`,
    [messageId],
  );
}

export interface MessageEvent {
  id: string;
  action: string;
  from_status: string | null;
  to_status: string | null;
  detail: string | null;
  created_at: string;
  actor_name: string | null;
}

export async function getTimeline(db: MessageStore, messageId: string): Promise<MessageEvent[]> {
  return db.query<MessageEvent>(
    `SELECT e.id, e.action, e.from_status, e.to_status, e.detail, e.created_at,
            p.full_name AS actor_name
       FROM contact_message_events e
       LEFT JOIN profiles p ON p.id = e.actor_id
      WHERE e.message_id = $1
      ORDER BY e.created_at ASC`,
    [messageId],
  );
}

/* ---------------------------------------------------------------- handling */

/**
 * Record that an authorised administrator opened the message.
 *
 * Idempotent: the timestamp is written once, so "first read at" stays truthful
 * and repeatedly opening a message does not spam the history.
 */
export async function markRead(db: MessageStore, id: string, actor: Actor): Promise<boolean> {
  /*
   * The update is conditional on the message being unread, so the number of
   * affected rows is itself the answer to "was this the first read?" — RETURNING
   * cannot tell us, because it evaluates the new row.
   */
  const rows = await db.query<{ id: string }>(
    `UPDATE contact_messages
        SET first_read_at = now(),
            updated_at = now()
      WHERE id = $1 AND first_read_at IS NULL
      RETURNING id`,
    [id],
  );
  const wasUnread = rows.length > 0;
  if (!wasUnread) {
    const exists = await db.query<{ id: string }>(`SELECT id FROM contact_messages WHERE id = $1`, [id]);
    if (exists.length === 0) return false;
  }
  if (wasUnread) {
    await db.query(
      `INSERT INTO contact_message_events (message_id, actor_id, action, detail)
       VALUES ($1, $2, 'message.read', 'Opened by an administrator')`,
      [id, actor.id],
    );
  }
  return true;
}

export class MessageActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MessageActionError";
  }
}

export async function setStatus(
  db: MessageStore,
  id: string,
  next: MessageStatus,
  actor: Actor,
): Promise<void> {
  const rows = await db.query<{ status: string }>(
    `SELECT status FROM contact_messages WHERE id = $1`,
    [id],
  );
  const current = rows[0];
  if (!current) throw new MessageActionError("Message not found.");
  if (!canTransition(current.status, next)) {
    throw new MessageActionError(
      `A message cannot move from ${current.status} to ${next}.`,
    );
  }

  await db.query(
    `UPDATE contact_messages
        SET status = $2,
            responded_at = CASE WHEN $2 = 'responded' THEN COALESCE(responded_at, now()) ELSE responded_at END,
            archived_at  = CASE WHEN $2 = 'archived'  THEN COALESCE(archived_at, now())  ELSE archived_at END,
            handled_by   = CASE WHEN $2 = 'responded' THEN $3 ELSE handled_by END,
            updated_at   = now()
      WHERE id = $1`,
    [id, next, actor.id],
  );

  await db.query(
    `INSERT INTO contact_message_events (message_id, actor_id, action, from_status, to_status, detail)
     VALUES ($1, $2, 'message.status', $3, $4, $5)`,
    [id, actor.id, current.status, next, `Marked ${next.replace("_", " ")}`],
  );
}

/**
 * Assign a message to an administrator. `assigneeId` must be an active
 * administrator whose role carries `messages.manage`; an arbitrary profile id is
 * refused, so a crafted request cannot attach a member to a private message.
 */
export async function assignMessage(
  db: MessageStore,
  id: string,
  assigneeId: string | null,
  actor: Actor,
  eligibleRoles: readonly string[],
): Promise<string | null> {
  let assigneeName: string | null = null;

  if (assigneeId) {
    const rows = await db.query<{ id: string; full_name: string }>(
      `SELECT id, full_name
         FROM profiles
        WHERE id = $1
          AND status = 'active'
          AND role = ANY($2::text[])`,
      [assigneeId, [...eligibleRoles]],
    );
    const assignee = rows[0];
    if (!assignee) throw new MessageActionError("That administrator cannot be assigned messages.");
    assigneeName = assignee.full_name;
  }

  const rows = await db.query<{ id: string }>(
    `UPDATE contact_messages
        SET assigned_to = $2, updated_at = now()
      WHERE id = $1
      RETURNING id`,
    [id, assigneeId],
  );
  if (rows.length === 0) throw new MessageActionError("Message not found.");

  await db.query(
    `INSERT INTO contact_message_events (message_id, actor_id, action, detail)
     VALUES ($1, $2, 'message.assigned', $3)`,
    [id, actor.id, assigneeName ? `Assigned to ${assigneeName}` : "Unassigned"],
  );
  return assigneeName;
}

export async function setCategory(
  db: MessageStore,
  id: string,
  category: MessageCategory,
  actor: Actor,
): Promise<void> {
  if (!isMessageCategory(category)) throw new MessageActionError("Unknown category.");
  const rows = await db.query<{ id: string }>(
    `UPDATE contact_messages SET category = $2, updated_at = now() WHERE id = $1 RETURNING id`,
    [id, category],
  );
  if (rows.length === 0) throw new MessageActionError("Message not found.");
  await db.query(
    `INSERT INTO contact_message_events (message_id, actor_id, action, detail)
     VALUES ($1, $2, 'message.category', $3)`,
    [id, actor.id, `Category set to ${categoryLabel(category)}`],
  );
}

export async function addNote(
  db: MessageStore,
  id: string,
  body: string,
  actor: Actor,
): Promise<void> {
  const text = body.trim();
  if (text.length < 2) throw new MessageActionError("Please write a note first.");
  if (text.length > 4000) throw new MessageActionError("Please keep the note under 4,000 characters.");
  const exists = await db.query<{ id: string }>(`SELECT id FROM contact_messages WHERE id = $1`, [id]);
  if (exists.length === 0) throw new MessageActionError("Message not found.");
  await db.query(
    `INSERT INTO contact_message_notes (message_id, author_id, body) VALUES ($1, $2, $3)`,
    [id, actor.id, text],
  );
  await db.query(
    `INSERT INTO contact_message_events (message_id, actor_id, action, detail)
     VALUES ($1, $2, 'message.note', 'Internal note added')`,
    [id, actor.id],
  );
}

export interface Assignee {
  id: string;
  full_name: string;
}

/** Administrators who may be given a message; used to build the picker. */
export async function eligibleAssignees(
  db: MessageStore,
  eligibleRoles: readonly string[],
): Promise<Assignee[]> {
  return db.query<Assignee>(
    `SELECT id, full_name
       FROM profiles
      WHERE status = 'active' AND role = ANY($1::text[])
      ORDER BY full_name ASC`,
    [[...eligibleRoles]],
  );
}

/* ----------------------------------------------------------------- delivery */

export interface OutboxRow {
  id: string;
  message_id: string;
  dedupe_key: string;
  recipient: string;
  kind: string;
  channel: string;
  state: string;
  attempts: number;
  max_attempts: number;
  next_attempt_at: string;
  claimed_at: string | null;
  sent_at: string | null;
  last_error: string | null;
  provider_message_id: string | null;
  created_at: string;
}

export async function notificationsFor(
  db: MessageStore,
  messageId: string,
): Promise<OutboxRow[]> {
  return db.query<OutboxRow>(
    `SELECT id, message_id, dedupe_key, recipient, kind, channel, state, attempts, max_attempts,
            next_attempt_at, claimed_at, sent_at, last_error, provider_message_id, created_at
       FROM message_outbox
      WHERE message_id = $1
      ORDER BY created_at ASC`,
    [messageId],
  );
}

/**
 * Exponential backoff, in seconds: 1 min, 5 min, 15 min, 1 h, 6 h, then 6 h.
 * Exported so the tests assert the policy rather than trusting it.
 */
export function backoffSeconds(attempts: number): number {
  const schedule = [60, 300, 900, 3600, 21600];
  if (attempts <= 0) return schedule[0];
  return schedule[Math.min(attempts, schedule.length) - 1];
}

/** Claim due rows atomically. A claimed row is `sending`, so a second worker skips it. */
export async function claimDue(
  db: MessageStore,
  now: Date,
  limit = 10,
): Promise<OutboxRow[]> {
  return db.query<OutboxRow>(
    `WITH due AS (
       SELECT id
         FROM message_outbox
        WHERE state IN ('pending', 'failed')
          AND next_attempt_at <= $1
        ORDER BY next_attempt_at ASC
        FOR UPDATE SKIP LOCKED
        LIMIT $2
     )
     UPDATE message_outbox o
        SET state = 'sending',
            attempts = o.attempts + 1,
            claimed_at = $1,
            updated_at = $1
       FROM due
      WHERE o.id = due.id
      RETURNING o.id, o.message_id, o.dedupe_key, o.recipient, o.kind, o.channel, o.state, o.attempts,
                o.max_attempts, o.next_attempt_at, o.claimed_at, o.sent_at, o.last_error,
                o.provider_message_id, o.created_at`,
    [now.toISOString(), limit],
  );
}

/** Recover rows left `sending` by a crash or a timeout, so they are retried. */
export async function reclaimStale(
  db: MessageStore,
  now: Date,
  staleAfterSeconds = 900,
): Promise<number> {
  const cutoff = new Date(now.getTime() - staleAfterSeconds * 1000).toISOString();
  const rows = await db.query<{ id: string }>(
    `UPDATE message_outbox
        SET state = CASE WHEN attempts >= max_attempts THEN 'abandoned' ELSE 'failed' END,
            last_error = 'Delivery was interrupted before it completed.',
            next_attempt_at = $1,
            updated_at = $1
      WHERE state = 'sending'
        AND claimed_at < $2
      RETURNING id`,
    [now.toISOString(), cutoff],
  );
  return rows.length;
}

export interface DeliveryReport {
  providerConfigured: boolean;
  claimed: number;
  sent: number;
  failed: number;
  abandoned: number;
  reason?: string;
}

/**
 * Attempt every notification that is due.
 *
 * With no transport configured (the current state), this returns immediately and
 * leaves every row exactly where it is — pending, not failed, not lost. That is
 * the difference between "the church has not chosen a provider yet" and "the
 * church's messages failed".
 *
 * **Delivery semantics, stated precisely.** This is *at-most-once claiming* and
 * *at-least-once attempting*:
 *
 *   • claiming is atomic (`FOR UPDATE SKIP LOCKED`), so two workers never work
 *     the same row at the same time;
 *   • a crash *after* the provider accepts a message but *before* the row is
 *     marked `sent` leaves it `sending`. `reclaimStale()` returns it to the
 *     queue, so it will be attempted again — and a duplicate email is possible;
 *   • therefore the system does **not** promise exactly-once email delivery;
 *   • the outbox row's `dedupe_key` is passed to the transport as
 *     `idempotencyKey`. A provider that honours idempotency keys will drop the
 *     duplicate; a provider that does not will send twice. That is a property of
 *     the provider, and it is why no "exactly once" claim is made anywhere.
 *
 * The message itself is never at risk in any of these cases: it was saved before
 * the queue existed, and delivery only ever changes outbox rows.
 */
export async function deliverDue(
  db: MessageStore,
  options: { transport: EmailTransport | null; now?: Date; limit?: number },
): Promise<DeliveryReport> {
  const now = options.now ?? new Date();
  const transport = options.transport;
  if (!transport) {
    return {
      providerConfigured: false,
      claimed: 0,
      sent: 0,
      failed: 0,
      abandoned: 0,
      reason: PROVIDER_NOT_CONFIGURED,
    };
  }

  await reclaimStale(db, now);
  const claimed = await claimDue(db, now, options.limit ?? 10);
  const report: DeliveryReport = {
    providerConfigured: true,
    claimed: claimed.length,
    sent: 0,
    failed: 0,
    abandoned: 0,
  };
  if (claimed.length === 0) return report;

  const messageIds = [...new Set(claimed.map((row) => row.message_id))];
  const messages = await db.query<{
    id: string;
    reference: string | null;
    full_name: string;
    email: string;
    phone: string | null;
    subject: string | null;
    message: string;
    category: string | null;
    created_at: string;
  }>(
    `SELECT id, reference, full_name, email, phone, subject, message, category, created_at
       FROM contact_messages
      WHERE id = ANY($1::uuid[])`,
    [messageIds],
  );
  const byId = new Map(messages.map((message) => [message.id, message]));

  for (const row of claimed) {
    const message = byId.get(row.message_id);
    const reference = message?.reference ?? referenceFor(row.message_id);

    if (!message) {
      await failNotification(db, row, now, "The message no longer exists.", report);
      continue;
    }

    try {
      const result = await transport.send({
        to: row.recipient,
        subject: `[OECI ${reference}] ${categoryLabel(message.category)} — ${message.full_name}`,
        text: composeNotificationText(message, reference),
        replyTo: message.email,
        reference,
        /*
         * Stable for the life of this notification, so a provider that supports
         * idempotency keys collapses a duplicate caused by a crash between "the
         * provider accepted it" and "the database recorded it".
         */
        idempotencyKey: row.dedupe_key,
      });
      await db.query(
        `UPDATE message_outbox
            SET state = 'sent', sent_at = $2, provider_message_id = $3,
                last_error = NULL, updated_at = $2
          WHERE id = $1`,
        [row.id, now.toISOString(), result.providerMessageId ?? null],
      );
      await db.query(
        `INSERT INTO contact_message_events (message_id, action, detail)
         VALUES ($1, 'delivery.sent', $2)`,
        [row.message_id, `Notification sent to ${row.recipient} (attempt ${row.attempts})`],
      );
      report.sent += 1;
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Unknown delivery error";
      await failNotification(db, row, now, reason, report);
    }
  }

  return report;
}

/** Shared failure path: backoff, abandon, history. Never the message itself. */
async function failNotification(
  db: MessageStore,
  row: OutboxRow,
  now: Date,
  reason: string,
  report: DeliveryReport,
): Promise<void> {
  const exhausted = row.attempts >= row.max_attempts;
  const next = new Date(now.getTime() + backoffSeconds(row.attempts) * 1000);
  await db.query(
    `UPDATE message_outbox
        SET state = $2,
            last_error = $3,
            next_attempt_at = $4,
            updated_at = $5
      WHERE id = $1`,
    [row.id, exhausted ? "abandoned" : "failed", reason.slice(0, 500), next.toISOString(), now.toISOString()],
  );
  await db.query(
    `INSERT INTO contact_message_events (message_id, action, detail)
     VALUES ($1, $2, $3)`,
    [
      row.message_id,
      exhausted ? "delivery.abandoned" : "delivery.failed",
      exhausted
        ? `Notification to ${row.recipient} abandoned after ${row.attempts} attempt(s). The message is still saved.`
        : `Notification to ${row.recipient} failed (attempt ${row.attempts}): ${reason.slice(0, 200)}`,
    ],
  );
  if (exhausted) report.abandoned += 1;
  else report.failed += 1;
}

/**
 * An administrator asks for another attempt. This only clears the backoff; it
 * cannot invent a provider, and with none configured the row stays pending and
 * the UI says so.
 */
export async function requestDeliveryRetry(
  db: MessageStore,
  outboxId: string,
  actor: Actor,
  now = new Date(),
): Promise<boolean> {
  const rows = await db.query<{ id: string; message_id: string; state: string }>(
    `UPDATE message_outbox
        SET state = 'pending', next_attempt_at = $2, updated_at = $2
      WHERE id = $1 AND state IN ('failed', 'abandoned', 'pending')
      RETURNING id, message_id, state`,
    [outboxId, now.toISOString()],
  );
  const row = rows[0];
  if (!row) return false;
  await db.query(
    `INSERT INTO contact_message_events (message_id, actor_id, action, detail)
     VALUES ($1, $2, 'delivery.retry_requested', 'An administrator asked for another delivery attempt')`,
    [row.message_id, actor.id],
  );
  return true;
}

export interface DeliveryHealth {
  pending: number;
  sending: number;
  sent: number;
  failed: number;
  abandoned: number;
}

export async function deliveryHealth(db: MessageStore): Promise<DeliveryHealth> {
  const rows = await db.query<DeliveryHealth>(
    `SELECT count(*) FILTER (WHERE state = 'pending')::int   AS pending,
            count(*) FILTER (WHERE state = 'sending')::int   AS sending,
            count(*) FILTER (WHERE state = 'sent')::int      AS sent,
            count(*) FILTER (WHERE state = 'failed')::int    AS failed,
            count(*) FILTER (WHERE state = 'abandoned')::int AS abandoned
       FROM message_outbox`,
  );
  const row = rows[0];
  return {
    pending: row?.pending ?? 0,
    sending: row?.sending ?? 0,
    sent: row?.sent ?? 0,
    failed: row?.failed ?? 0,
    abandoned: row?.abandoned ?? 0,
  };
}

/**
 * The text of the notification. Plain text, complete enough for the office to
 * act on, and carrying the reference in the subject line as well as the body.
 */
export function composeNotificationText(
  message: {
    reference: string | null;
    full_name: string;
    email: string;
    phone: string | null;
    subject: string | null;
    message: string;
    category: string | null;
    created_at: string;
  },
  reference: string,
): string {
  return [
    "A new message has been submitted through the church website.",
    "",
    `Reference:  ${reference}`,
    `Category:   ${categoryLabel(message.category)}`,
    `Received:   ${message.created_at}`,
    "",
    `From:       ${message.full_name}`,
    `Email:      ${message.email}`,
    `Phone:      ${message.phone ?? "not given"}`,
    "",
    "Message",
    "-------",
    message.message,
    "",
    "Handle it in the administrator inbox: /admin/messages",
    "",
    "Do not forward this message outside the church office.",
  ].join("\n");
}

/* --------------------------------------------------------------- permissions */

/** The single permission that governs the inbox. */
export const MESSAGES_PERMISSION = "messages.manage" as const;

export function canManageMessages(actor: Actor | null | undefined): boolean {
  return can(actor, MESSAGES_PERMISSION) || actor?.role === "super_admin";
}

/** Categories available to the visitor, exported for the form and the tests. */
export const CATEGORY_OPTIONS = MESSAGE_CATEGORIES.map((category) => ({
  value: category.key,
  label: category.label,
}));

/**
 * Notify active staff who are authorised to handle contact messages.
 *
 * Each recipient sees only their own account-scoped alert. The body contains
 * a reference and an admin link — never the visitor's name, email address,
 * phone number or message text. The inbox remains the source of truth if this
 * secondary notification write fails.
 *
 * Repeated calls for the same message are harmless in the retry path: the
 * profile/kind/href existence check prevents a second stored notification.
 */
export async function notifyMessageHandlers(
  db: MessageStore,
  input: { id: string; reference: string },
): Promise<number> {
  const eligibleRoles = rolesWithPermission("messages.manage");
  if (eligibleRoles.length === 0) return 0;

  const href = "/admin/messages/" + input.id;
  const body =
    "A new website contact message is waiting in the administrator inbox. Reference: " +
    input.reference + ".";

  const rows = await db.query<{ id: string }>(
    `INSERT INTO notifications (profile_id, kind, title, body, href)
     SELECT p.id, 'contact_message', 'New contact message', $1, $2
       FROM profiles p
      WHERE p.status = 'active'
        AND p.role = ANY($3::text[])
        AND NOT EXISTS (
          SELECT 1
            FROM notifications n
           WHERE n.profile_id = p.id
             AND n.kind = 'contact_message'
             AND n.href = $2
        )
     RETURNING id`,
    [body, href, eligibleRoles],
  );
  return rows.length;
}
