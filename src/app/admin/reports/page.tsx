import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { readRows } from "@/lib/db/normalise";
import { periodKey, periodLabel, recentPeriods, formatInTimezone } from "@/lib/academy/periods";
import { Notice } from "@/components/ui";
import { PrintButton } from "@/components/portal/print-button";
import { can } from "@/lib/rbac";
import { buildLeadershipReport, givingLabel, resolveRange } from "@/lib/reports";

export const metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

export default async function ReportsAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const actor = await requireAdmin("reports.view");
  const range = resolveRange(await searchParams);
  const period = periodKey(new Date());

  const canSeeAttendance = can(actor, "attendance.manage");
  const canSeeGiving = can(actor, "finance.view");

  const [monthly, growth, quizStats, prayerStats, report] = await Promise.all([
    q<{ period: string; members: number; attempts: number; average: number }>(
      `WITH per_quiz_best AS (
         SELECT period, profile_id, quiz_id, MAX(score_percent)::int AS best_percent,
                COUNT(*)::int AS attempt_count
           FROM attempts
          WHERE status IN ('submitted', 'expired')
            AND score_percent IS NOT NULL
            AND period = ANY($1::text[])
          GROUP BY period, profile_id, quiz_id
       )
       SELECT period,
              COUNT(DISTINCT profile_id)::int AS members,
              COALESCE(SUM(attempt_count), 0)::int AS attempts,
              COALESCE(ROUND(AVG(best_percent)), 0)::int AS average
         FROM per_quiz_best
        GROUP BY period ORDER BY period DESC`,
      [recentPeriods(6)],
    ),
    q<{ month: string; joined: number }>(
      `SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month, COUNT(*)::int AS joined
         FROM profiles
        WHERE created_at > now() - interval '6 months'
        GROUP BY 1 ORDER BY 1 ASC`,
    ),
    readRows<{
      quiz_title: string;
      participants: number;
      attempts: number;
      average: number | null;
      pass_rate: number | null;
    }>(
      await q(
        `SELECT qz.title AS quiz_title,
                COUNT(qbs.profile_id)::int AS participants,
                COALESCE(SUM(qbs.attempt_count), 0)::int AS attempts,
                ROUND(AVG(qbs.best_score_percent))::int AS average,
                ROUND(100.0 * COUNT(*) FILTER (WHERE qbs.passed) / NULLIF(COUNT(*), 0))::int AS pass_rate
           FROM quizzes qz
           JOIN quiz_best_scores qbs ON qbs.quiz_id = qz.id
          GROUP BY qz.title
          ORDER BY participants DESC, attempts DESC LIMIT 10`,
      ),
    ),
    q<{ open: number; total: number }>(
      `SELECT COUNT(*) FILTER (WHERE status = 'open')::int AS open, COUNT(*)::int AS total
         FROM prayer_requests`,
    ),
    buildLeadershipReport(range, { attendance: canSeeAttendance, giving: canSeeGiving }),
  ]);

  const prayer = prayerStats[0] ?? { open: 0, total: 0 };
  const exportHref = `/admin/reports/export?from=${range.from}&to=${range.to}`;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-fg">Reports</h1>
          <p className="mt-1 text-[13px] text-muted">
            Leadership figures for {range.label} · learning period {periodLabel(period)}
          </p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          <Link href={exportHref} className="btn btn-ghost btn-sm">
            Export CSV
          </Link>
          <PrintButton label="Print report" />
        </div>
      </header>

      <form method="get" className="card flex flex-wrap items-end gap-3 p-4">
        <label className="text-[11.5px] font-medium text-muted">
          From
          <input type="date" name="from" defaultValue={range.from} className="field-input mt-1 h-9 text-[12px]" />
        </label>
        <label className="text-[11.5px] font-medium text-muted">
          To
          <input type="date" name="to" defaultValue={range.to} className="field-input mt-1 h-9 text-[12px]" />
        </label>
        <button type="submit" className="btn btn-primary btn-sm">
          Apply range
        </button>
        <p className="text-[11px] text-muted">
          Every figure below is computed from the records inside this range, not from a snapshot.
        </p>
      </form>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "New members", value: String(report.membership.joined), hint: `${report.membership.active} active in total` },
          { label: "Best-score average", value: `${report.academy.average ?? 0}%`, hint: `${report.academy.participants} participant-quiz · ${report.academy.attempts} attempts` },
          { label: "Programme registrations", value: String(report.programmes.registrations), hint: `${report.programmes.published} programmes published` },
          { label: "Messages received", value: String(report.communication.received), hint: `${report.communication.handled} handled` },
        ].map((item) => (
          <div key={item.label} className="card p-5">
            <p className="font-display text-3xl text-fg">{item.value}</p>
            <p className="mt-1 text-[13px] font-medium text-muted">{item.label}</p>
            <p className="mt-0.5 text-[11px] text-muted">{item.hint}</p>
          </div>
        ))}
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-rule px-5 py-4">
          <h2 className="text-[13px] font-semibold text-fg">Church operations — {range.label}</h2>
          <p className="mt-0.5 text-[11.5px] text-muted">
            Aggregated from the registers. No visitor or donor name appears in this report or its CSV.
          </p>
        </div>
        <div className="grid gap-6 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {report.attendance ? (
            <>
              <div>
                <p className="font-display text-2xl text-fg">{report.attendance.present + report.attendance.late}</p>
                <p className="text-[13px] text-muted">Present or late</p>
                <p className="text-[11px] text-muted">{report.attendance.sessions} registers</p>
              </div>
              <div>
                <p className="font-display text-2xl text-fg">{report.attendance.guests}</p>
                <p className="text-[13px] text-muted">Guests recorded</p>
              </div>
            </>
          ) : (
            <p className="text-[12px] text-muted sm:col-span-2">
              Attendance figures need the attendance permission.
            </p>
          )}
          {report.visitors ? (
            <div>
              <p className="font-display text-2xl text-fg">{report.visitors.firstVisits}</p>
              <p className="text-[13px] text-muted">First-time visitors</p>
              <p className="text-[11px] text-muted">
                {report.visitors.awaitingContact} awaiting contact · {report.visitors.converted} now members
              </p>
            </div>
          ) : null}
          {report.giving ? (
            <div>
              <p className="font-display text-2xl text-fg">{givingLabel(report.giving.total)}</p>
              <p className="text-[13px] text-muted">Giving recorded</p>
              <p className="text-[11px] text-muted">{givingLabel(report.giving.verified)} verified · {report.giving.entries} entries</p>
            </div>
          ) : (
            <p className="text-[12px] text-muted">Giving figures need the finance permission.</p>
          )}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">Most taken assessments</h2>
            <p className="mt-0.5 text-[11px] text-muted">
              Average and pass rate count each participant once per assessment using their best score. Attempts are tracked separately.
            </p>
          </div>
          <table className="data-table">
            <thead>
              <tr>
                <th>Assessment</th>
                <th>Participants</th>
                <th>Attempts</th>
                <th>Best avg</th>
                <th>Pass</th>
              </tr>
            </thead>
            <tbody>
              {quizStats.map((row) => (
                <tr key={row.quiz_title}>
                  <td className="text-[12px] text-fg-soft">{row.quiz_title}</td>
                  <td className="text-[12px] text-muted">{row.participants}</td>
                  <td className="text-[12px] text-muted">{row.attempts}</td>
                  <td className="text-[12px] text-muted">{row.average ?? 0}%</td>
                  <td className="text-[12px] text-muted">{row.pass_rate ?? 0}%</td>
                </tr>
              ))}
              {quizStats.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-[12px] text-muted">
                    No marked attempts yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Membership growth</h2>
          <div className="mt-3 space-y-2">
            {growth.map((row) => (
              <div key={row.month} className="flex items-center justify-between text-[12px]">
                <span className="text-muted">{row.month}</span>
                <span className="font-semibold text-fg">{row.joined} new</span>
              </div>
            ))}
            {growth.length === 0 && <p className="text-[12px] text-muted">No registrations yet.</p>}
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-rule pt-3 text-[11.5px]">
            <div>
              <dt className="text-muted">Prayer requests received</dt>
              <dd className="font-semibold text-fg">{prayer.total}</dd>
            </div>
            <div>
              <dt className="text-muted">Report generated</dt>
              <dd className="font-semibold text-fg">{formatInTimezone(new Date())}</dd>
            </div>
          </dl>
        </section>
      </div>

      {monthly.length > 0 && (
        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">Assessments by period</h2>
          </div>
          <table className="data-table">
            <thead>
              <tr>
                <th>Period</th>
                <th>Learners</th>
                <th>Attempts</th>
                <th>Average</th>
              </tr>
            </thead>
            <tbody>
              {monthly.map((row) => (
                <tr key={row.period}>
                  <td className="text-[12px] text-fg-soft">{row.period}</td>
                  <td className="text-[12px] text-muted">{row.members}</td>
                  <td className="text-[12px] text-muted">{row.attempts}</td>
                  <td className="text-[12px] text-muted">{row.average}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <Notice tone="info">
        Reports contain aggregated figures only. Individual results live under Results, the attendance
        register under Attendance, and every export is written to the activity log.
      </Notice>
    </div>
  );
}
