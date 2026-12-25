/**
 * The visitor and first-time guest register.
 *
 * Separate from member profiles on purpose: a guest is not a member, and the
 * church must be able to follow up without creating an account for someone who
 * only came once. Consent is explicit — a visitor who did not agree to be
 * contacted is not contacted, and the UI cannot select them for follow-up.
 *
 * Conversion records the member profile that already exists with the same email;
 * this module never creates a member account, because account creation belongs to
 * registration (password, consent, verification) and doing it here would bypass
 * all of that.
 */
import { q, queryOne } from "@/lib/db";

export type FollowUpStatus = "new" | "contacted" | "visited_again" | "converted" | "closed";

export const FOLLOW_UP_STATUSES: { value: FollowUpStatus; label: string }[] = [
  { value: "new", label: "New — not contacted" },
  { value: "contacted", label: "Contacted" },
  { value: "visited_again", label: "Came again" },
  { value: "converted", label: "Now a member" },
  { value: "closed", label: "Closed" },
];

export type Visitor = {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  firstVisitOn: string;
  gathering: string | null;
  invitedBy: string | null;
  consentFollowUp: boolean;
  followUpOwner: string | null;
  followUpStatus: FollowUpStatus;
  followUpNote: string | null;
  followUpAt: string | null;
  convertedProfileId: string | null;
  createdAt: string;
};

export function isFollowUpStatus(value: string): value is FollowUpStatus {
  return FOLLOW_UP_STATUSES.some((entry) => entry.value === value);
}

export type VisitorInput = {
  fullName: string;
  phone?: string | null;
  email?: string | null;
  firstVisitOn: string;
  gathering?: string | null;
  invitedBy?: string | null;
  consentFollowUp: boolean;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * A guest can be recorded with only a name and the date they came — the church
 * may know nothing else yet — but any contact detail given must be valid, and
 * follow-up consent cannot be assumed.
 */
export function validateVisitorInput(input: VisitorInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.fullName.trim().length < 2) errors.fullName = "Enter the visitor's name.";
  if (input.fullName.trim().length > 120) errors.fullName = "Keep the name under 120 characters.";
  if (!ISO_DATE.test(input.firstVisitOn)) errors.firstVisitOn = "Choose the date of the first visit.";
  if (input.phone && !/^[+\d][\d\s-]{6,20}$/.test(input.phone.trim())) {
    errors.phone = "Enter a phone number we can dial, or leave it blank.";
  }
  if (input.email && !EMAIL.test(input.email.trim())) {
    errors.email = "Enter a valid email address, or leave it blank.";
  }
  if (input.consentFollowUp && !input.phone?.trim() && !input.email?.trim()) {
    errors.consentFollowUp = "Follow-up needs a phone number or an email address.";
  }
  return errors;
}

/** A visitor may only be marked for contact when they agreed to it. */
export function canContact(visitor: Pick<Visitor, "consentFollowUp">): boolean {
  return visitor.consentFollowUp === true;
}

export function visitorStats(rows: Pick<Visitor, "followUpStatus" | "firstVisitOn">[]) {
  const byStatus = new Map<FollowUpStatus, number>();
  for (const row of rows) byStatus.set(row.followUpStatus, (byStatus.get(row.followUpStatus) ?? 0) + 1);
  return {
    total: rows.length,
    awaitingContact: rows.filter((row) => row.followUpStatus === "new").length,
    converted: rows.filter((row) => row.followUpStatus === "converted").length,
    byStatus: Object.fromEntries(byStatus) as Record<string, number>,
  };
}

export async function listVisitors(limit = 100): Promise<Visitor[]> {
  return q<Visitor>(
    `SELECT id, full_name AS "fullName", phone, email,
            to_char(first_visit_on, 'YYYY-MM-DD') AS "firstVisitOn",
            gathering, invited_by AS "invitedBy", consent_follow_up AS "consentFollowUp",
            follow_up_owner AS "followUpOwner", follow_up_status AS "followUpStatus",
            follow_up_note AS "followUpNote", follow_up_at AS "followUpAt",
            converted_profile_id AS "convertedProfileId", created_at AS "createdAt"
       FROM visitor_records
      ORDER BY first_visit_on DESC, created_at DESC
      LIMIT $1`,
    [limit],
  );
}

export async function getVisitor(id: string): Promise<Visitor | null> {
  return queryOne<Visitor>(
    `SELECT id, full_name AS "fullName", phone, email,
            to_char(first_visit_on, 'YYYY-MM-DD') AS "firstVisitOn",
            gathering, invited_by AS "invitedBy", consent_follow_up AS "consentFollowUp",
            follow_up_owner AS "followUpOwner", follow_up_status AS "followUpStatus",
            follow_up_note AS "followUpNote", follow_up_at AS "followUpAt",
            converted_profile_id AS "convertedProfileId", created_at AS "createdAt"
       FROM visitor_records WHERE id = $1`,
    [id],
  );
}

/**
 * The member profile that already registered with this email, if any. Conversion
 * links the two records instead of duplicating a person.
 */
export async function matchingProfile(email: string | null): Promise<{ id: string; name: string } | null> {
  if (!email) return null;
  return queryOne<{ id: string; name: string }>(
    `SELECT id, full_name AS name FROM profiles WHERE lower(email) = lower($1) LIMIT 1`,
    [email],
  );
}
