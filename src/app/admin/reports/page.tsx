import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { readRows } from "@/lib/db/normalise";
import { periodKey, periodLabel, recentPeriods, formatInTimezone } from "@/lib/academy/periods";
import { Notice } from "@/components/ui";
import { PrintButton } from "@/components/portal/print-button";
import {
  buildLeadershipReport,
  givingLabel,
  leadershipReportAccess,
  resolveRange,
} from "@/lib/reports";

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
  const access = leadershipReportAccess(actor);

  const monthlyPromise = access.academy
    ? q<{ period: string; members: number; attempts: number; average: number }>(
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
      )
    : Promise.resolve([]);

  const growthPromise = access.membership
    ? q<{ month: string; joined: number }>(
        `SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month, COUNT(*)::int AS joined
           FROM profiles
          WHERE created_at > now() - interval '6 months'
          GROUP BY 1 ORDER BY 1 ASC`,
      )
    : Promise.resolve([]);

  const quizStatsPromise = access.academy
    ? q(
          `WITH per_quiz_best AS (
             SELECT a.profile_id, a.quiz_id, qz.title,
                    MAX(a.score_percent)::int AS best_percent,
                    BOOL_OR(COALESCE(a.passed, false)) AS best_passed,
                    COUNT(*)::int AS attempt_count
               FROM attempts a
               JOIN quizzes qz ON qz.id = a.quiz_id
              WHERE a.status IN ('submitted', 'expired')
                AND a.score_percent IS NOT NULL
                AND a.submitted_at::date BETWEEN $1::date AND $2::date
              GROUP BY a.profile_id, a.quiz_id, qz.title
           )
           SELECT title AS quiz_title,
                  COUNT(*)::int AS participants,
                  COALESCE(SUM(attempt_count), 0)::int AS attempts,
                  ROUND(AVG(best_percent))::int AS average,
                  ROUND(100.0 * COUNT(*) FILTER (WHERE best_passed) / NULLIF(COUNT(*), 0))::int AS pass_rate
             FROM per_quiz_best
            GROUP BY title
            ORDER BY participants DESC, attempts DESC, title ASC
            LIMIT 10`,
          [range.from, range.to],
        ).then((rows) => readRows<{
          quiz_title: string;
          participants: number;
          attempts: number;
          average: number | null;
          pass_rate: number | null;
        }>(rows))
    : Promise.resolve([]);

  const [monthly, growth, quizStats, report] = await Promise.all([
    monthlyPromise,
    growthPromise,
    quizStatsPromise,
    buildLeadershipReport(range, actor),
  ]);

  const exportHref = `/admin/reports/export?from=${range.from}&to=${range.to}`;
  const cards = [
    report.membership && {
      label: "New members",
      value: String(report.membership.joined),
      hint: `${report.membership.active} active members in total`,
    },
    report.academy && {
      label: "Participant-quiz results",
      value: String(report.academy.participants),
      hint: `${report.academy.attempts} attempts · ${report.academy.average === null ? "No marked average" : `${report.academy.average}% best-score average`}`,
    },
    report.programmes && {
      label: "Programme registrations",
      value: String(report.programmes.registrations),
      hint: `${report.programmes.published} published programmes in range`,
    },
    report.communication && {
      label: "Messages received",
      value: String(report.communication.received),
      hint: `${report.communication.handled} handled`,
    },
    report.prayer && {
      label: "Prayer requests received",
      value: String(report.prayer.received),
      hint: `${report.prayer.open} open in this range`,
    },
  ].filter(Boolean);
  const hasOperations = report.attendance || report.visitors || report.giving;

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
          <Link href={exportHref} className="btn btn-ghost btn-sm">Export CSV</Link>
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
        <button type="submit" className="btn btn-primary btn-sm">Apply range</button>
        <p className="text-[11px] text-muted">
          Range figures use these dates. Growth and six-period tables are labelled separately.
        </p>
      </form>

      {cards.length > 0 && (
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Leadership summary">
          {cards.map((item) => item && (
            <div key={item.label} className="card p-5">
              <p className="font-display text-3xl text-fg">{item.value}</p>
              <p className="mt-1 text-[13px] font-medium text-muted">{item.label}</p>
              <p className="mt-0.5 text-[11px] text-muted">{item.hint}</p>
            </div>
          ))}
        </section>
      )}

      {hasOperations && (
        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">Church operations — {range.label}</h2>
            <p className="mt-0.5 text-[11.5px] text-muted">
              Aggregated from authorised registers. No visitor or donor name appears here or in the CSV.
            </p>
          </div>
          <div className="grid gap-6 p-5 sm:grid-cols-2 lg:grid-cols-4">
            {report.attendance && (
              <>
                <div>
                  <p className="font-display text-2xl text-fg">{report.attendance.present + report.attendance.late}</p>
                  <p className="text-[13px] text-muted">Present or late</p>
                  <p className="text-[11px] text-muted">{report.attendance.sessions} registers</p>
                </div>
                <div>
                  <p className="font-display text-2xl text-fg">{report.attendance.guests}</p>
                  <p className="text-[13px] text-muted">Guest attendance records</p>
                </div>
              </>
            )}
            {report.visitors && (
              <div>
                <p className="font-display text-2xl text-fg">{report.visitors.firstVisits}</p>
                <p className="text-[13px] text-muted">First-time visitors</p>
                <p className="text-[11px] text-muted">
                  {report.visitors.awaitingContact} awaiting consented contact · {report.visitors.converted} linked to member profiles
                </p>
              </div>
            )}
            {report.giving && (
              <div>
                <p className="font-display text-2xl text-fg">{givingLabel(report.giving.total)}</p>
                <p className="text-[13px] text-muted">Giving recorded</p>
                <p className="text-[11px] text-muted">
                  {givingLabel(report.giving.verified)} verified · {report.giving.entries} entries
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      {access.academy && (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="card overflow-hidden">
            <div className="border-b border-rule px-5 py-4">
              <h2 className="text-[13px] font-semibold text-fg">Most taken assessments — {range.label}</h2>
              <p className="mt-0.5 text-[11px] text-muted">
                Each participant counts once per assessment using their best score in this range.
              </p>
            </div>
            <table className="data-table">
              <thead><tr><th>Assessment</th><th>Participants</th><th>Attempts</th><th>Best avg</th><th>Pass</th></tr></thead>
              <tbody>
                {quizStats.map((row) => (
                  <tr key={row.quiz_title}>
                    <td className="text-[12px] text-fg-soft">{row.quiz_title}</td>
                    <td className="text-[12px] text-muted">{row.participants}</td>
                    <td className="text-[12px] text-muted">{row.attempts}</td>
                    <td className="text-[12px] text-muted">{row.average === null ? "—" : `${row.average}%`}</td>
                    <td className="text-[12px] text-muted">{row.pass_rate === null ? "—" : `${row.pass_rate}%`}</td>
                  </tr>
                ))}
                {quizStats.length === 0 && (
                  <tr><td colSpan={5} className="py-6 text-center text-[12px] text-muted">No marked attempts in this range.</td></tr>
                )}
              </tbody>
            </table>
          </section>

          {access.membership && (
            <section className="card p-5">
              <h2 className="text-[13px] font-semibold text-fg">Membership growth — last six months</h2>
              <div className="mt-3 space-y-2">
                {growth.map((row) => (
                  <div key={row.month} className="flex items-center justify-between text-[12px]">
                    <span className="text-muted">{row.month}</span>
                    <span className="font-semibold text-fg">{row.joined} new</span>
                  </div>
                ))}
                {growth.length === 0 && <p className="text-[12px] text-muted">No registrations in this period.</p>}
              </div>
            </section>
          )}
        </div>
      )}

      {access.membership && !access.academy && growth.length > 0 && (
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Membership growth — last six months</h2>
          <div className="mt-3 space-y-2">
            {growth.map((row) => (
              <div key={row.month} className="flex items-center justify-between text-[12px]">
                <span className="text-muted">{row.month}</span>
                <span className="font-semibold text-fg">{row.joined} new</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {monthly.length > 0 && (
        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">Assessments by period — last six learning periods</h2>
          </div>
          <table className="data-table">
            <thead><tr><th>Period</th><th>Learners</th><th>Attempts</th><th>Average</th></tr></thead>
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

      <footer className="flex flex-wrap items-center justify-between gap-3 text-[11.5px] text-muted">
        <span>Reports contain aggregated figures only. Every export is written to the activity log.</span>
        <span>Generated {formatInTimezone(new Date())}</span>
      </footer>
      {cards.length === 0 && !hasOperations && (
        <Notice tone="info">Your role has no additional figure permissions for this report.</Notice>
      )}
    </div>
  );
}
