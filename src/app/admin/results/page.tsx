import { requireAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { readRows } from "@/lib/db/normalise";
import { Badge } from "@/components/ui";
import { formatInTimezone, periodKey, periodLabel, recentPeriods } from "@/lib/academy/periods";

export const metadata = { title: "Results" };
export const dynamic = "force-dynamic";

export default async function ResultsAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  await requireAdmin("results.view");
  const params = await searchParams;
  const period = /^\d{4}-\d{2}$/.test(params.period ?? "") ? (params.period as string) : periodKey(new Date());

  const attempts = readRows<{
    id: string;
    full_name: string;
    email: string;
    quiz_title: string;
    attempt_no: number;
    score_percent: number | null;
    passed: boolean | null;
    status: string;
    submitted_at: string | null;
  }>(
    await q(
      `SELECT a.id, p.full_name, p.email, qz.title AS quiz_title, a.attempt_no,
              a.score_percent, a.passed, a.status, a.submitted_at
         FROM attempts a
         JOIN profiles p ON p.id = a.profile_id
         JOIN quizzes qz ON qz.id = a.quiz_id
        WHERE a.period = $1
        ORDER BY a.submitted_at DESC NULLS LAST
        LIMIT 300`,
      [period],
    ),
  );

  const submitted = attempts.filter((attempt) => attempt.status === "submitted");
  const average = submitted.length
    ? Math.round(submitted.reduce((sum, attempt) => sum + (attempt.score_percent ?? 0), 0) / submitted.length)
    : 0;
  const passRate = submitted.length
    ? Math.round((submitted.filter((attempt) => attempt.passed).length / submitted.length) * 100)
    : 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl text-fg">Assessment results</h1>
          <p className="mt-1 text-[13px] text-muted">
            Sensitive member data — every view is written to the activity log.
          </p>
        </div>
        <form method="get" className="flex items-end gap-2">
          <select name="period" aria-label="Assessment period" defaultValue={period} className="field-input !min-h-9 !py-1.5 !text-[12.5px]">
            {recentPeriods(12).map((value) => (
              <option key={value} value={value}>
                {periodLabel(value)}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-outline btn-sm">
            View
          </button>
        </form>
      </header>

      <div className="grid gap-3 sm:grid-cols-4">
        {[
          { label: "Attempts", value: attempts.length },
          { label: "Marked", value: submitted.length },
          { label: "Average score", value: `${average}%` },
          { label: "Pass rate", value: `${passRate}%` },
        ].map((stat) => (
          <div key={stat.label} className="card p-4">
            <p className="text-[10.5px] uppercase tracking-[0.14em] text-muted">{stat.label}</p>
            <p className="mt-1 font-display text-2xl text-fg">{stat.value}</p>
          </div>
        ))}
      </div>

      <section className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table min-w-[820px]">
            <thead>
              <tr>
                <th>Member</th>
                <th>Assessment</th>
                <th>Attempt</th>
                <th>Score</th>
                <th>Result</th>
                <th>Marked</th>
              </tr>
            </thead>
            <tbody>
              {attempts.map((attempt) => (
                <tr key={attempt.id}>
                  <td>
                    <p className="font-medium text-fg">{attempt.full_name}</p>
                    <p className="text-[11px] text-muted">{attempt.email}</p>
                  </td>
                  <td className="text-[12px] text-fg-soft">{attempt.quiz_title}</td>
                  <td className="text-[12px] text-muted">#{attempt.attempt_no}</td>
                  <td className="text-[12.5px] font-semibold text-fg">
                    {attempt.score_percent != null ? `${attempt.score_percent}%` : "—"}
                  </td>
                  <td>
                    {attempt.status === "in_progress" ? (
                      <Badge tone="gold">in progress</Badge>
                    ) : attempt.status === "expired" ? (
                      <Badge tone="warn">expired</Badge>
                    ) : attempt.passed ? (
                      <Badge tone="success">passed</Badge>
                    ) : (
                      <Badge tone="warn">below pass</Badge>
                    )}
                  </td>
                  <td className="text-[11.5px] text-muted">
                    {attempt.submitted_at ? formatInTimezone(attempt.submitted_at) : "—"}
                  </td>
                </tr>
              ))}
              {attempts.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[12.5px] text-muted">
                    No attempts recorded for {periodLabel(period)}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
