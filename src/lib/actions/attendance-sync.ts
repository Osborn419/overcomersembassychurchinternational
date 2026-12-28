"use server";

/**
 * Self-service attendance, including the offline queue's arrival point.
 *
 * A member may record only their own attendance. The write is idempotent:
 * `attendance_records_member_once` enforces one member per session and the insert
 * uses `ON CONFLICT DO NOTHING`, so replay after a timeout cannot create a second
 * record. Every input receives its own outcome, including sign-in and validation
 * failures, so the device never has to guess whether its item was accepted.
 */
import { q, queryOne } from "@/lib/db";
import { getActor } from "@/lib/auth/session";
import type { SubmitOutcome } from "@/lib/attendance/offline-queue";
import { parseSelfCheckIn, selfCheckInWindowError, type SelfCheckInInput } from "@/lib/attendance/self-check-in";

export type AttendanceSyncResult = {
  ok: boolean;
  results: SubmitOutcome[];
  message: string;
};

function outcomeId(input: SelfCheckInInput): string {
  return typeof input.id === "string" ? input.id : "";
}

export async function submitOwnAttendance(inputs: SelfCheckInInput[]): Promise<AttendanceSyncResult> {
  const actor = await getActor();
  const queued = Array.isArray(inputs) ? inputs.slice(0, 50) : [];

  if (!actor) {
    return {
      ok: false,
      results: queued.map((input) => ({
        id: outcomeId(input),
        outcome: "rejected",
        message: "Your sign-in has expired. Sign in again, then send this check-in again from the attendance page.",
      })),
      message: "Sign in to record your attendance.",
    };
  }

  const profile = await queryOne<{ displayName: string }>(
    `SELECT coalesce(nullif(trim(full_name), ''), email) AS "displayName" FROM profiles WHERE id = $1`,
    [actor.id],
  );
  if (!profile) {
    return {
      ok: false,
      results: queued.map((input) => ({
        id: outcomeId(input),
        outcome: "rejected",
        message: "Your member record could not be found. Contact the church office before sending again.",
      })),
      message: "Your member record could not be found.",
    };
  }

  const results: SubmitOutcome[] = [];
  let recorded = 0;

  for (const input of queued) {
    const id = outcomeId(input);
    const parsed = parseSelfCheckIn(input);
    if (!parsed.ok) {
      results.push({ id, outcome: "rejected", message: parsed.message });
      continue;
    }

    const session = await queryOne<{ id: string; occursOn: string }>(
      `SELECT id, to_char(occurs_on, 'YYYY-MM-DD') AS "occursOn"
         FROM attendance_sessions WHERE id = $1`,
      [parsed.value.sessionId],
    );
    if (!session) {
      results.push({ id, outcome: "rejected", message: "That gathering is not in the register." });
      continue;
    }

    const windowError = selfCheckInWindowError(session.occursOn);
    if (windowError) {
      results.push({ id, outcome: "rejected", message: windowError });
      continue;
    }

    const inserted = await q<{ id: string }>(
      `INSERT INTO attendance_records
         (session_id, profile_id, display_name, status, is_guest, checked_in_at, recorded_by, note)
       VALUES ($1, $2, $3, $4, false, $5, $2, 'Self check-in')
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [
        parsed.value.sessionId,
        actor.id,
        profile.displayName,
        parsed.value.status,
        parsed.value.checkedInAt,
      ],
    );

    if (inserted.length > 0) {
      recorded += 1;
      results.push({ id, outcome: "recorded" });
    } else {
      results.push({ id, outcome: "duplicate", message: "You were already recorded for this gathering." });
    }
  }

  return {
    ok: true,
    results,
    message:
      recorded === 0
        ? "Nothing new was recorded."
        : `${recorded} check-in${recorded === 1 ? "" : "s"} recorded.`,
  };
}
