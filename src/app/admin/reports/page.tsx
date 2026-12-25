import { requireAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { readRows } from "@/lib/db/normalise";
import { periodKey, periodLabel, recentPeriods, formatInTimezone } from "@/lib/academy/periods";
import { Notice, Stat } from "@/components/ui";
import { PrintButton } from "@/components/portal/print-button";
import { can } from "@/lib/rbac";
import { monthlyAttendance } from "@/lib/ops/attendance";
import { formatGhs, listGiving, summariseGiving } from "@/lib/ops/finance";

export const metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

export default async function ReportsAdminPage() {
  const actor = await requireAdmin("reports.view");
  const period = periodKey(new Date());

  const canSeeAttendance = can(actor, "attendance.manage");
  const canSeeGiving = can(actor, "finance.view");
  const today = new Date().toISOString().slice(0, 10);
  const monthStartDate = `${today.slice(0, 7)}-01`;

  const [monthly, growth, quizStats, prayerStats, attendance, giving, visitors] = await Promise.all([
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
    /* Each of these is loaded only for a role allowed to see it; the query is
       skipped entirely rather than filtered in the template. */
    canSeeAttendance ? monthlyAttendance(6) : Promise.resolve([]),
    canSeeGiving ? listGiving(monthStartDate, today) : Promise.resolve([]),
    visitorCounts(),
  ]);

  const prayer = prayerStats[0] ?? { open: 0, total: 0 };
  const givingTotals = summariseGiving(giving);
  const maxMonthly = Math.max(1, ...monthly.map((row) => row.attempts));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-fg">Reports</h1>
          <p className="mt-1 text-[13px] text-muted">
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
            <p className="text-[10.5px] uppercase tracking-[0.14em] text-muted">{stat.label}</p>
            <p className="mt-1 font-display text-2xl text-fg">{stat.value}</p>
          </div>
        ))}
      </div>

      <section className="card p-5">
        <h2 className="text-[13px] font-semibold text-fg">Assessment activity · last 6 months</h2>
        <div className="mt-4 space-y-2.5">
          {monthly.length === 0 && <p className="text-[12px] text-muted">No data yet.</p>}
          {monthly.map((row) => (
            <div key={row.period} className="flex items-center gap-3">
              <span className="w-24 shrink-0 text-[11px] text-muted">{periodLabel(row.period)}</span>
              <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-subtle">
                <div
                  className="h-full rounded-full bg-gold-deep"
                  style={{ width: `${Math.max(4, (row.attempts / maxMonthly) * 100)}%` }}
                />
              </div>
              <span className="w-28 shrink-0 text-right text-[11px] text-muted">
                {row.attempts} · {row.members} members
              </span>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">Most taken assessments</h2>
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
                  <td className="text-[12px] text-muted">{row.attempts}</td>
                  <td className="text-[12px] text-muted">{row.average ?? 0}%</td>
                  <td className="text-[12px] text-muted">{row.pass_rate ?? 0}%</td>
                </tr>
              ))}
              {quizStats.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-[12px] text-muted">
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

      <section className="card overflow-hidden">
        <div className="border-b border-rule px-5 py-4">
          <h2 className="text-[13px] font-semibold text-fg">Church operations</h2>
          <p className="mt-0.5 text-[11.5px] text-muted">
            Aggregated figures computed from the registers — no names leave this page.
          </p>
        </div>
        <div className="grid gap-6 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {canSeeAttendance ? (
            <>
              <Stat
                value={attendance[0]?.present ?? 0}
                label="Present or late this month"
                hint={attendance[0] ? `${attendance[0].sessions} registers` : "No registers yet"}
              />
              <Stat value={attendance[0]?.guests ?? 0} label="Guests this month" />
            </>
          ) : (
            <p className="text-[12px] text-muted sm:col-span-2">
              Attendance figures need the attendance permission.
            </p>
          )}
          <Stat
            value={visitors.awaitingContact}
            label="Visitors awaiting contact"
            hint={`${visitors.total} recorded in total`}
          />
          {canSeeGiving ? (
            <Stat
              value={formatGhs(givingTotals.total)}
              label="Giving recorded this month"
              hint={`${formatGhs(givingTotals.verified)} verified`}
            />
          ) : (
            <p className="text-[12px] text-muted">Giving figures need the finance permission.</p>
          )}
        </div>
        {canSeeAttendance && attendance.length > 0 && (
          <table className="data-table">
            <thead>
              <tr>
                <th>Month</th>
                <th>Registers</th>
                <th>Present or late</th>
                <th>Guests</th>
              </tr>
            </thead>
            <tbody>
              {attendance.map((row) => (
                <tr key={row.month}>
                  <td className="text-[12px] text-ink/85">{row.month}</td>
                  <td className="text-[12px] text-muted">{row.sessions}</td>
                  <td className="text-[12px] text-muted">{row.present}</td>
                  <td className="text-[12px] text-muted">{row.guests}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <Notice tone="info">
        Reports contain aggregated figures only. Individual results live under Results, and every access
        is logged.
      </Notice>
    </div>
  );
}

/**
 * Visitor follow-up counts. A grouped count, deliberately: the report never
 * selects a visitor's name, phone or email.
 */
async function visitorCounts(): Promise<{ total: number; awaitingContact: number }> {
  const rows = await q<{ total: number; awaiting: number }>(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE follow_up_status = 'new')::int AS awaiting
       FROM visitor_records`,
  );
  return { total: rows[0]?.total ?? 0, awaitingContact: rows[0]?.awaiting ?? 0 };
}
