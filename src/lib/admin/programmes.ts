/**
 * The programme publishing write path, in one place.
 *
 * `saveEvent` (the administrator server action) keeps the form parsing, the
 * validation and the media handling; the rules that decide what a save *means*
 * for the public site live here, so they can be exercised against a real database
 * without a browser session. `scripts/prove-programme-publishing.ts` calls this
 * function exactly as the action does.
 *
 * Who may publish
 * ---------------
 * Only the Super Admin. A programme written by an events administrator is a
 * submission: it is stored, it is queued, and it stays invisible until the Super
 * Admin confirms it (`approveProgramme()` in `./approvals`). The rule is enforced
 * here rather than in the form, because a server action is a public endpoint and a
 * hidden field or a disabled button is not a permission.
 *
 * Publication semantics
 * ---------------------
 *   • `publish` is honoured only for the Super Admin. For anyone else it is
 *     refused outright — it is never silently downgraded, so a crafted request
 *     cannot produce a published programme that the sender did not intend.
 *   • `submit` puts a programme in the queue: `approval_status = 'pending'`,
 *     `is_published = false`, `content_status = 'placeholder'`. Two independent
 *     columns keep it hidden, so a later bug in one cannot expose it.
 *   • A change to a programme that is already live is a change to public
 *     information. From an events administrator it withdraws the programme and
 *     re-queues it: the public stops seeing the old wording rather than seeing
 *     unreviewed new wording. The Super Admin is told in the queue and can
 *     approve it back in one step.
 *   • The church's earlier programmes are untouched: an existing published row
 *     keeps `approved` (see migration 011) and a draft stays a draft.
 */
import { q, queryOne } from "@/lib/db";
import { CONFIRMED_PROGRAMMES, PROGRAMME_TIMEZONE } from "@/lib/confirmed-programmes";
import { recordActivity } from "@/lib/audit";
import { ForbiddenError, isSuperAdmin, requirePermission, type Actor } from "@/lib/rbac";

export type ProgrammeApprovalStatus = "draft" | "pending" | "approved" | "rejected";

export type ProgrammeRecordInput = {
  /** An existing programme id, or `null` to create one. */
  id?: string | null;
  title: string;
  summary: string;
  description: string | null;
  category: string;
  startsAt: string | null;
  endsAt: string | null;
  venue: string | null;
  requiresRegistration: boolean;
  capacity: number | null;
  /** Super Admin only: put it on the public site now. */
  publish: boolean;
  /** Anyone who may manage events: send it to the Super Admin for confirmation. */
  submit?: boolean;
  /** Stable key of a church-confirmed programme this row replaces. */
  replacementSlug?: string | null;
};

export type ProgrammeRecordResult = {
  id: string;
  approvalStatus: ProgrammeApprovalStatus;
  /** True when the public site can see it as a result of this save. */
  published: boolean;
};

type ExistingRow = {
  is_published: boolean;
  content_status: string;
  approval_status: ProgrammeApprovalStatus;
  submitted_by: string | null;
  submitted_at: string | null;
};

/** URL slug for a new programme. Unchanged from the action it was extracted from. */
export function programmeSlug(title: string): string {
  return `${title
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 50)}-${Math.random().toString(36).slice(2, 5)}`;
}

/**
 * Create or update one programme, and record what it means in the audit trail.
 *
 * Throws `ForbiddenError` (403) when the caller may not do what was asked, and a
 * plain `Error` when the database refuses the write. The action turns both into a
 * message a person can act on.
 */
export async function saveProgrammeRecord(
  actor: Actor | null,
  input: ProgrammeRecordInput,
): Promise<ProgrammeRecordResult> {
  /* Managing events is the floor; publishing additionally needs approval rights. */
  requirePermission(actor, "events.manage");
  const approver = isSuperAdmin(actor);
  const wantsPublish = Boolean(input.publish);
  const wantsSubmit = Boolean(input.submit);

  if (wantsPublish && !approver) {
    throw new ForbiddenError(
      "Only the Super Admin can publish a programme. Submit it for confirmation instead.",
    );
  }
  if (wantsPublish) requirePermission(actor, "events.approve");

  const replacement = input.replacementSlug
    ? CONFIRMED_PROGRAMMES.find((programme) => programme.slug === input.replacementSlug)
    : undefined;
  if (input.replacementSlug && !replacement) {
    throw new Error("That confirmed programme cannot be replaced from this form.");
  }
  if (replacement) {
    if (!input.startsAt) throw new Error("Enter the confirmed programme's date and start time.");
    const replacementDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: PROGRAMME_TIMEZONE,
      year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date(input.startsAt));
    if (replacementDate !== replacement.date) {
      throw new Error("Keep this edit on the original confirmed programme date.");
    }
    const slugOwner = await queryOne<{ id: string }>(
      "SELECT id FROM events WHERE slug = $1 AND ($2::uuid IS NULL OR id <> $2) LIMIT 1",
      [replacement.slug, input.id ?? null],
    );
    if (slugOwner) throw new Error("Another event already uses this confirmed programme. Edit that event instead.");
  }

  const existing = input.id
    ? await queryOne<ExistingRow>(
        `SELECT is_published, content_status, approval_status, submitted_by, submitted_at
           FROM events WHERE id = $1`,
        [input.id],
      )
    : null;
  if (input.id && !existing) throw new Error("That programme no longer exists.");

  /*
   * Work out the state the row should end in. `approval_status` is the governance
   * record; `is_published` + `content_status` are the visibility switch the public
   * read model already uses. They are set together here and nowhere else.
   */
  let approval: ProgrammeApprovalStatus;
  let isPublished: boolean;
  let contentStatus: string;
  let submittedBy: string | null = existing?.submitted_by ?? null;
  let submittedAt: string | null = existing?.submitted_at ?? null;
  let submittedNow = false;

  if (wantsPublish) {
    approval = "approved";
    isPublished = true;
    contentStatus = "verified";
  } else if (wantsSubmit) {
    approval = "pending";
    isPublished = false;
    contentStatus = "placeholder";
    submittedBy = actor?.id ?? null;
    submittedAt = new Date().toISOString();
    submittedNow = true;
  } else if (!existing) {
    approval = "draft";
    isPublished = false;
    contentStatus = "placeholder";
  } else if (!approver && existing.approval_status === "approved") {
    /*
     * An events administrator editing a programme the public can see. The change
     * is not applied silently: the programme is withdrawn and queued, so the
     * public stops showing the approved wording until the change is approved.
     */
    approval = "pending";
    isPublished = false;
    contentStatus = "placeholder";
    submittedBy = actor?.id ?? null;
    submittedAt = new Date().toISOString();
    submittedNow = true;
  } else if (!approver && existing.approval_status === "rejected") {
    /* A corrected resubmission goes back into the queue. */
    approval = "pending";
    isPublished = false;
    contentStatus = "placeholder";
    submittedBy = actor?.id ?? null;
    submittedAt = new Date().toISOString();
    submittedNow = true;
  } else if (approver && existing.is_published) {
    /*
     * The Super Admin saving a live programme without asking to publish is
     * withdrawing it. The content stays approved and verified — it is the same
     * programme — but `is_published` is what the public reads, so it goes quiet.
     */
    approval = "approved";
    isPublished = false;
    contentStatus = existing.content_status;
  } else {
    /* Draft stays draft, pending stays pending, approved stays approved. */
    approval = existing.approval_status;
    isPublished = existing.is_published;
    contentStatus = existing.content_status;
  }

  const reviewed = wantsPublish
    ? { by: actor?.id ?? null, at: new Date().toISOString(), note: null as string | null }
    : submittedNow
      ? { by: null, at: null, note: null }
      : null;

  let id: string;

  if (input.id) {
    const rows = await q<{ id: string }>(
      `UPDATE events SET slug = COALESCE($2, slug), title = $3, summary = $4, description = $5, category = $6,
              starts_at = $7, ends_at = $8, venue = $9, requires_registration = $10, capacity = $11,
              is_published = $12, content_status = $13, approval_status = $14,
              submitted_by = $15, submitted_at = $16,
              reviewed_by = COALESCE($17, reviewed_by), reviewed_at = COALESCE($18, reviewed_at),
              review_note = CASE WHEN $17::uuid IS NULL THEN review_note ELSE $19 END,
              published_by = COALESCE($20, published_by), published_at = COALESCE($21, published_at),
              updated_at = now()
        WHERE id = $1
        RETURNING id`,
      [
        input.id,
        replacement?.slug ?? null,
        input.title,
        input.summary,
        input.description,
        input.category,
        input.startsAt,
        input.endsAt,
        input.venue,
        input.requiresRegistration,
        input.capacity,
        isPublished,
        contentStatus,
        approval,
        submittedBy,
        submittedAt,
        reviewed?.by ?? null,
        reviewed?.at ?? null,
        reviewed?.note ?? null,
        wantsPublish ? actor?.id ?? null : null,
        wantsPublish ? new Date().toISOString() : null,
      ],
    );
    id = rows[0]?.id ?? input.id;
    await recordActivity(actor, {
      action: "event.update",
      entityType: "event",
      entityId: id,
      summary: `Updated programme “${input.title}” (${approval})`,
    });
  } else {
    const rows = await q<{ id: string }>(
      `INSERT INTO events (slug, title, summary, description, category, starts_at, ends_at, venue,
                           requires_registration, capacity, is_published, content_status, created_by,
                           approval_status, submitted_by, submitted_at, reviewed_by, reviewed_at,
                           published_by, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
       RETURNING id`,
      [
        replacement?.slug ?? programmeSlug(input.title),
        input.title,
        input.summary,
        input.description,
        input.category,
        input.startsAt,
        input.endsAt,
        input.venue,
        input.requiresRegistration,
        input.capacity,
        isPublished,
        contentStatus,
        actor?.id ?? null,
        approval,
        submittedBy,
        submittedAt,
        reviewed?.by ?? null,
        reviewed?.at ?? null,
        wantsPublish ? actor?.id ?? null : null,
        wantsPublish ? new Date().toISOString() : null,
      ],
    );
    id = rows[0]?.id ?? "";
    if (!id) throw new Error("The programme could not be saved.");
    await recordActivity(actor, {
      action: "event.create",
      entityType: "event",
      entityId: id,
      summary: `Created programme “${input.title}”`,
    });
  }

  if (submittedNow) {
    await recordActivity(actor, {
      action: "event.submit",
      entityType: "event",
      entityId: id,
      summary: `Submitted programme “${input.title}” for Super Admin confirmation`,
      metadata: { replacesPublished: Boolean(existing?.is_published) },
    });
  }

  return { id, approvalStatus: approval, published: isPublished };
}
