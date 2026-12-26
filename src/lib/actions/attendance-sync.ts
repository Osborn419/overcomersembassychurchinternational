"use server";

/**
 * Self-service attendance, including the offline queue's arrival point.
 *
 * A member may record **their own** attendance. They may not record anyone else's,
 * and they may not change a status the office already set: the register is the
 * church's record, and a self-service write that could overwrite it would make the
 * register worthless.
 *
 * The write is idempotent. `attendance_records` carries a partial unique index on
 * `(session_id, profile_id)`, and this action inserts with `ON CONFLICT DO NOTHING`,
 * so replaying a queue after a timeout that actually succeeded produces a
 * `duplicate` outcome instead of a second row.
 */
import { q, queryOne } from "@/lib/db";
import { getActor } from "@/lib/auth/session";
import type { CheckInStatus, SubmitOutcome } from "@/lib/attendance/offline-queue";

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** How old a gathering may be and still be self-recorded. */
const WINDOW_DAYS = 14;

type Incoming = {
  id?: unknown;
  sessionId?: unknown;
  status?: unknown;
  checkedInAt?: unknown;
};

export type AttendanceSyncResult = {
  ok: boolean;
  results: SubmitOutcome[];
  message: string;
};

function parse(input: Incoming): { sessionId: string; status: CheckInStatus; checkedInAt: string } | null {
  const sessionId = typeof input.sessionId === "string" ? input.sessionId.trim() : "";
  const status = input.status === "late" ? "late" : "present";
  const checkedInAt = typeof input.checkedInAt === "string" ? input.checkedInAt : "";
  if (!sessionId) return null;
  if (!ISO.test(checkedInAt) || Number.isNaN(Date.parse(checkedInAt))) return null;
  // A check-in cannot be in the future, and a device clock that is hours ahead is
  // not a reason to refuse it — clamp to now instead.
  const when = new Date(checkedInAt);
  const now = new Date();
  const stamp = when.getTime() > now.getTime() ? now : when;
  return { sessionId, status, checkedInAt: stamp.toISOString() };
}

export async function submitOwnAttendance(inputs: Incoming[]): Promise<AttendanceSyncResult> {
  const actor = await getActor();
  if (!actor) {
    return { ok: false, results: [], message: "Sign in to record your attendance." };
  }

  const results: SubmitOutcome[] = [];
  let recorded = 0;

  for (const input of Array.isArray(inputs) ? inputs.slice(0, 50) : []) {
    const parsed = parse(input);
    const id = typeof input.id === "string" ? input.id : "";
    if (!parsed) {
      results.push({ id, outcome: "rejected", message: "The check-in is malformed." });
      continue;
    }

    const session = await queryOne<{ id: string; occursOn: string }>(
      `SELECT id, to_char(occurs_on, 'YYYY-MM-DD') AS "occursOn"
         FROM attendance_sessions
        WHERE id = $1`,
      [parsed.sessionId],
    );

    if (!session) {
      results.push({ id, outcome: "rejected", message: "That gathering is not in the register." });
      continue;
    }

    const age = Date.now() - Date.parse(`${session.occursOn}T00:00:00Z`);
    if (age > WINDOW_DAYS * 24 * 60 * 60 * 1000) {
      results.push({
        id,
        outcome: "rejected",
        message: "That gathering is older than the self check-in window; ask the office to correct it.",
      });
      continue;
    }

    const profile = await queryOne<{ displayName: string }>(
      `SELECT coalesce(nullif(trim(full_name), ''), email) AS "displayName" FROM profiles WHERE id = $1`,
      [actor.id],
    );

    const inserted = await q<{ id: string }>(
      `INSERT INTO attendance_records (session_id, profile_id, display_name, status, is_guest, checked_in_at, recorded_by, note)
       VALUES ($1, $2, $3, $4, false, $5, $2, 'Self check-in')
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [parsed.sessionId, actor.id, profile?.displayName ?? "Member", parsed.status, parsed.checkedInAt],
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
