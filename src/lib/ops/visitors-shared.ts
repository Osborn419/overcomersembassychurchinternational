/**
 * The visitor register's vocabulary, types and pure rules.
 *
 * Split from `visitors.ts` on purpose: the admin forms are client components and
 * import these constants and types, while `visitors.ts` also opens the database.
 * Keeping the database out of this file is what keeps `pg` out of the browser
 * bundle — the same reason `catalogue.ts` exists for the other operations.
 *
 * Nothing here touches a database or a request.
 */
import { FOLLOW_UP_STATUSES, type FollowUpStatus } from "./catalogue";

export { FOLLOW_UP_STATUSES };
export type { FollowUpStatus };
/* ------------------------------------------------------------- vocabulary */

export const CONTACT_PREFERENCES = [
  { value: "either", label: "Either — no preference given" },
  { value: "call", label: "Phone call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "Email" },
  { value: "none", label: "Do not contact" },
] as const;

export type ContactPreference = (typeof CONTACT_PREFERENCES)[number]["value"];

export const FOLLOW_UP_CHANNELS = [
  { value: "call", label: "Phone call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "Email" },
  { value: "visit", label: "Visit in person" },
  { value: "other", label: "Other" },
] as const;

export type FollowUpChannel = (typeof FOLLOW_UP_CHANNELS)[number]["value"];

/** The state of one follow-up task, in the words the dashboard uses. */
export const FOLLOW_UP_TASK_STATUSES = [
  { value: "pending", label: "Pending — nobody has reached them yet" },
  { value: "contacted", label: "Contacted — waiting for an outcome" },
  { value: "completed", label: "Completed" },
] as const;

export type FollowUpTaskStatus = (typeof FOLLOW_UP_TASK_STATUSES)[number]["value"];

export function isContactPreference(value: string): value is ContactPreference {
  return CONTACT_PREFERENCES.some((entry) => entry.value === value);
}

export function isFollowUpChannel(value: string): value is FollowUpChannel {
  return FOLLOW_UP_CHANNELS.some((entry) => entry.value === value);
}

export function isFollowUpTaskStatus(value: string): value is FollowUpTaskStatus {
  return FOLLOW_UP_TASK_STATUSES.some((entry) => entry.value === value);
}

export function isFollowUpStatus(value: string): value is FollowUpStatus {
  return FOLLOW_UP_STATUSES.some((entry) => entry.value === value);
}

/* ------------------------------------------------------------------ types */

export type Visitor = {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  firstVisitOn: string;
  gathering: string | null;
  invitedBy: string | null;
  heardAbout: string | null;
  contactPreference: ContactPreference;
  consentFollowUp: boolean;
  followUpOwner: string | null;
  followUpOwnerName: string | null;
  followUpStatus: FollowUpStatus;
  followUpNote: string | null;
  followUpAt: string | null;
  convertedProfileId: string | null;
  createdAt: string;
  /** Visits logged after the first one. Zero means they have not been back. */
  visitCount: number;
  lastVisitOn: string | null;
  /** The next open follow-up that is due, if any. */
  nextFollowUpOn: string | null;
  openFollowUps: number;
};

export type VisitorVisit = {
  id: string;
  visitorId: string;
  visitedOn: string;
  gathering: string | null;
  note: string | null;
  createdAt: string;
};

export type VisitorFollowUp = {
  id: string;
  visitorId: string;
  ownerId: string | null;
  ownerName: string | null;
  channel: FollowUpChannel;
  status: FollowUpTaskStatus;
  dueOn: string | null;
  completedAt: string | null;
  outcome: string | null;
  createdAt: string;
};

export type FollowUpOwner = { id: string; name: string };

/* ------------------------------------------------------------- validation */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export type VisitorInput = {
  fullName: string;
  phone?: string | null;
  email?: string | null;
  firstVisitOn: string;
  gathering?: string | null;
  invitedBy?: string | null;
  heardAbout?: string | null;
  contactPreference?: string | null;
  consentFollowUp: boolean;
};

/**
 * A guest can be recorded with only a name and the date they came — the church
 * may know nothing else yet — but any contact detail given must be valid, and
 * follow-up consent cannot be assumed. Contact details are collected only when
 * they exist: nothing here is required except the name and the date.
 */
export function validateVisitorInput(input: VisitorInput): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = input.fullName.trim();
  if (name.length < 2) errors.fullName = "Enter the visitor's name.";
  if (name.length > 120) errors.fullName = "Keep the name under 120 characters.";
  if (!isIsoDate(input.firstVisitOn)) errors.firstVisitOn = "Choose the date of the first visit.";
  if (input.phone && !/^[+\d][\d\s-]{6,20}$/.test(input.phone.trim())) {
    errors.phone = "Enter a phone number we can dial, or leave it blank.";
  }
  if (input.email && !EMAIL.test(input.email.trim())) {
    errors.email = "Enter a valid email address, or leave it blank.";
  }
  if (input.heardAbout && input.heardAbout.trim().length > 80) {
    errors.heardAbout = "Keep this under 80 characters.";
  }
  if (input.invitedBy && input.invitedBy.trim().length > 120) {
    errors.invitedBy = "Keep this under 120 characters.";
  }
  if (input.contactPreference && !isContactPreference(input.contactPreference)) {
    errors.contactPreference = "Choose one of the listed contact preferences.";
  }
  if (input.consentFollowUp && !input.phone?.trim() && !input.email?.trim()) {
    errors.consentFollowUp = "Follow-up needs a phone number or an email address.";
  }
  if (!input.consentFollowUp && input.contactPreference === "either") {
    // Not an error: a guest who did not consent still keeps a record. The
    // preference is simply ignored when nobody may contact them.
  }
  return errors;
}

export type VisitInput = { visitedOn: string; gathering?: string | null; note?: string | null };

export function validateVisitInput(input: VisitInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isIsoDate(input.visitedOn)) errors.visitedOn = "Choose the date of the visit.";
  if (input.gathering && input.gathering.trim().length > 80) {
    errors.gathering = "Keep the gathering under 80 characters.";
  }
  if (input.note && input.note.trim().length > 500) {
    errors.note = "Keep the note under 500 characters.";
  }
  return errors;
}

export type FollowUpInput = {
  channel: string;
  dueOn?: string | null;
  ownerId?: string | null;
  note?: string | null;
};

export function validateFollowUpInput(input: FollowUpInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isFollowUpChannel(input.channel)) errors.channel = "Choose how the follow-up will happen.";
  if (input.dueOn && !isIsoDate(input.dueOn)) errors.dueOn = "Choose a real date.";
  if (input.note && input.note.trim().length > 1000) {
    errors.note = "Keep the note under 1,000 characters.";
  }
  return errors;
}

export function validateOutcome(input: { status: string; outcome?: string | null }): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isFollowUpTaskStatus(input.status)) errors.status = "Choose what happened.";
  if (input.status === "completed" && !input.outcome?.trim()) {
    errors.outcome = "Say what happened before marking this complete.";
  }
  if (input.outcome && input.outcome.trim().length > 1000) {
    errors.outcome = "Keep the outcome under 1,000 characters.";
  }
  return errors;
}

/** A visitor may only be marked for contact when they agreed to it. */
export function canContact(visitor: Pick<Visitor, "consentFollowUp">): boolean {
  return visitor.consentFollowUp === true;
}

/**
 * Duplicate detection, on the server and before the insert.
 *
 * Email and phone are the identifiers a church actually has; the same person
 * registering twice is the failure this prevents. Comparison is defensive:
 * emails and names case-insensitive, phone numbers by their last nine digits so
 * `+233 24 123 4567` and `024 123 4567` are the same number.
 */
export function normalisePhone(phone: string | null | undefined): string {
  return (phone ?? "").replace(/\D/g, "").slice(-9);
}

export function normaliseEmail(email: string | null | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

/* ----------------------------------------------------------- pure readouts */

export type FollowUpState = "done" | "overdue" | "due-today" | "upcoming" | "undated";

export function followUpState(
  followUp: Pick<VisitorFollowUp, "status" | "dueOn">,
  today = todayIso(),
): FollowUpState {
  if (followUp.status === "completed") return "done";
  if (!followUp.dueOn) return "undated";
  if (followUp.dueOn < today) return "overdue";
  if (followUp.dueOn === today) return "due-today";
  return "upcoming";
}

/** First-time or returning — decided by logged visits, not by a typed status. */
export function visitorKind(visitor: Pick<Visitor, "visitCount">): "first-time" | "returning" {
  return visitor.visitCount > 0 ? "returning" : "first-time";
}

export function todayIso(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function daysBefore(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export type VisitorDashboard = {
  total: number;
  firstTime: number;
  returning: number;
  recent: number;
  pendingFollowUps: number;
  overdueFollowUps: number;
  contactedFollowUps: number;
  completedFollowUps: number;
  /** Completed as a share of every follow-up ever raised, 0–100. */
  completionRate: number;
  withoutConsent: number;
};

/**
 * The dashboard, computed from the rows the page already has.
 *
 * Deliberately arithmetic over lists rather than a second round of COUNT
 * queries: the register is small (a church, not a mailing list), the numbers
 * cannot disagree with the list underneath them, and the rule is testable
 * without a database.
 */
export function visitorDashboard(
  visitors: Pick<Visitor, "firstVisitOn" | "lastVisitOn" | "visitCount" | "consentFollowUp">[],
  followUps: Pick<VisitorFollowUp, "status" | "dueOn">[],
  today = todayIso(),
  recentWithinDays = 30,
): VisitorDashboard {
  const recentFrom = daysBefore(today, recentWithinDays);
  const firstTime = visitors.filter((visitor) => visitorKind(visitor) === "first-time").length;
  const pending = followUps.filter((row) => row.status !== "completed");
  const completed = followUps.filter((row) => row.status === "completed").length;

  return {
    total: visitors.length,
    firstTime,
    returning: visitors.length - firstTime,
    recent: visitors.filter((visitor) => (visitor.lastVisitOn ?? visitor.firstVisitOn) >= recentFrom).length,
    pendingFollowUps: pending.length,
    overdueFollowUps: pending.filter((row) => row.dueOn !== null && row.dueOn < today).length,
    contactedFollowUps: pending.filter((row) => row.status === "contacted").length,
    completedFollowUps: completed,
    completionRate: followUps.length === 0 ? 0 : Math.round((completed / followUps.length) * 100),
    withoutConsent: visitors.filter((visitor) => !visitor.consentFollowUp).length,
  };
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

