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
 * Twelve hexadecimal characters, taken from the message's random UUID: 48 bits.
 * An earlier version used eight characters — only 32 bits — and the claim that
 * it "cannot collide" was wrong: by the birthday bound a 32-bit space reaches a
 * 1-in-a-million chance after roughly 93 messages and a 50% chance near 77,000.
 * 48 bits pushes that to about 1 in a million at 20 million messages, which is
 * far beyond this church's traffic.
 *
 * Even so, a reference is only *probably* unique, so `createContactMessage()`
 * also relies on the unique index and retries on a collision rather than
 * assuming one cannot happen. Existing rows keep the reference migration 010
 * gave them; the two lengths are both accepted wherever a reference is shown or
 * searched.
 */
export const REFERENCE_LENGTH = 12;

export function referenceFor(id: string): string {
  return id.replace(/-/g, "").slice(0, REFERENCE_LENGTH).toUpperCase();
}

/** Matches a reference in either the 8-character (legacy) or 12-character form. */
export const REFERENCE_PATTERN = /^[0-9A-F]{8}(?:[0-9A-F]{4})?$/;

/** One-line summary used in the inbox list. */
export function messageSummary(subject: string | null, message: string, length = 90): string {
  const text = (subject && subject.trim()) || message.replace(/\s+/g, " ").trim();
  return text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text;
}
