import type { CheckInStatus } from "./offline-queue";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export type SelfCheckInInput = {
  id?: unknown;
  sessionId?: unknown;
  status?: unknown;
  checkedInAt?: unknown;
};

export type ParsedSelfCheckIn = {
  sessionId: string;
  status: CheckInStatus;
  checkedInAt: string;
};

/**
 * Validates a queued self check-in before any database query. Invalid data is a
 * permanent rejection, not a network failure that should be retried forever.
 * A clock a little ahead is clamped to the server time; a missing or malformed
 * timestamp is refused rather than silently turned into the current time.
 */
export function parseSelfCheckIn(
  input: SelfCheckInInput,
  now = new Date(),
): { ok: true; value: ParsedSelfCheckIn } | { ok: false; message: string } {
  const sessionId = typeof input.sessionId === "string" ? input.sessionId.trim() : "";
  if (!UUID.test(sessionId)) {
    return { ok: false, message: "The gathering id is not valid." };
  }
  if (input.status !== "present" && input.status !== "late") {
    return { ok: false, message: "The attendance status must be present or late." };
  }
  if (
    typeof input.checkedInAt !== "string" ||
    !ISO_TIMESTAMP.test(input.checkedInAt) ||
    Number.isNaN(Date.parse(input.checkedInAt))
  ) {
    return { ok: false, message: "The check-in time is not a valid timestamp." };
  }

  const requested = new Date(input.checkedInAt);
  return {
    ok: true,
    value: {
      sessionId,
      status: input.status,
      checkedInAt: (requested.getTime() > now.getTime() ? now : requested).toISOString(),
    },
  };
}

/** The office controls the self-service window; future gatherings are not open. */
export function selfCheckInWindowError(occursOn: string, now = new Date()): string | null {
  const occursAt = ISO_DATE.test(occursOn) ? Date.parse(`${occursOn}T00:00:00Z`) : Number.NaN;
  if (Number.isNaN(occursAt) || new Date(occursAt).toISOString().slice(0, 10) !== occursOn) {
    return "The gathering date is not valid; ask the office to correct the register.";
  }
  const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  if (occursAt > today) return "This gathering has not started yet.";
  if (today - occursAt > 14 * 24 * 60 * 60 * 1000) {
    return "That gathering is older than the self check-in window; ask the office to correct it.";
  }
  return null;
}
