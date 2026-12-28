/**
 * Leadership reports and their CSV.
 *
 * The page and export call the same builder with the same actor. Every block is
 * independently authorised and queried only when allowed; sensitive detail is
 * never fetched merely to calculate an aggregate.
 */
import { q } from "@/lib/db";
import { attendanceForRange } from "@/lib/ops/attendance";
import { formatGhs } from "@/lib/ops/finance";
import { can, type Actor } from "@/lib/rbac";
import { visibilityFilter } from "@/lib/prayer";

export type ReportRange = { from: string; to: string; label: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Default to the current month in the church's timezone (Africa/Accra = UTC). */
export function resolveRange(params: { from?: string; to?: string }, today = new Date()): ReportRange {
  const defaultTo = today.toISOString().slice(0, 10);
  const to = params.to && isRealDate(params.to) ? params.to : defaultTo;
  const requestedFrom = params.from && isRealDate(params.from) ? params.from : `${to.slice(0, 7)}-01`;
  // A backwards range becomes the requested single day, never a range that
  // still starts after it ends. Invalid dates never reach Postgres.
  const from = requestedFrom > to ? to : requestedFrom;
  return { from, to, label: `${from} → ${to}` };
}

export type LeadershipReportAccess = {
  membership: boolean;
  academy: boolean;
  programmes: boolean;
  communication: boolean;
  prayer: boolean;
  attendance: boolean;
  visitors: boolean;
  giving: boolean;
};

/** reports.view opens the page; these grants decide which figures it may read. */
export function leadershipReportAccess(actor: Actor | null): LeadershipReportAccess {
  return {
    membership: can(actor, "members.view"),
    academy: can(actor, "results.view"),
    programmes: can(actor, "events.manage"),
    communication: can(actor, "messages.manage"),
    prayer: can(actor, "prayer.respond"),
    attendance: can(actor, "attendance.manage"),
    visitors: can(actor, "visitors.manage"),
    giving: can(actor, "finance.view"),
  };
}

export type LeadershipReport = {
  range: ReportRange;
  membership: { joined: number; active: number } | null;
  academy: { participants: number; attempts: number; average: number | null; passed: number } | null;
  programmes: { published: number; registrations: number } | null;
  communication: { received: number; handled: number } | null;
  prayer: { received: number; open: number } | null;
  attendance: { sessions: number; present: number; late: number; guests: number } | null;
  visitors: { firstVisits: number; awaitingContact: number; converted: number } | null;
  giving: { total: number; verified: number; entries: number } | null;
};

export async function buildLeadershipReport(
  range: ReportRange,
  actor: Actor | null,
): Promise<LeadershipReport> {
  const access = leadershipReportAccess(actor);
  const prayerVisibility = actor ? visibilityFilter(actor) : { clause: "false", params: [] };

  const membershipPromise: Promise<LeadershipReport["membership"]> = access.membership
    ? Promise.all([
        q<{ n: number }>(
          `SELECT COUNT(*)::int AS n FROM profiles WHERE created_at::date BETWEEN $1::date AND $2::date`,
          [range.from, range.to],
        ),
        q<{ n: number }>(`SELECT COUNT(*)::int AS n FROM profiles WHERE status = 'active'`),
      ]).then(([joined, active]) => ({
        joined: joined[0]?.n ?? 0,
        active: active[0]?.n ?? 0,
      }))
    : Promise.resolve(null);

  const academyPromise: Promise<LeadershipReport["academy"]> = access.academy
    ? q<{ participants: number; attempts: number; average: number | null; passed: number }>(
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
      ).then((rows) => ({
        participants: rows[0]?.participants ?? 0,
        attempts: rows[0]?.attempts ?? 0,
        average: rows[0]?.average ?? null,
        passed: rows[0]?.passed ?? 0,
      }))
    : Promise.resolve(null);

  const programmesPromise: Promise<LeadershipReport["programmes"]> = access.programmes
    ? Promise.all([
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
      ]).then(([programmes, registrations]) => ({
        published: programmes[0]?.n ?? 0,
        registrations: registrations[0]?.n ?? 0,
      }))
    : Promise.resolve(null);

  const communicationPromise: Promise<LeadershipReport["communication"]> = access.communication
    ? q<{ received: number; handled: number }>(
        `SELECT COUNT(*)::int AS received,
                COUNT(*) FILTER (WHERE status IN ('resolved','closed'))::int AS handled
           FROM contact_messages
          WHERE created_at::date BETWEEN $1::date AND $2::date`,
        [range.from, range.to],
      ).then((rows) => ({
        received: rows[0]?.received ?? 0,
        handled: rows[0]?.handled ?? 0,
      }))
    : Promise.resolve(null);

  const prayerParamOffset = prayerVisibility.params.length;
  const prayerFromParam = `$${prayerParamOffset + 1}`;
  const prayerToParam = `$${prayerParamOffset + 2}`;
  const prayerPromise: Promise<LeadershipReport["prayer"]> = access.prayer
    ? q<{ received: number; open: number }>(
        `SELECT COUNT(*)::int AS received,
                COUNT(*) FILTER (WHERE status = 'open')::int AS open
           FROM prayer_requests r
          WHERE ${prayerVisibility.clause}
            AND r.created_at::date BETWEEN ${prayerFromParam}::date AND ${prayerToParam}::date`,
        [...prayerVisibility.params, range.from, range.to],
      ).then((rows) => ({
        received: rows[0]?.received ?? 0,
        open: rows[0]?.open ?? 0,
      }))
    : Promise.resolve(null);

  const attendancePromise: Promise<LeadershipReport["attendance"]> = access.attendance
    ? attendanceForRange(range.from, range.to).then((attendance) => ({
        sessions: attendance.sessions,
        present: attendance.present,
        late: attendance.late,
        guests: attendance.guests,
      }))
    : Promise.resolve(null);

  const visitorsPromise: Promise<LeadershipReport["visitors"]> = access.visitors
    ? q<{ firstVisits: number; awaiting: number; converted: number }>(
        `SELECT COUNT(*)::int AS "firstVisits",
                COUNT(*) FILTER (
                  WHERE consent_follow_up = true AND follow_up_status = 'new'
                )::int AS awaiting,
                COUNT(*) FILTER (WHERE converted_profile_id IS NOT NULL)::int AS converted
           FROM visitor_records
          WHERE first_visit_on BETWEEN $1::date AND $2::date`,
        [range.from, range.to],
      ).then((rows) => ({
        firstVisits: rows[0]?.firstVisits ?? 0,
        awaitingContact: rows[0]?.awaiting ?? 0,
        converted: rows[0]?.converted ?? 0,
      }))
    : Promise.resolve(null);

  const givingPromise: Promise<LeadershipReport["giving"]> = access.giving
    ? q<{ total: number; verified: number; entries: number }>(
        `SELECT COALESCE(SUM(amount_pesewas), 0)::int AS total,
                COALESCE(SUM(amount_pesewas) FILTER (WHERE status = 'verified'), 0)::int AS verified,
                COUNT(*)::int AS entries
           FROM giving_records
          WHERE paid_on BETWEEN $1::date AND $2::date`,
        [range.from, range.to],
      ).then((rows) => ({
        total: rows[0]?.total ?? 0,
        verified: rows[0]?.verified ?? 0,
        entries: rows[0]?.entries ?? 0,
      }))
    : Promise.resolve(null);

  const [membership, academy, programmes, communication, prayer, attendance, visitors, giving] =
    await Promise.all([
      membershipPromise,
      academyPromise,
      programmesPromise,
      communicationPromise,
      prayerPromise,
      attendancePromise,
      visitorsPromise,
      givingPromise,
    ]);

  return { range, membership, academy, programmes, communication, prayer, attendance, visitors, giving };
}

function cell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Only authorised, non-null blocks are written to the CSV. */
export function reportCsv(report: LeadershipReport): string {
  const rows: (string | number | null)[][] = [["Section", "Figure", "Value", "Period"]];
  const add = (section: string, figures: [string, string | number | null][]) => {
    for (const [label, value] of figures) rows.push([section, label, value, report.range.label]);
  };
  if (report.membership) {
    add("Membership", [
      ["New members", report.membership.joined],
      ["Active members", report.membership.active],
    ]);
  }
  if (report.academy) {
    add("Academy", [
      ["Participant-quiz results", report.academy.participants],
      ["Marked attempts", report.academy.attempts],
      ["Best-score average (%)", report.academy.average],
      ["Passed (best score)", report.academy.passed],
    ]);
  }
  if (report.programmes) {
    add("Programmes", [
      ["Published programmes", report.programmes.published],
      ["Registrations", report.programmes.registrations],
    ]);
  }
  if (report.communication) {
    add("Communication", [
      ["Messages received", report.communication.received],
      ["Messages handled", report.communication.handled],
    ]);
  }
  if (report.prayer) {
    add("Prayer", [
      ["Requests received", report.prayer.received],
      ["Open requests", report.prayer.open],
    ]);
  }
  if (report.attendance) {
    add("Attendance", [
      ["Registers", report.attendance.sessions],
      ["Present", report.attendance.present],
      ["Late", report.attendance.late],
      ["Guests", report.attendance.guests],
    ]);
  }
  if (report.visitors) {
    add("Visitors", [
      ["First visits", report.visitors.firstVisits],
      ["Awaiting consented contact", report.visitors.awaitingContact],
      ["Linked to existing member profiles", report.visitors.converted],
    ]);
  }
  if (report.giving) {
    add("Giving", [
      ["Recorded total (GHS)", (report.giving.total / 100).toFixed(2)],
      ["Verified total (GHS)", (report.giving.verified / 100).toFixed(2)],
      ["Entries", report.giving.entries],
    ]);
  }
  return rows.map((row) => row.map(cell).join(",")).join("\r\n");
}

/** Human label for a figure, used on the page so the CSV and screen agree. */
export function givingLabel(pesewas: number): string {
  return formatGhs(pesewas);
}
