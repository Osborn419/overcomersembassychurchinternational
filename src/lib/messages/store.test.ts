/**
 * Phase 1b tests — contact message reliability.
 *
 * These run against a real PostgreSQL engine (in-memory PGlite) with the actual
 * migrations applied, not against a mock. That matters here: the whole phase is
 * about what the database does when something else fails, so a fake database
 * would test nothing worth knowing.
 *
 * Every message used here is synthetic. The one genuine message in production is
 * never read, copied or reproduced by this file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "@/lib/db/schema";
import {
  ForbiddenError,
  permissionsForRole,
  requirePermission,
  rolesWithPermission,
  type Actor,
  type RoleKey,
} from "@/lib/rbac";
import {
  addNote,
  assignMessage,
  backoffSeconds,
  canManageMessages,
  claimDue,
  composeNotificationText,
  createContactMessage,
  deliverDue,
  deliveryHealth,
  eligibleAssignees,
  enqueueNotifications,
  getMessage,
  getNotes,
  getTimeline,
  listMessages,
  listWriteFailures,
  markRead,
  messageCounts,
  notificationsFor,
  notifyMessageHandlers,
  requestDeliveryRetry,
  recordWriteFailure,
  resolveWriteFailures,
  setCategory,
  setStatus,
  writeFailureCount,
  writeFailuresForMessage,
  type MessageStore,
} from "./store";
import { emailProviderStatus, type EmailTransport } from "./email";
import { REFERENCE_LENGTH, REFERENCE_PATTERN, newReference, referenceFor } from "./types";
import { bestEffort, isUniqueViolation } from "./resilience";
import { recipientsForCategory } from "./routing";

async function transientDb(): Promise<{ db: MessageStore; close: () => Promise<void> }> {
  const pg = await PGlite.create();
  const db: MessageStore = {
    async query<T = Record<string, unknown>>(sql: string, params: readonly unknown[] = []) {
      const result = await pg.query(sql, params as unknown[]);
      return result.rows as T[];
    },
  };
  for (const migration of MIGRATIONS) {
    await pg.exec(migration.sql);
  }
  return { db, close: () => pg.close() };
}

function actor(id: string, role: RoleKey, overrides: Partial<Actor> = {}): Actor {
  return {
    id,
    email: `${role}@example.test`,
    fullName: `${role} account`,
    role,
    status: "active",
    leaderboardConsent: false,
    mfaEnabled: true,
    permissions: permissionsForRole(role),
    ...overrides,
  };
}

async function addProfile(
  db: MessageStore,
  input: { email: string; fullName: string; role?: RoleKey; status?: string },
): Promise<string> {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO profiles (email, password_hash, full_name, role, status, mfa_enabled)
     VALUES ($1, 'test-hash', $2, $3, $4, true)
     RETURNING id`,
    [input.email, input.fullName, input.role ?? "content_admin", input.status ?? "active"],
  );
  return rows[0]!.id;
}

const sample = {
  fullName: "Synthetic Visitor",
  email: "visitor@example.test",
  phone: "+233 20 000 0000",
  message: "This is a synthetic test message for the automated suite.",
  category: "general" as const,
};

/* --------------------------------------------------------------- submission */

test("a submitted message is saved with a reference, a category and a queued notification", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const saved = await createContactMessage(db, sample);
  assert.match(saved.reference, /^[0-9A-F]{20}$/);
  assert.equal(saved.queuedNotifications, 1);

  const detail = await getMessage(db, saved.id);
  assert.ok(detail);
  assert.equal(detail.full_name, sample.fullName);
  assert.equal(detail.email, sample.email);
  assert.equal(detail.message, sample.message);
  assert.equal(detail.status, "new");
  assert.equal(detail.category, "general");
  assert.equal(detail.reference, saved.reference);
  assert.equal(detail.first_read_at, null, "a new message is unread");

  const outbox = await notificationsFor(db, saved.id);
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0]!.state, "pending");
  assert.equal(outbox[0]!.attempts, 0, "nothing was attempted without a provider");

  const timeline = await getTimeline(db, saved.id);
  assert.deepEqual(
    timeline.map((event) => event.action),
    ["message.received", "delivery.queued"],
  );
});

test("the visitor's special characters survive storage unchanged", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const text = "Line one — with an em dash.\nLine two: 50% & <angle brackets>.";
  const saved = await createContactMessage(db, { ...sample, message: text });
  const detail = await getMessage(db, saved.id);
  assert.equal(detail?.message, text);
});

test("queueing the same notification twice creates one row, not two", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const saved = await createContactMessage(db, sample);
  const again = await enqueueNotifications(db, {
    id: saved.id,
    reference: saved.reference,
    category: "general",
  });
  assert.equal(again, 0, "a duplicate request must not add a row");
  assert.equal((await notificationsFor(db, saved.id)).length, 1);
});

/* ------------------------------------------------------------------ reading */

test("unread, status, category, search and date filters work as described", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const admin = actor(await addProfile(db, { email: "office@example.test", fullName: "Office" }), "content_admin");

  const first = await createContactMessage(db, { ...sample, email: "one@example.test" });
  const second = await createContactMessage(db, {
    ...sample,
    fullName: "Second Visitor",
    email: "two@example.test",
    category: "giving",
  });

  assert.equal((await listMessages(db, {})).length, 2);
  assert.equal((await listMessages(db, { unreadOnly: true })).length, 2);

  await markRead(db, first.id, admin);
  assert.equal((await listMessages(db, { unreadOnly: true })).length, 1);

  assert.equal((await listMessages(db, { category: "giving" }))[0]?.id, second.id);
  assert.equal((await listMessages(db, { search: "two@example.test" }))[0]?.id, second.id);
  assert.equal((await listMessages(db, { search: "Second Visitor" }))[0]?.id, second.id);
  assert.equal((await listMessages(db, { search: second.reference }))[0]?.id, second.id);

  await setStatus(db, second.id, "in_progress", admin);
  assert.equal((await listMessages(db, { status: "in_progress" }))[0]?.id, second.id);

  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  assert.equal((await listMessages(db, { from: tomorrow })).length, 0);
  assert.equal((await listMessages(db, { to: tomorrow })).length, 2);
});

test("reading is recorded once, and a second read does not duplicate the event", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const admin = actor(await addProfile(db, { email: "office@example.test", fullName: "Office" }), "content_admin");
  const saved = await createContactMessage(db, sample);

  await markRead(db, saved.id, admin);
  await markRead(db, saved.id, admin);

  const reads = (await getTimeline(db, saved.id)).filter((event) => event.action === "message.read");
  assert.equal(reads.length, 1);
  assert.equal(reads[0]!.actor_name, "Office");
});

test("counts reflect what an administrator sees", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const admin = actor(await addProfile(db, { email: "office@example.test", fullName: "Office" }), "content_admin");
  const one = await createContactMessage(db, sample);
  await createContactMessage(db, { ...sample, email: "other@example.test" });

  await markRead(db, one.id, admin);
  await setStatus(db, one.id, "responded", admin);

  const counts = await messageCounts(db);
  assert.equal(counts.total, 2);
  assert.equal(counts.unread, 1);
  assert.equal(counts.responded, 1);
  assert.equal(counts.deliveryPending, 2);
});

/* ---------------------------------------------------------------- transitions */

test("status transitions follow the documented rules and stamp the right timestamps", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const admin = actor(await addProfile(db, { email: "office@example.test", fullName: "Office" }), "content_admin");
  const saved = await createContactMessage(db, sample);

  await setStatus(db, saved.id, "in_progress", admin);
  let detail = await getMessage(db, saved.id);
  assert.equal(detail?.status, "in_progress");
  assert.equal(detail?.responded_at, null);

  await setStatus(db, saved.id, "responded", admin);
  detail = await getMessage(db, saved.id);
  assert.equal(detail?.status, "responded");
  assert.ok(detail?.responded_at, "responding stamps a time");
  assert.equal(detail?.assigned_to, null, "responding does not silently reassign");

  await setStatus(db, saved.id, "archived", admin);
  detail = await getMessage(db, saved.id);
  assert.equal(detail?.status, "archived");
  assert.ok(detail?.archived_at);

  await setStatus(db, saved.id, "in_progress", admin);
  assert.equal((await getMessage(db, saved.id))?.status, "in_progress", "archived messages reopen");

  await assert.rejects(
    () => setStatus(db, saved.id, "new", admin),
    /cannot move/i,
    "in progress cannot silently go back to new",
  );

  const statuses = (await getTimeline(db, saved.id))
    .filter((event) => event.action === "message.status")
    .map((event) => `${event.from_status}->${event.to_status}`);
  assert.deepEqual(statuses, [
    "new->in_progress",
    "in_progress->responded",
    "responded->archived",
    "archived->in_progress",
  ]);
});

/* --------------------------------------------------------------- assignment */

test("only an active administrator who can handle messages may be assigned", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const editorId = await addProfile(db, { email: "editor@example.test", fullName: "Editor" });
  const memberId = await addProfile(db, {
    email: "member@example.test",
    fullName: "Member",
    role: "member",
  });
  const suspendedId = await addProfile(db, {
    email: "suspended@example.test",
    fullName: "Suspended",
    status: "suspended",
  });
  const actorAdmin = actor(editorId, "content_admin");
  const saved = await createContactMessage(db, sample);

  const name = await assignMessage(db, saved.id, editorId, actorAdmin, ["content_admin", "super_admin"]);
  assert.equal(name, "Editor");
  assert.equal((await getMessage(db, saved.id))?.assigned_name, "Editor");

  await assert.rejects(
    () => assignMessage(db, saved.id, memberId, actorAdmin, ["content_admin", "super_admin"]),
    /cannot be assigned/i,
    "a member can never be attached to a private message",
  );
  await assert.rejects(
    () => assignMessage(db, saved.id, suspendedId, actorAdmin, ["content_admin", "super_admin"]),
    /cannot be assigned/i,
    "a suspended administrator is not eligible",
  );

  await assignMessage(db, saved.id, null, actorAdmin, ["content_admin"]);
  assert.equal((await getMessage(db, saved.id))?.assigned_to, null);

  const assignable = await eligibleAssignees(db, ["content_admin", "super_admin"]);
  assert.deepEqual(assignable.map((row) => row.full_name), ["Editor"]);
});

/* --------------------------------------------------------------------- notes */

test("internal notes are stored with their author and never alter the message", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const adminId = await addProfile(db, { email: "office@example.test", fullName: "Office" });
  const admin = actor(adminId, "content_admin");
  const saved = await createContactMessage(db, sample);

  await addNote(db, saved.id, "Called the visitor and left a message.", admin);
  const notes = await getNotes(db, saved.id);
  assert.equal(notes.length, 1);
  assert.equal(notes[0]!.body, "Called the visitor and left a message.");
  assert.equal(notes[0]!.author_name, "Office");

  const detail = await getMessage(db, saved.id);
  assert.equal(detail?.message, sample.message, "a note must not edit the visitor's words");
  await assert.rejects(() => addNote(db, saved.id, "  ", admin), /write a note/i);
});

test("a category can be corrected without touching the message", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const admin = actor(await addProfile(db, { email: "office@example.test", fullName: "Office" }), "content_admin");
  const saved = await createContactMessage(db, sample);
  await setCategory(db, saved.id, "programme_event", admin);
  const detail = await getMessage(db, saved.id);
  assert.equal(detail?.category, "programme_event");
  assert.equal(detail?.message, sample.message);
});

/* ------------------------------------------------------------------ delivery */

test("with no provider, nothing is attempted and nothing is marked failed", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const saved = await createContactMessage(db, sample);
  const report = await deliverDue(db, { transport: null });

  assert.equal(report.providerConfigured, false);
  assert.equal(report.claimed, 0);
  assert.match(report.reason ?? "", /not configured/i);

  const [row] = await notificationsFor(db, saved.id);
  assert.equal(row!.state, "pending");
  assert.equal(row!.attempts, 0);
  assert.ok(await getMessage(db, saved.id), "the message is untouched");
});

test("the provider status is honest about X15 being open", () => {
  const status = emailProviderStatus();
  assert.equal(status.configured, false);
  assert.match(status.summary, /not configured/i);
  assert.match(status.blockedBy, /X15/);
});

test("every category routes to the published church office address for now", () => {
  const office = "overcomersembassychurch@gmail.com";
  for (const category of ["general", "first_time_visitor", "service_info", "programme_event", "giving", "other"]) {
    const targets = recipientsForCategory(category);
    assert.equal(targets.length, 1);
    assert.equal(targets[0]!.recipient, office);
    assert.ok(targets[0]!.reason.length > 0);
  }
  assert.match(recipientsForCategory("giving")[0]!.reason, /X16/);
});

test("a failing provider backs off, keeps the message, and finally abandons only the email", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const saved = await createContactMessage(db, sample);
  const failing: EmailTransport = {
    name: "test-failing",
    async send() {
      throw new Error("smtp unavailable");
    },
  };

  const now = new Date();
  const report = await deliverDue(db, { transport: failing, now, limit: 5 });
  assert.equal(report.providerConfigured, true);
  assert.equal(report.failed, 1);

  let [row] = await notificationsFor(db, saved.id);
  assert.equal(row!.state, "failed");
  assert.equal(row!.attempts, 1);
  assert.match(row!.last_error ?? "", /smtp unavailable/);
  assert.ok(new Date(row!.next_attempt_at).getTime() > now.getTime(), "the next attempt is in the future");

  // Too early: nothing is due, so nothing is claimed.
  assert.equal((await claimDue(db, now, 5)).length, 0);

  // Attempt again immediately in simulated time, then let it exhaust.
  await db.query(`UPDATE message_outbox SET max_attempts = 2 WHERE message_id = $1`, [saved.id]);
  await db.query(`UPDATE message_outbox SET next_attempt_at = $2 WHERE message_id = $1`, [
    saved.id,
    new Date(now.getTime() - 1000).toISOString(),
  ]);
  const second = await deliverDue(db, { transport: failing, now: new Date(now.getTime() + 1000) });
  assert.equal(second.abandoned, 1);

  [row] = await notificationsFor(db, saved.id);
  assert.equal(row!.state, "abandoned");
  assert.equal(row!.attempts, 2);

  const detail = await getMessage(db, saved.id);
  assert.ok(detail, "an abandoned email never deletes the message");
  assert.equal(detail!.message, sample.message);

  const actions = (await getTimeline(db, saved.id)).map((event) => event.action);
  assert.ok(actions.includes("delivery.failed"));
  assert.ok(actions.includes("delivery.abandoned"));
});

test("a successful delivery records the provider id and marks the message notified", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const saved = await createContactMessage(db, sample);
  const sent: { to: string; subject: string; text: string; replyTo?: string }[] = [];
  const transport: EmailTransport = {
    name: "test-ok",
    async send(message) {
      sent.push(message);
      return { providerMessageId: "provider-123" };
    },
  };

  const report = await deliverDue(db, { transport });
  assert.equal(report.sent, 1);

  const [row] = await notificationsFor(db, saved.id);
  assert.equal(row!.state, "sent");
  assert.equal(row!.provider_message_id, "provider-123");
  assert.ok(row!.sent_at);

  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.to, "overcomersembassychurch@gmail.com");
  assert.equal(sent[0]!.replyTo, sample.email, "a reply goes to the visitor");
  assert.match(sent[0]!.text, new RegExp(saved.reference));
  assert.match(sent[0]!.subject, new RegExp(saved.reference));

  const list = await listMessages(db, {});
  assert.equal(list[0]!.notifications_sent, 1);
  assert.equal((await deliveryHealth(db)).sent, 1);
});

test("two workers cannot claim the same notification twice", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  await createContactMessage(db, sample);
  const now = new Date();
  const first = await claimDue(db, now, 10);
  assert.equal(first.length, 1);
  const second = await claimDue(db, now, 10);
  assert.equal(second.length, 0, "a claimed row is 'sending' and is skipped");
});

test("an administrator can ask for another attempt, which only clears the backoff", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const admin = actor(await addProfile(db, { email: "office@example.test", fullName: "Office" }), "content_admin");
  const saved = await createContactMessage(db, sample);
  const failing: EmailTransport = {
    name: "test-failing",
    async send() {
      throw new Error("temporary");
    },
  };
  await deliverDue(db, { transport: failing });

  const [row] = await notificationsFor(db, saved.id);
  assert.equal(row!.state, "failed");

  assert.equal(await requestDeliveryRetry(db, row!.id, admin), true);
  const [after] = await notificationsFor(db, saved.id);
  assert.equal(after!.state, "pending");

  // Still no provider: the retry waits, it does not lie.
  const report = await deliverDue(db, { transport: null });
  assert.equal(report.providerConfigured, false);
  assert.equal((await getMessage(db, saved.id))?.notifications_pending, 1);
});

test("backoff is exponential and stops growing at the cap", () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 20].map((attempt) => backoffSeconds(attempt)),
    [60, 300, 900, 3600, 21600, 21600, 21600],
  );
});

test("the notification text carries everything the office needs, and nothing secret", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const saved = await createContactMessage(db, sample);
  const detail = await getMessage(db, saved.id);
  const text = composeNotificationText(
    {
      reference: detail!.reference,
      full_name: detail!.full_name,
      email: detail!.email,
      phone: detail!.phone,
      subject: detail!.subject,
      message: detail!.message,
      category: detail!.category,
      created_at: detail!.created_at,
    },
    saved.reference,
  );
  assert.match(text, new RegExp(saved.reference));
  assert.match(text, /Synthetic Visitor/);
  assert.match(text, /visitor@example\.test/);
  assert.match(text, /\/admin\/messages/);
  assert.doesNotMatch(text, /password|secret|token/i);
});

/* --------------------------------------------------------------- permissions */

test("message permission is enforced by role, never by the interface", () => {
  const member = actor("m-1", "member");
  const finance = actor("f-1", "finance_admin");
  const office = actor("o-1", "content_admin");
  const pastor = actor("s-1", "super_admin");

  assert.equal(canManageMessages(member), false);
  assert.equal(canManageMessages(finance), false, "finance keeps its own area");
  assert.equal(canManageMessages(office), true);
  assert.equal(canManageMessages(pastor), true);
  assert.equal(canManageMessages(null), false);
});

test("a super admin without two-step verification is refused the guard", () => {
  assert.throws(
    () => requirePermission(actor("s-2", "super_admin", { mfaEnabled: false }), "messages.manage"),
    (error: unknown) =>
      error instanceof ForbiddenError && /Two-step verification/.test(error.message),
  );
  // With MFA enrolled the same guard passes.
  assert.doesNotThrow(() => requirePermission(actor("s-3", "super_admin"), "messages.manage"));
});

/* ------------------------------------------------- existing data is protected */

test("a message saved by the old form survives migration, reading and archiving", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  /*
   * The pre-Phase-1b shape: no reference, no category, no assignment. This is
   * what the genuine 16 December message looks like in production, reproduced
   * here with synthetic text only.
   */
  const legacy = await db.query<{ id: string }>(
    `INSERT INTO contact_messages (full_name, email, phone, subject, message, status)
     VALUES ('Legacy Sender', 'legacy@example.test', NULL, 'General enquiry',
             'A synthetic stand-in for a message saved before Phase 1b.', 'new')
     RETURNING id`,
  );
  const id = legacy[0]!.id;

  const detail = await getMessage(db, id);
  assert.ok(detail, "the old row is visible in the inbox");
  assert.equal(detail!.status, "new");
  assert.equal(detail!.first_read_at, null);
  assert.equal(detail!.message, "A synthetic stand-in for a message saved before Phase 1b.");

  const admin = actor(await addProfile(db, { email: "office@example.test", fullName: "Office" }), "content_admin");
  await markRead(db, id, admin);
  await setStatus(db, id, "in_progress", admin);
  await setStatus(db, id, "responded", admin);
  await setStatus(db, id, "archived", admin);

  const after = await getMessage(db, id);
  assert.ok(after, "archiving never removes a message");
  assert.equal(after!.full_name, "Legacy Sender");
  assert.equal(after!.email, "legacy@example.test");
  assert.equal(after!.message, "A synthetic stand-in for a message saved before Phase 1b.");
  assert.equal(after!.status, "archived");
});

test("the migration is idempotent and backfills the old row without changing its text", async () => {
  const pg = await PGlite.create();
  try {
    for (const migration of MIGRATIONS) await pg.exec(migration.sql);

    const inserted = await pg.query<{ id: string }>(
      `INSERT INTO contact_messages (full_name, email, subject, message)
       VALUES ('Old Sender', 'old@example.test', 'General enquiry', 'Original wording.') RETURNING id`,
    );
    const id = inserted.rows[0]!.id;

    // Re-running the migration is what a deployment does on an existing database.
    const migration = MIGRATIONS.find((entry) => entry.name === "010_message_delivery");
    assert.ok(migration, "migration 010 is registered");
    await pg.exec(migration!.sql);

    const rows = await pg.query<{ reference: string; category: string; message: string }>(
      `SELECT reference, category, message FROM contact_messages WHERE id = $1`,
      [id],
    );
    const row = rows.rows[0]!;
    assert.match(row.reference, /^[0-9A-F]{20}$/, "a 20-character (74-bit) reference is backfilled");
    assert.equal(
      row.reference,
      id.replace(/-/g, "").slice(0, 20).toUpperCase(),
      "backfilled from the row's own random id, deterministically",
    );
    assert.equal(row.category, "general");
    assert.equal(row.message, "Original wording.", "content is untouched");
  } finally {
    await pg.close();
  }
});


/* ------------------------------------- secondary failures never lose a message */

test("a failed timeline write still saves the message and tells the visitor nothing bad", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  /*
   * Flip the event table away for the duration of the insert, which is exactly
   * the "primary write succeeded, secondary write failed" shape.
   */
  let eventsBlocked = true;
  const flaky: MessageStore = {
    query(sql, params) {
      if (eventsBlocked && /contact_message_events/i.test(sql)) {
        return Promise.reject(new Error("event log unavailable"));
      }
      return db.query(sql, params);
    },
  };

  const saved = await createContactMessage(flaky, sample);
  eventsBlocked = false;

  assert.match(saved.reference, /^[0-9A-F]{20}$/);
  assert.ok(saved.secondaryFailures >= 1, "the failure is reported, not hidden");
  assert.deepEqual(saved.failureKinds, ["timeline"], "and named, so it can be recorded");
  assert.equal(saved.queuedNotifications, 1, "a timeline outage does not stop the queue");

  const failures = await listWriteFailures(db);
  assert.equal(failures.length, 1);
  assert.equal(failures[0]!.kind, "timeline");
  assert.equal(failures[0]!.reference, saved.reference);
  assert.equal(failures[0]!.message_id, saved.id);

  const detail = await getMessage(db, saved.id);
  assert.ok(detail, "the message is saved even though its timeline entry is not");
  assert.equal(detail!.message, sample.message);
  assert.equal((await notificationsFor(db, saved.id)).length, 1, "the queue still ran");
});

test("a failed queue write still saves the message", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const flaky: MessageStore = {
    query(sql, params) {
      if (/INSERT INTO message_outbox/i.test(sql)) {
        return Promise.reject(new Error("queue unavailable"));
      }
      return db.query(sql, params);
    },
  };

  const saved = await createContactMessage(flaky, sample);
  assert.equal(saved.queuedNotifications, 0);
  assert.ok(saved.secondaryFailures >= 1);
  assert.deepEqual(saved.failureKinds, ["queue"], "a queue outage is named as one");

  const detail = await getMessage(db, saved.id);
  assert.ok(detail, "the message survives a queue outage");
  assert.equal((await notificationsFor(db, saved.id)).length, 0);

  const failures = await listWriteFailures(db);
  assert.deepEqual(
    failures.map((failure) => failure.kind),
    ["queue"],
    "the queue failure is recorded and distinguishable from a timeline failure",
  );
  const timeline = await getTimeline(db, saved.id);
  assert.ok(
    timeline.some((event) => event.action === "message.received"),
    "the timeline was reachable, so it was written",
  );
});

test("a reference collision is retried instead of failing the visitor", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const references: string[] = [];
  let failures = 0;
  const colliding: MessageStore = {
    query(sql, params) {
      if (/INSERT INTO contact_messages/i.test(sql)) {
        references.push(String(params?.[7]));
        if (failures === 0) {
          failures += 1;
          return Promise.reject(
            new Error('duplicate key value violates unique constraint "contact_messages_reference_key"'),
          );
        }
      }
      return db.query(sql, params);
    },
  };

  const saved = await createContactMessage(colliding, sample);
  assert.equal(failures, 1, "the first attempt was refused");
  assert.equal(references.length, 2, "a second reference was tried");
  assert.notEqual(references[0], references[1]);
  assert.equal(saved.reference, references[1]);
  assert.ok(await getMessage(db, saved.id));
});

test("a reference carries 80 bits, and every historical length is still accepted", () => {
  assert.equal(REFERENCE_LENGTH, 20);

  const fresh = newReference();
  assert.match(fresh, /^[0-9A-F]{20}$/);
  assert.notEqual(fresh, newReference(), "two references are not the same value");
  assert.equal(referenceFor("0f8fad5b-d9cb-469f-a165-70867728950e"), "0F8FAD5BD9CB469FA165");

  assert.ok(REFERENCE_PATTERN.test("A1B2C3D4"), "an 8-character reference from the first release is valid");
  assert.ok(REFERENCE_PATTERN.test("A1B2C3D4E5F6"), "a 12-character reference is valid");
  assert.ok(REFERENCE_PATTERN.test("A1B2C3D4E5F6A7B8C9D0"), "a 20-character reference is valid");
  assert.ok(!REFERENCE_PATTERN.test("A1B2C3"), "too short");
  assert.ok(!REFERENCE_PATTERN.test("A1B2C3D4E5"), "10 characters was never issued");
  assert.ok(!REFERENCE_PATTERN.test("A1B2C3D4E5F6A7B8C9D0E1"), "22 characters is not a reference");
  assert.ok(!REFERENCE_PATTERN.test("A1B2C3D4E5F6A7B8C9D!"), "non-hexadecimal");
  assert.ok(isUniqueViolation(new Error('duplicate key value violates unique constraint "x"')));
  assert.ok(!isUniqueViolation(new Error("connection refused")));
});


test("bestEffort reports a failure without throwing", async () => {
  assert.equal(await bestEffort(async () => "ok"), true);
  assert.equal(
    await bestEffort(async () => {
      throw new Error("secondary write failed");
    }),
    false,
  );
});

/* ------------------------------------------------ crash and duplicate semantics */

test("a notification left 'sending' by a crash is recovered, possibly sending twice", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const saved = await createContactMessage(db, sample);
  /*
   * A clock slightly ahead of the real one, so the row is unambiguously due:
   * `next_attempt_at` defaults to the database's now(), and a simulated time in
   * the past would simply mean "not due yet".
   */
  const start = new Date(Date.now() + 5_000);
  await db.query(`UPDATE message_outbox SET next_attempt_at = $2 WHERE message_id = $1`, [
    saved.id,
    start.toISOString(),
  ]);

  // A worker claims the row, the provider accepts, then the worker dies.
  const claimed = await claimDue(db, start, 5);
  assert.equal(claimed.length, 1);
  const claimedAt = claimed[0]!.claimed_at;

  const failing: EmailTransport = {
    name: "test-ok",
    async send() {
      return {};
    },
  };

  // Too soon: a stale claim is not stolen from a worker that may still be alive.
  assert.equal((await deliverDue(db, { transport: failing, now: new Date(start.getTime() + 60_000) })).sent, 0);

  // After the stale window the row is recovered and attempted again.
  const later = new Date(start.getTime() + 20 * 60_000);
  const report = await deliverDue(db, { transport: failing, now: later });
  assert.equal(report.sent, 1);

  const [row] = await notificationsFor(db, saved.id);
  assert.equal(row!.state, "sent");
  assert.equal(row!.attempts, 2, "the second attempt is visible, not hidden");
  assert.ok(claimedAt);
  assert.ok(await getMessage(db, saved.id), "the message is untouched throughout");
});

test("an exhausted stale claim is abandoned rather than retried forever", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const saved = await createContactMessage(db, sample);
  const start = new Date(Date.now() + 5_000);
  await db.query(`UPDATE message_outbox SET max_attempts = 1, next_attempt_at = $2 WHERE message_id = $1`, [
    saved.id,
    start.toISOString(),
  ]);
  assert.equal((await claimDue(db, start, 5)).length, 1);

  const later = new Date(start.getTime() + 20 * 60_000);
  const { reclaimStale } = await import("./store");
  assert.equal(await reclaimStale(db, later), 1);

  const [row] = await notificationsFor(db, saved.id);
  assert.equal(row!.state, "abandoned");
  assert.match(row!.last_error ?? "", /interrupted/i);
  assert.ok(await getMessage(db, saved.id));
});

test("the notification carries an idempotency key the provider can use", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const saved = await createContactMessage(db, sample);
  const seen: (string | undefined)[] = [];
  const transport: EmailTransport = {
    name: "test-ok",
    async send(message) {
      seen.push(message.idempotencyKey);
      return {};
    },
  };
  await deliverDue(db, { transport });

  const [row] = await notificationsFor(db, saved.id);
  assert.equal(seen.length, 1);
  assert.equal(seen[0], row!.dedupe_key);
  assert.match(String(seen[0]), new RegExp(saved.id));
});

/* ------------------------------------------- what the office sees, and privacy */

test("an activity-log failure is recorded, and carries no personal data", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const saved = await createContactMessage(db, sample);
  assert.equal(saved.secondaryFailures, 0, "a healthy database records nothing");

  /*
   * The error object is deliberately hostile: a real driver error can quote the
   * statement and its parameters. Only the class and code may be stored.
   */
  const leaky = Object.assign(new Error(`insert for ${sample.fullName} <${sample.email}> failed: ${sample.message}`), {
    name: "PostgresError",
    code: "23505",
  });

  assert.equal(
    await recordWriteFailure(db, {
      messageId: saved.id,
      reference: saved.reference,
      kind: "activity",
      error: leaky,
    }),
    true,
  );

  const failures = await writeFailuresForMessage(db, saved.id);
  assert.equal(failures.length, 1);
  assert.equal(failures[0]!.kind, "activity");
  assert.equal(failures[0]!.detail, "PostgresError 23505", "the detail is the class and code");

  const stored = `${failures[0]!.detail ?? ""} ${failures[0]!.reference ?? ""}`;
  assert.ok(!stored.includes(sample.fullName), "no sender name");
  assert.ok(!stored.includes(sample.email), "no email address");
  assert.ok(!stored.includes(sample.message), "no message content");

  // The raw table holds nothing else that could leak either.
  const raw = await db.query<{ detail: string | null; reference: string | null }>(
    `SELECT detail, reference FROM contact_message_write_failures`,
  );
  for (const row of raw) {
    assert.ok(!`${row.detail ?? ""}`.match(/@|synthetic\.sender/i), "no address or name in any detail");
  }
});

test("a recorded failure can be reviewed, and the record is kept", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const saved = await createContactMessage(db, sample);
  await recordWriteFailure(db, {
    messageId: saved.id,
    reference: saved.reference,
    kind: "timeline",
    error: new Error("timeline insert rejected"),
  });

  assert.equal(await writeFailureCount(db), 1);
  const open = await listWriteFailures(db);
  assert.equal(open.length, 1);

  const resolved = await resolveWriteFailures(db, { ids: open.map((failure) => failure.id), actorId: null });
  assert.equal(resolved, 1);
  assert.equal(await writeFailureCount(db), 0, "the warning clears once a person has seen it");
  assert.equal((await writeFailuresForMessage(db, saved.id)).length, 1, "the row is kept, not deleted");
  assert.equal(await resolveWriteFailures(db, { ids: [open[0]!.id], actorId: null }), 0, "reviewing twice is a no-op");
});

test("a failure that cannot itself be recorded still saves the message", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  /*
   * The worst case: the failure table is unreachable for the same reason the
   * secondary write failed. The message must still be saved, nothing may throw,
   * and the only trace is a log line without personal data.
   */
  const flaky: MessageStore = {
    query(sql, params) {
      if (/contact_message_write_failures/i.test(sql)) {
        return Promise.reject(new Error("failure table unavailable"));
      }
      if (/INSERT INTO contact_message_events/i.test(sql)) {
        return Promise.reject(new Error("event log unavailable"));
      }
      return db.query(sql, params);
    },
  };

  const logged: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
  let saved;
  try {
    saved = await createContactMessage(flaky, sample);
  } finally {
    console.error = original;
  }

  assert.equal(saved!.secondaryFailures, 1);
  assert.equal(await getMessage(db, saved!.id).then(Boolean), true, "the message is saved");

  assert.equal(logged.length, 1, "one safe line is written to the server log");
  assert.match(logged[0]!, /timeline/);
  assert.match(logged[0]!, new RegExp(saved!.reference), "the reference identifies the message");
  assert.ok(!logged[0]!.includes(sample.fullName), "no sender name in the log");
  assert.ok(!logged[0]!.includes(sample.email), "no email address in the log");
  assert.ok(!logged[0]!.includes(sample.message), "no message content in the log");
});

test("new contact messages alert only active message handlers, without copying private content", async (t) => {
  const { db, close } = await transientDb();
  t.after(close);

  const eligibleRoles = rolesWithPermission("messages.manage");
  const expectedProfileIds: string[] = [];
  for (const role of eligibleRoles) {
    expectedProfileIds.push(await addProfile(db, {
      email: role + "@alerts.example.test",
      fullName: role + " fixture",
      role,
      status: "active",
    }));
  }

  // A normal member and a suspended administrator must not receive staff alerts.
  const memberId = await addProfile(db, {
    email: "member@alerts.example.test",
    fullName: "Member fixture",
    role: "member",
    status: "active",
  });
  const suspendedId = await addProfile(db, {
    email: "suspended@alerts.example.test",
    fullName: "Suspended fixture",
    role: "content_admin",
    status: "suspended",
  });

  const messageId = "11111111-1111-4111-8111-111111111111";
  const reference = "AAAAAAAAAAAAAAAAAAAA";
  const firstCount = await notifyMessageHandlers(db, { id: messageId, reference });
  assert.equal(firstCount, eligibleRoles.length);

  const alerts = await db.query<{
    profile_id: string;
    kind: string;
    title: string;
    body: string | null;
    href: string | null;
  }>(
    `SELECT profile_id, kind, title, body, href
       FROM notifications
      WHERE kind = 'contact_message'
      ORDER BY profile_id`,
  );
  assert.equal(alerts.length, eligibleRoles.length);
  assert.deepEqual(
    new Set(alerts.map((alert) => alert.profile_id)),
    new Set(expectedProfileIds),
  );
  assert.ok(alerts.every((alert) => alert.title === "New contact message"));
  assert.ok(alerts.every((alert) => alert.body?.includes(reference)));
  assert.ok(alerts.every((alert) => alert.href === "/admin/messages/" + messageId));
  assert.ok(alerts.every((alert) => !alert.body?.includes(sample.fullName)));
  assert.ok(alerts.every((alert) => !alert.body?.includes(sample.email)));
  assert.ok(alerts.every((alert) => !alert.body?.includes(sample.message)));
  assert.ok(!alerts.some((alert) => alert.profile_id === memberId));
  assert.ok(!alerts.some((alert) => alert.profile_id === suspendedId));

  const retryCount = await notifyMessageHandlers(db, { id: messageId, reference });
  assert.equal(retryCount, 0, "a repeated call does not add another alert");
});
