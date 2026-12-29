/**
 * Attendance for services, programmes and other gatherings.
 *
 * The church asked for a register it can actually keep: who was in the room on a
 * given Sunday, who came late, how many guests, and a summary it can show the
 * leadership. Everything here is database-backed; nothing is computed from
 * hard-coded totals.
 *
 * Guest counting is deliberately separate from member records: a first-time
 * guest is a name on the session, not a fake member. The visitor register
 * (`src/lib/ops/visitors.ts`) is where follow-up lives.
 */
import { q, queryOne } from "@/lib/db";
import {
  ATTENDANCE_KINDS,
  ATTENDANCE_STATUSES,
  type AttendanceKind,
  type AttendanceStatus,
} from "./catalogue";

export { ATTENDANCE_KINDS, ATTENDANCE_STATUSES };
export type { AttendanceKind, AttendanceStatus };

export type Session = {
  id: string;
  kind: AttendanceKind;
  title: string;
  serviceKey: string | null;
  occursOn: string;
  startsAt: string | null;
  notes: string | null;
  createdAt: string;
  present: number;
  late: number;
  absent: number;
  guests: number;
};

export type AttendanceRow = {
  id: string;
  profileId: string | null;
  displayName: string;
  status: AttendanceStatus;
  isGuest: boolean;
  checkedInAt: string;
  note: string | null;
};

export function isAttendanceKind(value: string): value is AttendanceKind {
  return ATTENDANCE_KINDS.some((entry) => entry.value === value);
}

export function isAttendanceStatus(value: string): value is AttendanceStatus {
  return ATTENDANCE_STATUSES.some((entry) => entry.value === value);
}

/** "8 late of 61 recorded" style figures, from the rows actually stored. */
export function summarise(rows: Pick<AttendanceRow, "status" | "isGuest">[]) {
  const counts = { present: 0, late: 0, absent: 0, guests: 0, total: rows.length };
  for (const row of rows) {
    counts[row.status] += 1;
    if (row.isGuest) counts.guests += 1;
  }
  const expected = counts.present + counts.late + counts.absent;
  return {
    ...counts,
    attendanceRate: expected === 0 ? 0 : Math.round(((counts.present + counts.late) / expected) * 100),
  };
}

/**
 * The one-line summary shown under a session. A session with no rows says so
 * rather than showing "0 present", which reads like everybody stayed away.
 */
export function sessionSummary(row: Pick<Session, "present" | "late" | "absent" | "guests">): string {
  const total = row.present + row.late + row.absent;
  if (total === 0) return "No one recorded yet";
  const guests = row.guests > 0 ? `, ${row.guests} guest${row.guests === 1 ? "" : "s"}` : "";
  const late = row.late > 0 ? `, ${row.late} late` : "";
  return `${row.present} present${late}${guests}`;
}

export type SessionInput = {
  kind: string;
  title: string;
  occursOn: string;
  notes?: string | null;
  startsAt?: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function validateSessionInput(input: SessionInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!input.title.trim()) errors.title = "Give the gathering a name.";
  if (input.title.trim().length > 120) errors.title = "Keep the name under 120 characters.";
  if (!isAttendanceKind(input.kind)) errors.kind = "Choose the kind of gathering.";
  if (!ISO_DATE.test(input.occursOn)) errors.occursOn = "Choose the date of the gathering.";
  return errors;
}

export async function listSessions(limit = 20): Promise<Session[]> {
  return q<Session>(
    `SELECT s.id, s.kind, s.title, s.service_key AS "serviceKey",
            to_char(s.occurs_on, 'YYYY-MM-DD') AS "occursOn",
            s.starts_at AS "startsAt", s.notes, s.created_at AS "createdAt",
            COALESCE(SUM(CASE WHEN r.status = 'present' THEN 1 ELSE 0 END), 0)::int AS present,
            COALESCE(SUM(CASE WHEN r.status = 'late' THEN 1 ELSE 0 END), 0)::int AS late,
            COALESCE(SUM(CASE WHEN r.status = 'absent' THEN 1 ELSE 0 END), 0)::int AS absent,
            COALESCE(SUM(CASE WHEN r.is_guest THEN 1 ELSE 0 END), 0)::int AS guests
       FROM attendance_sessions s
       LEFT JOIN attendance_records r ON r.session_id = s.id
      GROUP BY s.id
      ORDER BY s.occurs_on DESC, s.created_at DESC
      LIMIT $1`,
    [limit],
  );
}

export async function getSession(id: string): Promise<Session | null> {
  return queryOne<Session>(
    `SELECT s.id, s.kind, s.title, s.service_key AS "serviceKey",
            to_char(s.occurs_on, 'YYYY-MM-DD') AS "occursOn",
            s.starts_at AS "startsAt", s.notes, s.created_at AS "createdAt",
            COALESCE(SUM(CASE WHEN r.status = 'present' THEN 1 ELSE 0 END), 0)::int AS present,
            COALESCE(SUM(CASE WHEN r.status = 'late' THEN 1 ELSE 0 END), 0)::int AS late,
            COALESCE(SUM(CASE WHEN r.status = 'absent' THEN 1 ELSE 0 END), 0)::int AS absent,
            COALESCE(SUM(CASE WHEN r.is_guest THEN 1 ELSE 0 END), 0)::int AS guests
       FROM attendance_sessions s
       LEFT JOIN attendance_records r ON r.session_id = s.id
      WHERE s.id = $1
      GROUP BY s.id`,
    [id],
  );
}

export async function listRecords(sessionId: string): Promise<AttendanceRow[]> {
  return q<AttendanceRow>(
    `SELECT id, profile_id AS "profileId", display_name AS "displayName", status,
            is_guest AS "isGuest", checked_in_at AS "checkedInAt", note
       FROM attendance_records
      WHERE session_id = $1
      ORDER BY checked_in_at ASC`,
    [sessionId],
  );
}

/** Active members, for the check-in picker. Never exposes more than a name. */
export async function memberOptions(): Promise<{ id: string; name: string }[]> {
  return q<{ id: string; name: string }>(
    `SELECT id, full_name AS name FROM profiles WHERE status = 'active' ORDER BY full_name`,
  );
}

/**
 * Attendance inside an explicit date range, used by the leadership reports. Counts
 * only — no names — so a report can be shared with leadership without carrying the
 * register with it.
 */
export async function attendanceForRange(from: string, to: string): Promise<{
  sessions: number;
  present: number;
  late: number;
  absent: number;
  guests: number;
}> {
  const rows = await q<{ sessions: number; present: number; late: number; absent: number; guests: number }>(
    `SELECT COUNT(DISTINCT s.id)::int AS sessions,
            COALESCE(SUM(CASE WHEN r.status = 'present' THEN 1 ELSE 0 END), 0)::int AS present,
            COALESCE(SUM(CASE WHEN r.status = 'late' THEN 1 ELSE 0 END), 0)::int AS late,
            COALESCE(SUM(CASE WHEN r.status = 'absent' THEN 1 ELSE 0 END), 0)::int AS absent,
            COALESCE(SUM(CASE WHEN r.is_guest THEN 1 ELSE 0 END), 0)::int AS guests
       FROM attendance_sessions s
       LEFT JOIN attendance_records r ON r.session_id = s.id
      WHERE s.occurs_on BETWEEN $1::date AND $2::date`,
    [from, to],
  );
  return rows[0] ?? { sessions: 0, present: 0, late: 0, absent: 0, guests: 0 };
}

/** Monthly attendance for the report page, one row per month with real counts. */
export async function monthlyAttendance(months = 6): Promise<
  { month: string; sessions: number; present: number; guests: number }[]
> {
  return q(
    `SELECT to_char(date_trunc('month', s.occurs_on), 'YYYY-MM') AS month,
            COUNT(DISTINCT s.id)::int AS sessions,
            COALESCE(SUM(CASE WHEN r.status IN ('present','late') THEN 1 ELSE 0 END), 0)::int AS present,
            COALESCE(SUM(CASE WHEN r.is_guest THEN 1 ELSE 0 END), 0)::int AS guests
       FROM attendance_sessions s
       LEFT JOIN attendance_records r ON r.session_id = s.id
      WHERE s.occurs_on >= date_trunc('month', current_date) - ($1 || ' months')::interval
      GROUP BY 1
      ORDER BY 1 DESC`,
    [months],
  );
}
