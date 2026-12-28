/**
 * Public visit requests and their deliberate handoff to the visitor register.
 *
 * A request says that somebody plans to come. It is not proof that they attended.
 * Staff therefore record the actual first-visit date before linking the request to
 * `visitor_records`; no member profile is created by this module at all.
 */
import { q, type SqlValue } from "@/lib/db";
import {
  isContactPreference,
  isIsoDate,
  normaliseEmail,
  type ContactPreference,
  type VisitorInput,
} from "./visitors-shared";

export type VisitRequestStore = {
  query<T = Record<string, unknown>>(sql: string, params?: readonly SqlValue[]): Promise<T[]>;
};

export const liveVisitRequestStore: VisitRequestStore = {
  query: (sql, params) => q(sql, params),
};

export type VisitRequest = {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  branchId: string | null;
  branchName: string | null;
  serviceLabel: string | null;
  visitDate: string | null;
  partySize: number;
  needsPrayer: boolean;
  notes: string | null;
  status: string;
  consentFollowUp: boolean;
  contactPreference: ContactPreference;
  visitorRecordId: string | null;
  createdAt: string;
};

const REQUEST_COLUMNS = `
  r.id,
  r.full_name AS "fullName",
  r.email,
  r.phone,
  r.branch_id AS "branchId",
  b.name AS "branchName",
  r.service_label AS "serviceLabel",
  to_char(r.visit_date, 'YYYY-MM-DD') AS "visitDate",
  r.party_size AS "partySize",
  r.needs_prayer AS "needsPrayer",
  r.notes,
  r.status,
  r.consent_follow_up AS "consentFollowUp",
  r.contact_preference AS "contactPreference",
  r.visitor_record_id AS "visitorRecordId",
  r.created_at AS "createdAt"`;

export async function listVisitRequests(
  options: { status?: string; limit?: number } = {},
  store: VisitRequestStore = liveVisitRequestStore,
): Promise<VisitRequest[]> {
  const params: SqlValue[] = [];
  const where: string[] = [];
  if (options.status) {
    params.push(options.status);
    where.push(`r.status = $${params.length}`);
  }
  params.push(Math.min(Math.max(options.limit ?? 100, 1), 500));
  return store.query<VisitRequest>(
    `SELECT ${REQUEST_COLUMNS}
       FROM visit_requests r
       LEFT JOIN branches b ON b.id = r.branch_id
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY r.created_at DESC
      LIMIT $${params.length}`,
    params,
  );
}

export async function getVisitRequest(
  id: string,
  store: VisitRequestStore = liveVisitRequestStore,
): Promise<VisitRequest | null> {
  const rows = await store.query<VisitRequest>(
    `SELECT ${REQUEST_COLUMNS}
       FROM visit_requests r
       LEFT JOIN branches b ON b.id = r.branch_id
      WHERE r.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export type VisitRequestInput = {
  fullName: string;
  email?: string | null;
  phone?: string | null;
  branchId?: string | null;
  serviceLabel?: string | null;
  visitDate?: string | null;
  partySize?: number;
  needsPrayer?: boolean;
  notes?: string | null;
  consentFollowUp?: boolean;
  contactPreference?: string | null;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validate only what the public form can supply; never invent a missing value. */
export function validateVisitRequestInput(input: VisitRequestInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.fullName.trim().length < 2) errors.fullName = "Please tell us your name.";
  if (input.fullName.trim().length > 120) errors.fullName = "Keep your name under 120 characters.";
  if (!input.email?.trim() && !input.phone?.trim()) {
    errors.contact = "Please give us an email address or a phone number.";
  }
  if (input.email && !EMAIL.test(input.email.trim())) errors.email = "That email address does not look right.";
  if (input.phone && !/^[+\d][\d\s-]{6,20}$/.test(input.phone.trim())) {
    errors.phone = "Enter a phone number we can dial, or leave it blank.";
  }
  if (input.visitDate && !isIsoDate(input.visitDate)) errors.visitDate = "Choose a real date.";
  if (input.branchId && !UUID.test(input.branchId)) errors.branchId = "Choose a listed branch.";
  if (input.serviceLabel && input.serviceLabel.trim().length > 80) {
    errors.serviceLabel = "Keep the gathering name under 80 characters.";
  }
  const partySize = input.partySize ?? 1;
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 50) {
    errors.partySize = "Please enter between 1 and 50 people.";
  }
  if (input.contactPreference && !isContactPreference(input.contactPreference)) {
    errors.contactPreference = "Choose one of the listed contact preferences.";
  }
  if (
    input.consentFollowUp &&
    (!input.contactPreference || input.contactPreference === "none")
  ) {
    errors.contactPreference = "Choose a contact method, or leave follow-up consent unticked.";
  }
  if (input.notes && input.notes.trim().length > 2000) errors.notes = "Keep your note under 2,000 characters.";
  if (input.needsPrayer && !input.consentFollowUp) {
    errors.consentFollowUp = "Please agree to follow-up if you would like the pastoral team to contact you about prayer.";
  }
  return errors;
}

/**
 * Convert a request to the register only after staff supply the actual date.
 * Consent remains the visitor's choice; a request without it can be registered
 * as a guest but can never be scheduled for contact.
 */
export function visitorInputFromRequest(
  request: Pick<
    VisitRequest,
    | "fullName"
    | "email"
    | "phone"
    | "serviceLabel"
    | "consentFollowUp"
    | "contactPreference"
  >,
  actualFirstVisitOn: string,
): VisitorInput {
  return {
    fullName: request.fullName,
    email: request.email,
    phone: request.phone,
    firstVisitOn: actualFirstVisitOn,
    gathering: request.serviceLabel,
    contactPreference: request.consentFollowUp ? request.contactPreference : "none",
    consentFollowUp: request.consentFollowUp,
  };
}

/** Normalise an email for duplicate checks without changing the stored address. */
export function requestEmail(request: Pick<VisitRequest, "email">): string {
  return normaliseEmail(request.email);
}
