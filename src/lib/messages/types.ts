/**
 * Contact-message vocabulary.
 *
 * Everything in this file is presentation-free and database-free, so the same
 * labels are used by the visitor form, the administrator inbox, the delivery
 * queue and the tests.
 */

/**
 * Categories a visitor can choose. Deliberately short: each one has a named
 * route in `routing.ts`, and a category with no route would be a silent hole in
 * delivery.
 *
 * Pastoral care is **not** one of them. Private prayer and pastoral requests go
 * through `/prayer`, which has its own privacy rules; ordinary contact messages
 * must never become a second, less protected path to the same information.
 */
export const MESSAGE_CATEGORIES = [
  { key: "general", label: "General enquiry", description: "Anything that does not fit below." },
  { key: "first_time_visitor", label: "First-time visitor", description: "Planning a first visit." },
  { key: "service_info", label: "Service information", description: "Times, directions, what to expect." },
  { key: "programme_event", label: "Programme or event", description: "Events, registrations, ministries." },
  { key: "giving", label: "Giving", description: "Questions about giving and receipts." },
  { key: "other", label: "Something else", description: "Tell us in your own words." },
] as const;

export type MessageCategory = (typeof MESSAGE_CATEGORIES)[number]["key"];

const CATEGORY_KEYS = new Set<string>(MESSAGE_CATEGORIES.map((category) => category.key));

export function isMessageCategory(value: unknown): value is MessageCategory {
  return typeof value === "string" && CATEGORY_KEYS.has(value);
}

export function categoryLabel(value: string | null | undefined): string {
  if (!value) return "General enquiry";
  return MESSAGE_CATEGORIES.find((category) => category.key === value)?.label ?? "General enquiry";
}

/**
 * Handling states. `new` means "saved, not yet picked up"; `in_progress` means a
 * named person is dealing with it; `responded` means the church has replied;
 * `archived` means the office has finished with it. A message is never deleted
 * by the application, whatever state it reaches.
 */
export const MESSAGE_STATUSES = ["new", "in_progress", "responded", "archived"] as const;
export type MessageStatus = (typeof MESSAGE_STATUSES)[number];

const STATUS_KEYS = new Set<string>(MESSAGE_STATUSES);

export function isMessageStatus(value: unknown): value is MessageStatus {
  return typeof value === "string" && STATUS_KEYS.has(value);
}

export function statusLabel(value: string | null | undefined): string {
  switch (value) {
    case "in_progress":
      return "In progress";
    case "responded":
      return "Responded";
    case "archived":
      return "Archived";
    case "new":
    default:
      return "New";
  }
}

/**
 * Allowed handling transitions. Reopening is deliberate: an archived message
 * that needs a second reply can be brought back without creating a new record,
 * so the visitor's original wording is preserved.
 */
const TRANSITIONS: Record<MessageStatus, MessageStatus[]> = {
  new: ["in_progress", "responded", "archived"],
  in_progress: ["responded", "archived"],
  responded: ["archived", "in_progress"],
  archived: ["in_progress"],
};

export function canTransition(from: string, to: string): boolean {
  if (!isMessageStatus(from) || !isMessageStatus(to)) return false;
  return TRANSITIONS[from].includes(to);
}

export function nextStatuses(from: string): MessageStatus[] {
  return isMessageStatus(from) ? TRANSITIONS[from] : [];
}

/** Delivery states of a queued notification. */
export const OUTBOX_STATES = ["pending", "sending", "sent", "failed", "abandoned"] as const;
export type OutboxState = (typeof OUTBOX_STATES)[number];

export function outboxLabel(state: string): string {
  switch (state) {
    case "sending":
      return "Sending";
    case "sent":
      return "Sent";
    case "failed":
      return "Failed — will retry";
    case "abandoned":
      return "Abandoned — needs attention";
    case "pending":
    default:
      return "Pending";
  }
}

/**
 * A short, human-readable reference the visitor can quote.
 *
 * Twenty hexadecimal characters: **80 bits**, drawn from the platform's
 * cryptographically secure generator.
 *
 * The arithmetic matters, and an earlier revision got it wrong. For a space of
 * N values and n references, the chance that *some pair* collides is
 * approximately n² / 2N (the birthday bound). At 20 million messages:
 *
 *   • 32 bits (8 hex characters) — n² / 2N ≈ 4.7 × 10⁷. A collision is certain;
 *     it happens after roughly 77,000 messages with 50% probability.
 *   • 48 bits (12 hex characters) — n² / 2N ≈ 0.71, so the chance is
 *     1 − e^(−0.71) ≈ **51%**. Not 1 in a million; the earlier claim was wrong.
 *   • 80 bits (20 hex characters) — n² / 2N ≈ 1.7 × 10⁻¹⁰, about **1 in six
 *     billion**. This is the length that makes "unlikely" an honest word.
 *
 * Even so, a reference is only *probably* unique. `createContactMessage()`
 * relies on the unique index and retries on a collision rather than assuming one
 * cannot happen.
 *
 * Legacy compatibility: rows written by the earlier revisions keep their
 * eight- or twelve-character references (the 12-character form still carries
 * 48 bits, which is weak at scale — those rows are recognised, not rewritten),
 * and every place that validates a reference accepts 8, 12 or 20 characters.
 */
export const REFERENCE_LENGTH = 20;

/** Derive a reference from a UUID. Used for legacy rows and as a fallback. */
export function referenceFor(id: string): string {
  return id.replace(/-/g, "").slice(0, REFERENCE_LENGTH).toUpperCase();
}

/** A fresh 80-bit reference from the platform's secure random source. */
export function newReference(): string {
  const bytes = new Uint8Array(REFERENCE_LENGTH / 2);
  crypto.getRandomValues(bytes);
  let reference = "";
  for (const byte of bytes) reference += byte.toString(16).padStart(2, "0");
  return reference.toUpperCase();
}

/**
 * 8 (first release), 12 (first Phase 1b revision) or 20 (current) hexadecimal
 * characters. A legacy reference must keep working in search and lookup; a
 * malformed one must not.
 */
export const REFERENCE_PATTERN = /^[0-9A-F]{8}(?:[0-9A-F]{4})?(?:[0-9A-F]{8})?$/;

/** One-line summary used in the inbox list. */
export function messageSummary(subject: string | null, message: string, length = 90): string {
  const text = (subject && subject.trim()) || message.replace(/\s+/g, " ").trim();
  return text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;
}
