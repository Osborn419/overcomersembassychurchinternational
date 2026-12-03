import Link from "next/link";
import { requireActor } from "@/lib/auth/guards";
import { getMyAttempts } from "@/components/portal/data";
import { EmptyState, ButtonLink, Badge } from "@/components/ui";
import { formatInTimezone } from "@/lib/academy/periods";

export const metadata = { title: "Quiz Results" };
export const dynamic = "force-dynamic";

export default async function ResultsPage() {
  const actor = await requireActor("/portal/results");
  const attempts = await getMyAttempts(actor.id, 50);
  const submitted = attempts.filter((attempt) => attempt.status === "submitted");
  const average = submitted.length
    ? Math.round(submitted.reduce((sum, attempt) => sum + (attempt.scorePercent ?? 0), 0) / submitted.length)
    : 0;
  const passed = submitted.filter((attempt) => attempt.passed).length;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-ink">Quiz results</h1>
        <p className="mt-1 text-[13px] text-stone">
          Every attempt is marked on the server. Your best attempt per quiz counts toward the monthly ranking.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-stone/70">Attempts marked</p>
          <p className="mt-1 font-display text-2xl text-ink">{submitted.length}</p>
        </div>
        <div className="card p-5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-stone/70">Average score</p>
          <p className="mt-1 font-display text-2xl text-ink">{average}%</p>
        </div>
        <div className="card p-5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-stone/70">Passed</p>
          <p className="mt-1 font-display text-2xl text-ink">{passed}</p>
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
                      <p className="font-medium text-ink">{attempt.quizTitle}</p>
                      {attempt.teachingTitle && (
                        <p className="text-[11px] text-stone">{attempt.teachingTitle}</p>
                      )}
                    </td>
                    <td className="text-stone">#{attempt.attemptNo}</td>
                    <td>
                      {attempt.scorePercent != null ? (
                        <span className="font-semibold text-ink">{attempt.scorePercent}%</span>
                      ) : (
                        <span className="text-stone">—</span>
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
                    <td className="text-stone">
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
