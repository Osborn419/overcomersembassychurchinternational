import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { publicPageMetadata } from "@/lib/site-metadata";
import { Blocks } from "@/components/content/blocks";
import { AttemptStarter } from "@/components/academy/attempt-starter";
import { ReadingProgress } from "@/components/academy/reading-progress";
import { Badge, ButtonLink, Notice } from "@/components/ui";
import { SampleTeachingNotice } from "@/components/academy/sample-teaching-notice";
import { isSampleTeaching } from "@/lib/academy/provenance";
import { getTeachingBySlug } from "@/lib/content";
import { markdownToBlocks } from "@/lib/blocks";
import { getActor } from "@/lib/auth/session";
import { isAdminRole } from "@/lib/rbac";
import { q, queryOne } from "@/lib/db";
import { getAudioForTeachingSlug } from "@/lib/audio";
import { AudioPlayerCard } from "@/components/audio/audio-player";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const teaching = await getTeachingBySlug(slug).catch(() => null);
  if (!teaching) return { title: "Teaching not found" };
  return publicPageMetadata({
    title: teaching.title,
    description: teaching.summary ?? undefined,
    path: `/academy/${slug}`,
    type: "article",
  });
}

export default async function TeachingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const teaching = await getTeachingBySlug(slug);
  const linkedAudio = teaching ? await getAudioForTeachingSlug(slug).catch(() => []) : [];
  if (!teaching) notFound();

  const actor = await getActor().catch(() => null);

  const myBest = actor && teaching.quiz
    ? await queryOne<{ best: number; attempts: number }>(
        `SELECT best_score_percent AS best, attempt_count AS attempts
           FROM quiz_best_scores WHERE profile_id = $1 AND quiz_id = $2`,
        [actor.id, teaching.quiz.id],
      )
    : null;

  const myAttemptsUsed = actor && teaching.quiz
    ? await queryOne<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM attempts WHERE profile_id = $1 AND quiz_id = $2`,
        [actor.id, teaching.quiz.id],
      )
    : null;

  const lastResult = actor && teaching.quiz
    ? await queryOne<{ id: string }>(
        `SELECT id FROM attempts WHERE profile_id = $1 AND quiz_id = $2 AND status IN ('submitted','expired')
          AND score_percent IS NOT NULL
          ORDER BY submitted_at DESC LIMIT 1`,
        [actor.id, teaching.quiz.id],
      )
    : null;

  const progress = actor
    ? await queryOne<{ progress_percent: number; status: string }>(
        "SELECT progress_percent, status FROM teaching_progress WHERE profile_id = $1 AND teaching_id = $2",
        [actor.id, teaching.id],
      )
    : null;

  const blocks = markdownToBlocks(teaching.body ?? "");

  return (
    <>
      <Breadcrumbs
        trail={[
          { name: "Teaching Academy", path: "/academy" },
          { name: teaching.title, path: `/academy/${slug}` },
        ]}
      />
      <PageHero
        eyebrow={teaching.series ?? "Teaching"}
        title={teaching.title}
        intro={teaching.summary ?? undefined}
        aside={
          <div className="w-full max-w-xs space-y-2 rounded-2xl border border-[color:var(--t-band-rule)] bg-surface p-5 text-[12px] text-band-muted">
            <div className="flex justify-between">
              <span>Level</span>
              <span className="font-semibold text-band-fg">{teaching.level}</span>
            </div>
            <div className="flex justify-between">
              <span>Reading time</span>
              <span className="font-semibold text-band-fg">{teaching.estimatedMinutes ?? 10} min</span>
            </div>
            {teaching.quiz && (
              <>
                <div className="flex justify-between">
                  <span>Assessment</span>
                  <span className="font-semibold text-band-fg">{teaching.quiz.question_count} questions</span>
                </div>
                <div className="flex justify-between">
                  <span>Time limit</span>
                  <span className="font-semibold text-band-fg">
                    {teaching.quiz.time_limit_minutes ? `${teaching.quiz.time_limit_minutes} min` : "None"}
                  </span>
                </div>
              </>
            )}
            {teaching.scriptureRefs.length > 0 && (
              <div className="border-t border-[color:var(--t-band-rule)] pt-2.5">
                <p className="text-[10px] uppercase tracking-[0.16em] text-band-muted">Scripture</p>
                <p className="mt-1 text-band-fg">{teaching.scriptureRefs.join(" · ")}</p>
              </div>
            )}
          </div>
        }
      />

      <div className="container-page grid gap-10 py-14 lg:grid-cols-[minmax(0,1fr)_320px]">
        <article className="min-w-0">
          {isSampleTeaching(slug) && <div className="mb-8"><SampleTeachingNotice /></div>}
          {linkedAudio.length > 0 && (
            <section className="mb-8" data-testid="teaching-linked-audio">
              <h2 className="font-display text-[1.35rem] leading-tight text-fg">Listen to this teaching</h2>
              <div className="mt-4 space-y-4">
                {linkedAudio.map((recording) => (
                  <AudioPlayerCard key={recording.id} recording={recording} />
                ))}
              </div>
            </section>
          )}
          <Blocks blocks={blocks} />

          {/* Review state is an internal matter. It is shown to an administrator
              reviewing the teaching and to nobody else: a visitor should never
              read the site's own editorial status. */}
          {teaching.contentStatus === "placeholder" && isAdminRole(actor?.role ?? "") && (
            <div className="mt-8">
              <Notice tone="warning" title="Draft — administrator view only">
                This teaching has not yet been approved by the Quiz Administrator. Visitors do not
                see this notice.
              </Notice>
            </div>
          )}

          {teaching.quiz && (
            <section id="assessment" className="mt-12 scroll-mt-32">
              <div className="card overflow-hidden">
                <div className="border-b border-rule bg-subtle px-6 py-5">
                  <p className="eyebrow">{isSampleTeaching(slug) ? "Sample assessment" : "Assessment"}</p>
                  <h2 className="mt-1.5 font-display text-xl text-fg">{teaching.quiz.title}</h2>
                  {teaching.quiz.instructions && (
                    <p className="mt-2 text-[13px] leading-relaxed text-muted">
                      {teaching.quiz.instructions}
                    </p>
                  )}
                </div>
                <div className="px-6 py-5">
                  <dl className="grid grid-cols-2 gap-4 text-[12.5px] sm:grid-cols-4">
                    <div>
                      <dt className="text-muted">Questions</dt>
                      <dd className="mt-0.5 font-semibold text-fg">{teaching.quiz.question_count}</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Pass mark</dt>
                      <dd className="mt-0.5 font-semibold text-fg">{teaching.quiz.pass_mark}%</dd>
                    </div>
                    <div>
                      <dt className="text-muted">Time limit</dt>
                      <dd className="mt-0.5 font-semibold text-fg">
                        {teaching.quiz.time_limit_minutes ? `${teaching.quiz.time_limit_minutes} min` : "None"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Attempts</dt>
                      <dd className="mt-0.5 font-semibold text-fg">
                        {teaching.quiz.max_attempts ?? "Unlimited"}
                      </dd>
                    </div>
                  </dl>

                  {myBest && myBest.attempts > 0 && (
                    <div className="mt-5 rounded-xl border border-rule bg-surface px-4 py-3">
                      <p className="text-[12.5px] text-muted">
                        Your best score:{" "}
                        <span className="font-semibold text-fg">{myBest.best ?? 0}%</span> across{" "}
                        {myBest.attempts} attempt{myBest.attempts === 1 ? "" : "s"}.
                      </p>
                      {lastResult && (
                        <Link
                          href={`/academy/result/${lastResult.id}`}
                          className="link-underline mt-1 inline-block text-[12px] font-semibold text-gold-deep"
                        >
                          Review your last result
                        </Link>
                      )}
                    </div>
                  )}

                  <div className="mt-6">
                    {actor ? (
                      <AttemptStarter
                        quizId={teaching.quiz.id}
                        slug={teaching.slug}
                        maxAttempts={teaching.quiz.max_attempts}
                        usedAttempts={myAttemptsUsed?.count ?? 0}
                      />
                    ) : (
                      <div className="flex flex-wrap items-center gap-3">
                        <ButtonLink href={`/login?next=/academy/${teaching.slug}`}>
                          Sign in to take the assessment
                        </ButtonLink>
                        <ButtonLink href="/register" variant="outline">
                          Create a free account
                        </ButtonLink>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}
        </article>

        <aside className="space-y-4 lg:sticky lg:top-28 lg:self-start">
          <div className="card p-5">
            <p className="eyebrow">Your progress</p>
            {actor ? (
              <>
                <p className="mt-2 text-[13px] text-muted">
                  {progress?.status === "completed" ? (
                    <Badge tone="success">Completed</Badge>
                  ) : progress ? (
                    <Badge tone="gold">In progress · {progress.progress_percent}%</Badge>
                  ) : (
                    <Badge>Not started</Badge>
                  )}
                </p>
                <div className="mt-4">
                  <ReadingProgress teachingId={teaching.id} />
                </div>
              </>
            ) : (
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                Sign in to save your place and track completed teachings.
              </p>
            )}
          </div>

          <div className="card p-5">
            <p className="eyebrow">Study notes</p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
              Read with a Bible open. Note the verses you want to return to, and bring your questions
              to the pastoral team.
            </p>
            {teaching.scriptureRefs.length > 0 && (
              <ul className="mt-3 space-y-1.5">
                {teaching.scriptureRefs.map((reference) => (
                  <li key={reference} className="flex items-center gap-2 text-[12.5px] text-muted">
                    <span className="h-1 w-1 rounded-full bg-gold" />
                    {reference}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-rule bg-surface p-5">
            <p className="eyebrow">Continue</p>
            <Link href="/academy" className="link-underline mt-2 inline-block text-[13px] font-semibold text-gold-deep">
              Back to the Academy
            </Link>
          </div>
        </aside>
      </div>
    </>
  );
}
