/**
 * The confirmation queue.
 *
 * A programme an events administrator prepares is a *submission*. It becomes
 * public only when the Super Admin approves it here. Three rules make that real:
 *
 *   1. Every function that changes a programme's publication state begins with
 *      `requirePermission(actor, "events.approve")`, which only the Super Admin
 *      holds. The review page is not the gate — this is.
 *   2. The approve and reject statements carry `AND approval_status = 'pending'`,
 *      so a second click, a replayed request or a stale page cannot approve
 *      something twice or reject something already live.
 *   3. Approval is the only place `is_published` is turned on for a submission,
 *      and it sets `content_status = 'verified'` in the same statement, so the
 *      public read model sees a complete, approved programme or nothing.
 */
import { q, queryOne } from "@/lib/db";
import { recordActivity } from "@/lib/audit";
import { requirePermission, type Actor } from "@/lib/rbac";

export type ProgrammeQueueItem = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  category: string;
  startsAt: string | null;
  endsAt: string | null;
  timezone: string;
  venue: string | null;
  submittedAt: string | null;
  submittedByName: string | null;
  submittedByEmail: string | null;
  /** Set when the submission is a change to a programme the public could already see. */
  replacesPublished: boolean;
  reviewNote: string | null;
  reviewedAt: string | null;
};

export type ProgrammeReview = { ok: boolean; message: string; slug?: string };

type QueueRow = {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  category: string;
  starts_at: string | null;
  ends_at: string | null;
  timezone: string;
  venue: string | null;
  submitted_at: string | null;
  submitted_by: string | null;
  published_at: string | null;
  review_note: string | null;
  reviewed_at: string | null;
  submitted_by_name: string | null;
  submitted_by_email: string | null;
  was_published: boolean | null;
};

function toQueueItem(row: QueueRow): ProgrammeQueueItem {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    description: row.description,
    category: row.category,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    timezone: row.timezone,
    venue: row.venue,
    submittedAt: row.submitted_at,
    submittedByName: row.submitted_by_name,
    submittedByEmail: row.submitted_by_email,
    replacesPublished: Boolean(row.was_published),
    reviewNote: row.review_note,
    reviewedAt: row.reviewed_at,
  };
}

const QUEUE_SELECT = `
  SELECT e.id, e.slug, e.title, e.summary, e.description, e.category, e.starts_at, e.ends_at,
         e.timezone, e.venue, e.submitted_at, e.submitted_by, e.published_at, e.review_note,
         e.reviewed_at,
         p.full_name AS submitted_by_name, p.email AS submitted_by_email,
         (e.published_at IS NOT NULL) AS was_published
    FROM events e
    LEFT JOIN profiles p ON p.id = e.submitted_by
`;

/** Everything waiting for the Super Admin, oldest submission first. */
export async function listProgrammesAwaitingConfirmation(): Promise<ProgrammeQueueItem[]> {
  const rows = await q<QueueRow>(
    `${QUEUE_SELECT} WHERE e.approval_status = 'pending'
      ORDER BY e.submitted_at ASC NULLS LAST, e.created_at ASC`,
  );
  return rows.map(toQueueItem);
}

/** The last few decisions, for context on the review page. */
export async function listRecentlyReviewed(limit = 5): Promise<ProgrammeQueueItem[]> {
  const rows = await q<QueueRow>(
    `${QUEUE_SELECT} WHERE e.approval_status IN ('approved', 'rejected')
      AND e.reviewed_at IS NOT NULL
      ORDER BY e.reviewed_at DESC LIMIT $1`,
    [limit],
  );
  return rows.map(toQueueItem);
}

export async function countAwaitingConfirmation(): Promise<number> {
  const row = await queryOne<{ n: number }>(
    "SELECT COUNT(*)::int AS n FROM events WHERE approval_status = 'pending'",
  );
  return Number(row?.n ?? 0);
}

/**
 * Approve one submission and publish it.
 *
 * Refuses when the programme is no longer pending (someone else decided first),
 * and when it is incomplete — a programme with no date or no venue cannot be
 * published by the read model, so approving it would be a lie the queue told.
 */
export async function approveProgramme(actor: Actor | null, id: string): Promise<ProgrammeReview> {
  requirePermission(actor, "events.approve");

  const row = await queryOne<{
    title: string;
    slug: string;
    approval_status: string;
    starts_at: string | null;
    venue: string | null;
  }>("SELECT title, slug, approval_status, starts_at, venue FROM events WHERE id = $1", [id]);

  if (!row) return { ok: false, message: "That programme no longer exists." };
  if (row.approval_status !== "pending") {
    return { ok: false, message: "That programme is not waiting for confirmation." };
  }
  if (!row.starts_at || !row.venue) {
    return {
      ok: false,
      message:
        "This programme has no confirmed date/time or venue yet. Ask the events administrator to complete it before it is published.",
    };
  }

  const updated = await q<{ id: string }>(
    `UPDATE events
        SET is_published = true,
            content_status = 'verified',
            approval_status = 'approved',
            reviewed_by = $2,
            reviewed_at = now(),
            review_note = NULL,
            published_by = $2,
            published_at = now(),
            updated_at = now()
      WHERE id = $1 AND approval_status = 'pending'
      RETURNING id`,
    [id, actor?.id ?? null],
  );

  if (updated.length === 0) {
    return { ok: false, message: "That programme was already reviewed by someone else." };
  }

  await recordActivity(actor, {
    action: "event.approve",
    entityType: "event",
    entityId: id,
    summary: `Approved and published programme “${row.title}”`,
  });

  return { ok: true, message: `“${row.title}” is published.`, slug: row.slug };
}

/** Reject one submission. It stays invisible, and the reason is kept with it. */
export async function rejectProgramme(
  actor: Actor | null,
  id: string,
  note: string | null,
): Promise<ProgrammeReview> {
  requirePermission(actor, "events.approve");

  const trimmed = (note ?? "").trim().slice(0, 500);
  const row = await queryOne<{ title: string; approval_status: string }>(
    "SELECT title, approval_status FROM events WHERE id = $1",
    [id],
  );
  if (!row) return { ok: false, message: "That programme no longer exists." };
  if (row.approval_status !== "pending") {
    return { ok: false, message: "That programme is not waiting for confirmation." };
  }

  const updated = await q<{ id: string }>(
    `UPDATE events
        SET is_published = false,
            content_status = 'placeholder',
            approval_status = 'rejected',
            reviewed_by = $2,
            reviewed_at = now(),
            review_note = $3,
            updated_at = now()
      WHERE id = $1 AND approval_status = 'pending'
      RETURNING id`,
    [id, actor?.id ?? null, trimmed || null],
  );

  if (updated.length === 0) {
    return { ok: false, message: "That programme was already reviewed by someone else." };
  }

  await recordActivity(actor, {
    action: "event.reject",
    entityType: "event",
    entityId: id,
    summary: `Rejected programme “${row.title}”${trimmed ? `: ${trimmed}` : ""}`,
  });

  return { ok: true, message: `“${row.title}” was rejected and stays unpublished.` };
}
