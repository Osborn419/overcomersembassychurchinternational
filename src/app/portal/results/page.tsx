import Link from "next/link";
import { requireActor } from "@/lib/auth/guards";
import { getMyAttempts } from "@/components/portal/data";
import { getParticipantBestScores } from "@/lib/academy/best-scores";
import { EmptyState, ButtonLink, Badge } from "@/components/ui";
import { formatInTimezone } from "@/lib/academy/periods";

export const metadata = { title: "Quiz Results" };
export const dynamic = "force-dynamic";

export default async function ResultsPage() {
  const actor = await requireActor("/portal/results");
  const [attempts, bestScores] = await Promise.all([
    getMyAttempts(actor.id, 50),
    getParticipantBestScores(actor.id),
  ]);
  const submitted = attempts.filter((attempt) => attempt.status === "submitted" || attempt.status === "expired");
  const officialBestIds = new Set(bestScores.map((row) => row.best_attempt_id));
  const bestAverage = bestScores.length
    ? Math.round(
        bestScores.reduce((sum, row) => sum + Number(row.best_score_percent ?? 0), 0) /
          bestScores.length,
      )
    : 0;
  const passedQuizzes = bestScores.filter((row) => row.passed).length;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Quiz results</h1>
        <p className="mt-1 text-[13px] text-muted">
          Every attempt is marked on the server and preserved for history. Only your highest score
          per quiz counts as your official recorded score.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-muted">Official best average</p>
          <p className="mt-1 font-display text-2xl text-fg">{bestAverage}%</p>
          <p className="mt-1 text-[11px] text-muted">{bestScores.length} quiz{bestScores.length === 1 ? "" : "zes"} recorded</p>
        </div>
        <div className="card p-5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-muted">Quizzes passed (best)</p>
          <p className="mt-1 font-display text-2xl text-fg">{passedQuizzes}</p>
        </div>
        <div className="card p-5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-muted">Attempts recorded</p>
          <p className="mt-1 font-display text-2xl text-fg">{submitted.length}</p>
        </div>
      </div>

      {attempts.length === 0 ? (
        <EmptyState
          title="No attempts yet"
          body="Open a teaching in the Academy and take its assessment — your results will appear here."
          action={<ButtonLink href="/portal/academy" size="sm">Go to my learning</ButtonLink>}
        />
      ) : (
        <section className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data-table min-w-[640px]">
              <thead>
                <tr>
                  <th>Assessment</th>
                  <th>Attempt</th>
                  <th>Score</th>
                  <th>Result</th>
                  <th>Date</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {attempts.map((attempt) => (
                  <tr key={attempt.id}>
                    <td>
                      <p className="font-medium text-fg">{attempt.quizTitle}</p>
                      {attempt.teachingTitle && (
                        <p className="text-[11px] text-muted">{attempt.teachingTitle}</p>
                      )}
                    </td>
                    <td className="text-muted">#{attempt.attemptNo}</td>
                    <td>
                      {attempt.scorePercent != null ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-fg">{attempt.scorePercent}%</span>
                          {officialBestIds.has(attempt.id) && (
                            <Badge tone="gold">Official best</Badge>
                          )}
                        </div>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td>
                      {attempt.status === "in_progress" ? (
                        <Badge tone="gold">In progress</Badge>
                      ) : attempt.passed ? (
                        <Badge tone="success">Passed</Badge>
                      ) : (
                        <Badge tone="warn">Below pass mark</Badge>
                      )}
                    </td>
                    <td className="text-muted">
                      {attempt.submittedAt ? formatInTimezone(attempt.submittedAt) : "—"}
                    </td>
                    <td className="text-right">
                      <Link
                        href={
                          attempt.status === "in_progress"
                            ? `/academy/attempt/${attempt.id}`
                            : `/academy/result/${attempt.id}`
                        }
                        className="text-[12px] font-semibold text-gold-deep hover:underline"
                      >
                        {attempt.status === "in_progress" ? "Resume" : "Review"}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
