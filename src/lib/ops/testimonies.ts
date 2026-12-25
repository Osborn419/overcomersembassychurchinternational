/**
 * Testimonies.
 *
 * Three rules the church asked for, enforced here rather than in the UI:
 *   1. Nothing is published without explicit consent from the person.
 *   2. Nothing is published without pastoral approval.
 *   3. A testimony marked private is never shown publicly, even after approval —
 *      it is kept for the pastoral team only.
 *
 * The body is treated as sensitive: it is never written to logs, never included
 * in a general email, and never returned by a public query.
 */
import { q } from "@/lib/db";
import { previewContentMode } from "@/lib/preview-mode";

export type TestimonyStatus = "submitted" | "approved" | "published" | "private" | "rejected";

export const TESTIMONY_STATUSES: { value: TestimonyStatus; label: string }[] = [
  { value: "submitted", label: "Awaiting review" },
  { value: "approved", label: "Approved — not shown" },
  { value: "published", label: "Published" },
  { value: "private", label: "Private (pastoral only)" },
  { value: "rejected", label: "Not accepted" },
];

export type Testimony = {
  id: string;
  authorName: string;
  body: string;
  consentPublic: boolean;
  consentContact: boolean;
  status: TestimonyStatus;
  reviewNote: string | null;
  createdAt: string;
  publishedAt: string | null;
};

export type PublicTestimony = Pick<Testimony, "id" | "authorName" | "body" | "publishedAt">;

export function validateSubmission(input: {
  authorName: string;
  body: string;
  consentPublic: boolean;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.authorName.trim().length < 2) errors.authorName = "Tell us what name to use.";
  if (input.body.trim().length < 40) errors.body = "A little more detail, please — at least a few sentences.";
  if (input.body.trim().length > 4000) errors.body = "Keep it under 4000 characters.";
  if (!input.consentPublic) {
    errors.consentPublic = "Tick the consent box, or send it to the pastoral team instead.";
  }
  return errors;
}

/**
 * The publish decision. Approval alone is not enough: consent must be on record,
 * and a private testimony never becomes public.
 */
export function canPublish(row: Pick<Testimony, "consentPublic" | "status">): boolean {
  if (!row.consentPublic) return false;
  return row.status === "approved" || row.status === "published";
}

/** Filter applied to anything public, so a mistake upstream cannot leak a private row. */
export function publicOnly<T extends Pick<Testimony, "consentPublic" | "status">>(rows: T[]): T[] {
  return rows.filter((row) => row.status === "published" && row.consentPublic);
}

export async function listPublicTestimonies(limit = 30): Promise<PublicTestimony[]> {
  // A preview has no database, and a testimony is never invented to fill the gap.
  if (previewContentMode()) return [];
  return q<PublicTestimony>(
    `SELECT id, author_name AS "authorName", body, published_at AS "publishedAt"
       FROM testimonies
      WHERE status = 'published' AND consent_public = true
      ORDER BY published_at DESC NULLS LAST
      LIMIT $1`,
    [limit],
  );
}
