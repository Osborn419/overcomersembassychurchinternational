/**
 * The programme publishing write path, in one place.
 *
 * `saveEvent` (the administrator server action) keeps the form parsing, the
 * validation and the media handling; the SQL that actually creates or updates a
 * programme lives here so it can be exercised against a real database without a
 * browser session. That is what `scripts/prove-programme-publishing.ts` does:
 * it calls this function exactly as the action does, then reads the result back
 * through `getEvents()` and the canonical programme read model.
 *
 * Publication semantics, unchanged from the action:
 *   • publishing sets `is_published = true` and `content_status = 'verified'`;
 *   • saving a published programme as unpublished keeps `is_published = false`
 *     and keeps the verified status it already had (the content is still
 *     verified; it is merely withdrawn);
 *   • creating an unpublished programme starts life as `placeholder`.
 */
import { q } from "@/lib/db";
import { recordActivity } from "@/lib/audit";
import type { Actor } from "@/lib/rbac";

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
  publish: boolean;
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
 * Create or update one programme and record the audit entry.
 * Returns the programme id. Throws if the database refuses the write.
 */
export async function saveProgrammeRecord(
  actor: Actor | null,
  input: ProgrammeRecordInput,
): Promise<string> {
  if (input.id) {
    await q(
      `UPDATE events SET title = $2, summary = $3, description = $4, category = $5, starts_at = $6,
              ends_at = $7, venue = $8, requires_registration = $9, capacity = $10,
              is_published = $11, content_status = CASE WHEN $11 THEN 'verified' ELSE content_status END,
              updated_at = now()
        WHERE id = $1`,
      [
        input.id,
        input.title,
        input.summary,
        input.description,
        input.category,
        input.startsAt,
        input.endsAt,
        input.venue,
        input.requiresRegistration,
        input.capacity,
        input.publish,
      ],
    );
    await recordActivity(actor, {
      action: "event.update",
      entityType: "event",
      entityId: input.id,
      summary: `Updated event “${input.title}”`,
    });
    return input.id;
  }

  const rows = await q<{ id: string }>(
    `INSERT INTO events (slug, title, summary, description, category, starts_at, ends_at, venue,
                         requires_registration, capacity, is_published, content_status, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
    [
      programmeSlug(input.title),
      input.title,
      input.summary,
      input.description,
      input.category,
      input.startsAt,
      input.endsAt,
      input.venue,
      input.requiresRegistration,
      input.capacity,
      input.publish,
      input.publish ? "verified" : "placeholder",
      actor?.id ?? null,
    ],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error("The programme could not be saved.");
  await recordActivity(actor, {
    action: "event.create",
    entityType: "event",
    entityId: id,
    summary: `Created event “${input.title}”`,
  });
  return id;
}
