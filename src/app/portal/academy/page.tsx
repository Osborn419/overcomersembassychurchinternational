import Link from "next/link";
import { requireActor } from "@/lib/auth/guards";
import { getTeachings } from "@/lib/content";
import { q } from "@/lib/db";
import { Badge, ProgressBar } from "@/components/ui";
import { getMyLearning } from "@/components/portal/data";

export const metadata = { title: "My Learning" };
export const dynamic = "force-dynamic";

export default async function PortalAcademyPage() {
  const actor = await requireActor("/portal/academy");
  const [teachings, progressRows, scoreRows, learning] = await Promise.all([
    getTeachings(),
    q<{ teaching_id: string; status: string; progress_percent: number }>(
      "SELECT teaching_id, status, progress_percent FROM teaching_progress WHERE profile_id = $1",
      [actor.id],
    ),
    q<{ quiz_id: string; best: number; attempts: number }>(
      `SELECT quiz_id, MAX(score_percent)::int AS best, COUNT(*)::int AS attempts
         FROM attempts WHERE profile_id = $1 AND status = 'submitted' GROUP BY quiz_id`,
      [actor.id],
    ),
    getMyLearning(actor.id),
  ]);

  const progress = new Map(progressRows.map((row) => [row.teaching_id, row]));
  const scores = new Map(scoreRows.map((row) => [row.quiz_id, row]));
  const completion = learning.totalPublished
    ? Math.round((learning.completed / learning.totalPublished) * 100)
    : 0;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-ink">My learning</h1>
        <p className="mt-1 text-[13px] text-stone">
          Every teaching in the Academy, with your own progress and best score.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-stone/70">Completed</p>
          <p className="mt-1 font-display text-2xl text-ink">
            {learning.completed}
            <span className="text-base text-stone"> / {learning.totalPublished}</span>
          </p>
          <div className="mt-3">
            <ProgressBar value={completion} />
          </div>
        </div>
        <div className="card p-5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-stone/70">Points this month</p>
          <p className="mt-1 font-display text-2xl text-ink">{learning.monthPoints}</p>
          <p className="mt-1 text-[11.5px] text-stone">{learning.monthQuizzes} assessment(s) counted</p>
        </div>
        <div className="card p-5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-stone/70">Best score</p>
          <p className="mt-1 font-display text-2xl text-ink">{learning.bestPercent}%</p>
          <p className="mt-1 text-[11.5px] text-stone">
            {learning.rank ? `Ranked #${learning.rank} of ${learning.totalRanked}` : "Not yet ranked"}
          </p>
        </div>
      </div>

      <section className="card overflow-hidden">
        <div className="border-b border-line px-5 py-4">
          <h2 className="text-[13px] font-semibold text-ink">Teachings</h2>
        </div>
        <ul className="divide-y divide-line">
          {teachings.map((teaching) => {
            const own = progress.get(teaching.id);
            const score = teaching.quizId ? scores.get(teaching.quizId) : undefined;
            return (
              <li key={teaching.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[13.5px] font-semibold text-ink">{teaching.title}</p>
                    {own?.status === "completed" && <Badge tone="success">Completed</Badge>}
                    {own && own.status !== "completed" && own.progress_percent > 5 && (
                      <Badge tone="gold">{own.progress_percent}% read</Badge>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11.5px] text-stone">
                    {teaching.series ?? "Teaching"} · {teaching.level} ·{" "}
                    {teaching.questionCount > 0 ? `${teaching.questionCount}-question assessment` : "reading only"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {score ? (
                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        score.best >= 70 ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"
                      }`}
                    >
                      Best {score.best}%
                    </span>
                  ) : (
                    <span className="text-[11px] text-stone/70">Not attempted</span>
                  )}
                  <Link
                    href={`/portal/teachings/${teaching.slug}`}
                    className="rounded-full border border-line px-3 py-1.5 text-[11.5px] font-semibold text-ink hover:border-gold"
                  >
                    Open
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
