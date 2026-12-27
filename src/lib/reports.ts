/**
 * Leadership reports.
 *
 * One date range, one set of figures, and one CSV built from exactly the same
 * queries the page renders — so what the treasurer prints and what the CSV contains
 * cannot drift apart.
 *
 * Permissions are applied per block, not per page: a reports reader sees membership
 * and Academy figures; attendance and visitor figures need `attendance.manage`;
 * giving figures need `finance.view` and never include a donor name.
 */
import { q } from "@/lib/db";
import { attendanceForRange } from "@/lib/ops/attendance";
import { formatGhs, listGiving, summariseGiving } from "@/lib/ops/finance";

export type ReportRange = { from: string; to: string; label: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Default to the current month in the church's timezone (Africa/Accra = UTC). */
export function resolveRange(params: { from?: string; to?: string }, today = new Date()): ReportRange {
  const defaultTo = today.toISOString().slice(0, 10);
  const defaultFrom = `${defaultTo.slice(0, 7)}-01`;
  const to = params.to && ISO_DATE.test(params.to) ? params.to : defaultTo;
  const fromRaw = params.from && ISO_DATE.test(params.from) ? params.from : defaultFrom;
  // Refuse a backwards range rather than silently swapping it.
  const from = fromRaw > to ? defaultFrom : fromRaw;
  return { from, to, label: `${from} → ${to}` };
}

export type LeadershipReport = {
  range: ReportRange;
  membership: { joined: number; active: number };
  academy: { participants: number; attempts: number; average: number | null; passed: number };
  programmes: { published: number; registrations: number };
  communication: { received: number; handled: number };
  attendance: { sessions: number; present: number; late: number; guests: number } | null;
  visitors: { firstVisits: number; awaitingContact: number; converted: number } | null;
  giving: { total: number; verified: number; entries: number } | null;
};

export async function buildLeadershipReport(
  range: ReportRange,
  options: { attendance: boolean; giving: boolean },
): Promise<LeadershipReport> {
  const [joined, active, academy, programmes, registrations, communication, attendance, visitors, giving] =
    await Promise.all([
      q<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM profiles WHERE created_at::date BETWEEN $1::date AND $2::date`,
        [range.from, range.to],
      ),
      q<{ n: number }>(`SELECT COUNT(*)::int AS n FROM profiles WHERE status = 'active'`),
      q<{ participants: number; attempts: number; average: number | null; passed: number }>(
        `WITH per_quiz_best AS (
           SELECT profile_id, quiz_id,
                  MAX(score_percent)::int AS best_percent,
                  BOOL_OR(COALESCE(passed, false)) AS best_passed,
                  COUNT(*)::int AS attempt_count
             FROM attempts
            WHERE status IN ('submitted', 'expired')
              AND score_percent IS NOT NULL
              AND submitted_at::date BETWEEN $1::date AND $2::date
            GROUP BY profile_id, quiz_id
         )
         SELECT COUNT(*)::int AS participants,
                COALESCE(SUM(attempt_count), 0)::int AS attempts,
                ROUND(AVG(best_percent))::int AS average,
                COUNT(*) FILTER (WHERE best_passed)::int AS passed
           FROM per_quiz_best`,
        [range.from, range.to],
      ),
      q<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM events
          WHERE is_published = true AND starts_at::date BETWEEN $1::date AND $2::date`,
        [range.from, range.to],
      ),
      q<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM event_registrations
          WHERE created_at::date BETWEEN $1::date AND $2::date`,
        [range.from, range.to],
      ),
      q<{ received: number; handled: number }>(
        `SELECT COUNT(*)::int AS received,
                COUNT(*) FILTER (WHERE status IN ('resolved','closed'))::int AS handled
           FROM contact_messages
          WHERE created_at::date BETWEEN $1::date AND $2::date`,
        [range.from, range.to],
      ),
      options.attendance ? attendanceForRange(range.from, range.to) : Promise.resolve(null),
      options.attendance
        ? q<{ firstVisits: number; awaiting: number; converted: number }>(
            `SELECT COUNT(*)::int AS "firstVisits",
                    COUNT(*) FILTER (WHERE follow_up_status = 'new')::int AS awaiting,
                    COUNT(*) FILTER (WHERE follow_up_status = 'converted')::int AS converted
               FROM visitor_records
              WHERE first_visit_on BETWEEN $1::date AND $2::date`,
            [range.from, range.to],
          ).then((rows) => ({
            firstVisits: rows[0]?.firstVisits ?? 0,
            awaitingContact: rows[0]?.awaiting ?? 0,
            converted: rows[0]?.converted ?? 0,
          }))
        : Promise.resolve(null),
      options.giving
        ? listGiving(range.from, range.to).then((rows) => {
            const totals = summariseGiving(rows);
            return { total: totals.total, verified: totals.verified, entries: totals.count };
          })
        : Promise.resolve(null),
    ]);

  return {
    range,
    membership: { joined: joined[0]?.n ?? 0, active: active[0]?.n ?? 0 },
    academy: {
      participants: academy[0]?.participants ?? 0,
      attempts: academy[0]?.attempts ?? 0,
      average: academy[0]?.average ?? null,
      passed: academy[0]?.passed ?? 0,
    },
    programmes: { published: programmes[0]?.n ?? 0, registrations: registrations[0]?.n ?? 0 },
    communication: { received: communication[0]?.received ?? 0, handled: communication[0]?.handled ?? 0 },
    attendance: attendance ? { sessions: attendance.sessions, present: attendance.present, late: attendance.late, guests: attendance.guests } : null,
    visitors,
    giving,
  };
}

function cell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * A single CSV with a row per figure, so leadership can total columns in a
 * spreadsheet. Only blocks the caller is allowed to see are written; the rest are
 * omitted rather than blanked, because a blank column invites someone to fill it in.
 */
export function reportCsv(report: LeadershipReport): string {
  const rows: (string | number)[][] = [
    ["Section", "Figure", "Value", "Period"],
    ["Membership", "New members", report.membership.joined, report.range.label],
    ["Membership", "Active members", report.membership.active, report.range.label],
    ["Academy", "Participants (one per quiz)", report.academy.participants, report.range.label],
    ["Academy", "Marked attempts", report.academy.attempts, report.range.label],
    ["Academy", "Best-score average (%)", report.academy.average ?? 0, report.range.label],
    ["Academy", "Passed (best score)", report.academy.passed, report.range.label],
    ["Programmes", "Published programmes", report.programmes.published, report.range.label],
    ["Programmes", "Registrations", report.programmes.registrations, report.range.label],
    ["Communication", "Messages received", report.communication.received, report.range.label],
    ["Communication", "Messages handled", report.communication.handled, report.range.label],
  ];
  if (report.attendance) {
    rows.push(
      ["Attendance", "Registers", report.attendance.sessions, report.range.label],
      ["Attendance", "Present", report.attendance.present, report.range.label],
      ["Attendance", "Late", report.attendance.late, report.range.label],
      ["Attendance", "Guests", report.attendance.guests, report.range.label],
    );
  }
  if (report.visitors) {
    rows.push(
      ["Visitors", "First visits", report.visitors.firstVisits, report.range.label],
      ["Visitors", "Awaiting contact", report.visitors.awaitingContact, report.range.label],
      ["Visitors", "Now members", report.visitors.converted, report.range.label],
    );
  }
  if (report.giving) {
    rows.push(
      ["Giving", "Recorded total", (report.giving.total / 100).toFixed(2), report.range.label],
      ["Giving", "Verified total", (report.giving.verified / 100).toFixed(2), report.range.label],
      ["Giving", "Entries", report.giving.entries, report.range.label],
    );
  }
  return rows.map((row) => row.map(cell).join(",")).join("\r\n");
}

/** Human label for a figure, used on the page so the CSV and screen agree. */
export function givingLabel(pesewas: number): string {
  return formatGhs(pesewas);
}
