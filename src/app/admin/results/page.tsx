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

  const [bestScoreRows, attemptRows] = await Promise.all([
    q<{
      profile_id: string;
      quiz_id: string;
      full_name: string;
      email: string;
      quiz_title: string;
      best_score_percent: number;
      passed: boolean;
      attempt_count: number;
      best_achieved_at: string;
    }>(
      `SELECT qbs.profile_id, qbs.quiz_id, p.full_name, p.email, qz.title AS quiz_title,
              qbs.best_score_percent, qbs.passed, qbs.attempt_count, qbs.best_achieved_at
         FROM quiz_best_scores qbs
         JOIN profiles p ON p.id = qbs.profile_id
         JOIN quizzes qz ON qz.id = qbs.quiz_id
        WHERE EXISTS (
          SELECT 1 FROM attempts a
           WHERE a.profile_id = qbs.profile_id
             AND a.quiz_id = qbs.quiz_id
             AND a.period = $1
             AND a.status IN ('submitted', 'expired')
             AND a.score_percent IS NOT NULL
        )
        ORDER BY qbs.best_score_percent DESC, qbs.best_achieved_at ASC, qbs.profile_id ASC
        LIMIT 300`,
      [period],
    ),
    q<{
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
  ]);

  const bestScores = readRows(bestScoreRows) as {
    profile_id: string;
    quiz_id: string;
    full_name: string;
    email: string;
    quiz_title: string;
    best_score_percent: number;
    passed: boolean;
    attempt_count: number;
    best_achieved_at: string;
  }[];
  const attempts = readRows(attemptRows) as {
    id: string;
    full_name: string;
    email: string;
    quiz_title: string;
    attempt_no: number;
    score_percent: number | null;
    passed: boolean | null;
    status: string;
    submitted_at: string | null;
  }[];

  const submitted = attempts.filter((attempt) => attempt.status === "submitted" || attempt.status === "expired");
  // Official averages & pass rates count each participant ONCE per quiz using best score.
  const average = bestScores.length
    ? Math.round(bestScores.reduce((sum, row) => sum + Number(row.best_score_percent ?? 0), 0) / bestScores.length)
    : 0;
  const passRate = bestScores.length
    ? Math.round((bestScores.filter((row) => row.passed).length / bestScores.length) * 100)
    : 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl text-fg">Assessment results</h1>
          <p className="mt-1 text-[13px] text-muted">
            Official scores count each participant once per assessment using their highest score. Individual attempts are preserved below for audit history.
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
          { label: "Official best results", value: bestScores.length },
          { label: "Attempts recorded", value: submitted.length },
          { label: "Best-score average", value: `${average}%` },
          { label: "Best-score pass rate", value: `${passRate}%` },
        ].map((stat) => (
          <div key={stat.label} className="card p-4">
            <p className="text-[10.5px] uppercase tracking-[0.14em] text-muted">{stat.label}</p>
            <p className="mt-1 font-display text-2xl text-fg">{stat.value}</p>
          </div>
        ))}
      </div>

      <section className="card overflow-hidden">
        <div className="border-b border-rule px-5 py-4">
          <h2 className="text-[13px] font-semibold text-fg">Official best-score rankings</h2>
          <p className="mt-0.5 text-[11.5px] text-muted">
            One row per participant per assessment. Ties break by earliest achievement of the best score, then participant ID. Attempt count is shown separately.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table min-w-[820px]">
            <thead>
              <tr>
                <th>Member</th>
                <th>Assessment</th>
                <th>Best score</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Best achieved</th>
              </tr>
            </thead>
            <tbody>
              {bestScores.map((row) => (
                <tr key={`${row.profile_id}-${row.quiz_id}`}>
                  <td>
                    <p className="font-medium text-fg">{row.full_name}</p>
                    <p className="text-[11px] text-muted">{row.email}</p>
                  </td>
                  <td className="text-[12px] text-ink/85">{row.quiz_title}</td>
                  <td className="text-[12.5px] font-semibold text-fg">{row.best_score_percent}%</td>
                  <td>
                    {row.passed ? (
                      <Badge tone="success">passed</Badge>
                    ) : (
                      <Badge tone="warn">below pass</Badge>
                    )}
                  </td>
                  <td className="text-[12px] text-muted">{row.attempt_count}</td>
                  <td className="text-[11.5px] text-muted">
                    {formatInTimezone(row.best_achieved_at)}
                  </td>
                </tr>
              ))}
              {bestScores.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-[12.5px] text-muted">
                    No official results recorded for {periodLabel(period)}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-rule px-5 py-4">
          <h2 className="text-[13px] font-semibold text-fg">Individual attempt history (audit log)</h2>
          <p className="mt-0.5 text-[11.5px] text-muted">
            Historical attempts are never deleted. Lower retries never reduce the official best score above.
          </p>
        </div>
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
