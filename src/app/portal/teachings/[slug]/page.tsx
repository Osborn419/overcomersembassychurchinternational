import Link from "next/link";
import { notFound } from "next/navigation";
import { requireActor } from "@/lib/auth/guards";
import { SampleTeachingNotice } from "@/components/academy/sample-teaching-notice";
import { isSampleTeaching } from "@/lib/academy/provenance";
import { getTeachingBySlug } from "@/lib/content";
import { markdownToBlocks } from "@/lib/blocks";
import { Blocks } from "@/components/content/blocks";
import { AttemptStarter } from "@/components/academy/attempt-starter";
import { ReadingProgress } from "@/components/academy/reading-progress";
import { Badge, ButtonLink } from "@/components/ui";
import { queryOne } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function PortalTeachingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const actor = await requireActor(`/portal/teachings/${slug}`);
  const teaching = await getTeachingBySlug(slug);
  if (!teaching) notFound();

  const [progress, best] = await Promise.all([
    queryOne<{ status: string; progress_percent: number }>(
      "SELECT status, progress_percent FROM teaching_progress WHERE profile_id = $1 AND teaching_id = $2",
      [actor.id, teaching.id],
    ),
    teaching.quiz
      ? queryOne<{ best: number; attempts: number; used: number }>(
          `SELECT
             COALESCE((SELECT best_score_percent FROM quiz_best_scores WHERE profile_id = $1 AND quiz_id = $2), 0) AS best,
             COALESCE((SELECT attempt_count FROM quiz_best_scores WHERE profile_id = $1 AND quiz_id = $2), 0) AS attempts,
             (SELECT COUNT(*)::int FROM attempts WHERE profile_id = $1 AND quiz_id = $2) AS used`,
          [actor.id, teaching.quiz.id],
        )
      : null,
  ]);

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="text-[11.5px] text-muted">
        <Link href="/portal/academy" className="hover:text-fg">
          My learning
        </Link>
        <span className="mx-1.5">/</span>
        <span className="text-fg">{teaching.title}</span>
      </nav>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <article className="card p-6 sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="gold">{teaching.series ?? "Teaching"}</Badge>
            <Badge>{teaching.level}</Badge>
            {progress?.status === "completed" && <Badge tone="success">Completed</Badge>}
          </div>
          <h1 className="mt-4 font-display text-2xl leading-tight text-fg">{teaching.title}</h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{teaching.summary}</p>
          {isSampleTeaching(slug) && <div className="mt-5"><SampleTeachingNotice /></div>}
          <div className="mt-6 border-t border-rule pt-6">
            <Blocks blocks={markdownToBlocks(teaching.body ?? "")} />
          </div>

          {teaching.quiz && (
            <div className="mt-8 rounded-xl border border-rule bg-subtle p-5">
              <h2 className="font-display text-lg text-fg">{teaching.quiz.title}</h2>
              <p className="mt-1 text-[12.5px] text-muted">
                {teaching.quiz.question_count} questions · pass mark {teaching.quiz.pass_mark}% ·
                {teaching.quiz.time_limit_minutes
                  ? ` ${teaching.quiz.time_limit_minutes} minute limit`
                  : " no time limit"}
              </p>
              {best && best.attempts > 0 && (
                <p className="mt-2 text-[12.5px] text-muted">
                  Your best: <span className="font-semibold text-fg">{best.best ?? 0}%</span> over{" "}
                  {best.attempts} attempt{best.attempts === 1 ? "" : "s"}.
                </p>
              )}
              <div className="mt-4">
                <AttemptStarter
                  quizId={teaching.quiz.id}
                  slug={teaching.slug}
                  maxAttempts={teaching.quiz.max_attempts}
                  usedAttempts={best?.used ?? 0}
                />
              </div>
            </div>
          )}
        </article>

        <aside className="space-y-4">
          <div className="card p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              Reading position
            </p>
            <div className="mt-3">
              <ReadingProgress teachingId={teaching.id} />
            </div>
          </div>
          {teaching.scriptureRefs.length > 0 && (
            <div className="card p-5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                Scripture
              </p>
              <ul className="mt-2 space-y-1.5">
                {teaching.scriptureRefs.map((reference) => (
                  <li key={reference} className="text-[12.5px] text-muted">
                    {reference}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <ButtonLink href="/portal/results" variant="outline" size="sm" className="w-full">
            View all my results
          </ButtonLink>
        </aside>
      </div>
    </div>
  );
}
