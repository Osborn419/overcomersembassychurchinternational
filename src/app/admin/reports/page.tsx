import { requireAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { readRows } from "@/lib/db/normalise";
import { periodKey, periodLabel, recentPeriods, formatInTimezone } from "@/lib/academy/periods";
import { Notice } from "@/components/ui";
import { PrintButton } from "@/components/portal/print-button";

export const metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

export default async function ReportsAdminPage() {
  await requireAdmin("reports.view");
  const period = periodKey(new Date());

  const [monthly, growth, quizStats, prayerStats] = await Promise.all([
    q<{ period: string; members: number; attempts: number; average: number }>(
      `SELECT period, COUNT(DISTINCT profile_id)::int AS members,
              COUNT(*)::int AS attempts,
              COALESCE(ROUND(AVG(score_percent)), 0)::int AS average
         FROM attempts
        WHERE status = 'submitted' AND period = ANY($1::text[])
        GROUP BY period ORDER BY period DESC`,
      [recentPeriods(6)],
    ),
    q<{ month: string; joined: number }>(
      `SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month, COUNT(*)::int AS joined
         FROM profiles
        WHERE created_at > now() - interval '6 months'
        GROUP BY 1 ORDER BY 1 ASC`,
    ),
    readRows<{ quiz_title: string; attempts: number; average: number | null; pass_rate: number | null }>(
      await q(
        `SELECT qz.title AS quiz_title, COUNT(a.id)::int AS attempts,
                ROUND(AVG(a.score_percent))::int AS average,
                ROUND(100.0 * COUNT(*) FILTER (WHERE a.passed) / NULLIF(COUNT(*), 0))::int AS pass_rate
           FROM quizzes qz
           JOIN attempts a ON a.quiz_id = qz.id AND a.status = 'submitted'
          GROUP BY qz.title
          ORDER BY attempts DESC LIMIT 10`,
      ),
    ),
    q<{ open: number; total: number }>(
      `SELECT COUNT(*) FILTER (WHERE status = 'open')::int AS open, COUNT(*)::int AS total
         FROM prayer_requests`,
    ),
  ]);

  const prayer = prayerStats[0] ?? { open: 0, total: 0 };
  const maxMonthly = Math.max(1, ...monthly.map((row) => row.attempts));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-ink">Reports</h1>
          <p className="mt-1 text-[13px] text-stone">
            Learning, membership and pastoral care at a glance · {periodLabel(period)}
          </p>
        </div>
        <div className="no-print">
          <PrintButton label="Print report" />
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Active learners (30d)", value: String(monthly[0]?.members ?? 0) },
          { label: "Attempts this month", value: String(monthly[0]?.attempts ?? 0) },
          { label: "Average score", value: `${monthly[0]?.average ?? 0}%` },
          { label: "Open prayer requests", value: String(prayer.open) },
        ].map((stat) => (
          <div key={stat.label} className="card p-4">
            <p className="text-[10.5px] uppercase tracking-[0.14em] text-stone/70">{stat.label}</p>
            <p className="mt-1 font-display text-2xl text-ink">{stat.value}</p>
          </div>
        ))}
      </div>

      <section className="card p-5">
        <h2 className="text-[13px] font-semibold text-ink">Assessment activity · last 6 months</h2>
        <div className="mt-4 space-y-2.5">
          {monthly.length === 0 && <p className="text-[12px] text-stone">No data yet.</p>}
          {monthly.map((row) => (
            <div key={row.period} className="flex items-center gap-3">
              <span className="w-24 shrink-0 text-[11px] text-stone">{periodLabel(row.period)}</span>
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-mist">
                <div
                  className="h-full rounded-full bg-gold-deep"
                  style={{ width: `${Math.max(4, (row.attempts / maxMonthly) * 100)}%` }}
                />
              </div>
              <span className="w-28 shrink-0 text-right text-[11px] text-stone">
                {row.attempts} · {row.members} members
              </span>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="text-[13px] font-semibold text-ink">Most taken assessments</h2>
          </div>
          <table className="data-table">
            <thead>
              <tr>
                <th>Assessment</th>
                <th>Attempts</th>
                <th>Average</th>
                <th>Pass</th>
              </tr>
            </thead>
            <tbody>
              {quizStats.map((row) => (
                <tr key={row.quiz_title}>
                  <td className="text-[12px] text-ink/85">{row.quiz_title}</td>
                  <td className="text-[12px] text-stone">{row.attempts}</td>
                  <td className="text-[12px] text-stone">{row.average ?? 0}%</td>
                  <td className="text-[12px] text-stone">{row.pass_rate ?? 0}%</td>
                </tr>
              ))}
              {quizStats.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-[12px] text-stone">
                    No marked attempts yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-ink">Membership growth</h2>
          <div className="mt-3 space-y-2">
            {growth.map((row) => (
              <div key={row.month} className="flex items-center justify-between text-[12px]">
                <span className="text-stone">{row.month}</span>
                <span className="font-semibold text-ink">{row.joined} new</span>
              </div>
            ))}
            {growth.length === 0 && <p className="text-[12px] text-stone">No registrations yet.</p>}
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3 text-[11.5px]">
            <div>
              <dt className="text-stone">Prayer requests received</dt>
              <dd className="font-semibold text-ink">{prayer.total}</dd>
            </div>
            <div>
              <dt className="text-stone">Report generated</dt>
              <dd className="font-semibold text-ink">{formatInTimezone(new Date())}</dd>
            </div>
          </dl>
        </section>
      </div>

      <Notice tone="info">
        Reports contain aggregated figures only. Individual results live under Results, and every access
        is logged.
      </Notice>
    </div>
  );
}
