import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { Badge, ButtonLink, ProgressBar, SectionHeading } from "@/components/ui";
import { isSampleTeaching } from "@/lib/academy/provenance";
import { getSeries, getTeachings } from "@/lib/content";
import { getActor } from "@/lib/auth/session";
import { q } from "@/lib/db";
import { periodKey, periodLabel } from "@/lib/academy/periods";

export const metadata: Metadata = publicPageMetadata({
  title: "Overcomers Teaching Academy",
  description:
    "Study the Word at your own pace, take marked assessments and track your progress in the Overcomers Teaching Academy.",
  path: "/academy",
});

export const dynamic = "force-dynamic";

const LEVEL_LABEL: Record<string, string> = {
  foundations: "Foundations",
  intermediate: "Growing",
  advanced: "Leadership",
};

export default async function AcademyPage() {
  const [teachings, series] = await Promise.all([getTeachings(), getSeries()]);
  const actor = await getActor().catch(() => null);

  let completed = new Set<string>();
  let myScores = new Map<string, number>();
  let monthPoints = 0;

  if (actor) {
    const progress = await q<{ teaching_id: string }>(
      "SELECT teaching_id FROM teaching_progress WHERE profile_id = $1 AND status = 'completed'",
      [actor.id],
    );
    completed = new Set(progress.map((row) => row.teaching_id));
    const scores = await q<{ quiz_id: string; best: number }>(
      `SELECT quiz_id, best_score_percent AS best FROM quiz_best_scores
        WHERE profile_id = $1`,
      [actor.id],
    );
    myScores = new Map(scores.map((row) => [row.quiz_id, Number(row.best)]));
    const points = await q<{ points: number }>(
      "SELECT points FROM monthly_scores WHERE period = $1 AND profile_id = $2",
      [periodKey(new Date()), actor.id],
    );
    monthPoints = Number(points[0]?.points ?? 0);
  }

  const overall = teachings.length
    ? Math.round((completed.size / teachings.length) * 100)
    : 0;

  const grouped = series.map((name) => ({
    name,
    items: teachings.filter((teaching) => teaching.series === name),
  }));
  const ungrouped = teachings.filter((teaching) => !teaching.series);

  return (
    <>
      <Breadcrumbs trail={[{ name: "Teaching Academy", path: "/academy" }]} />

      <PageHero
        eyebrow="Teaching Academy"
        title="Grow in the Word."
        intro="Read at your own pace, take an assessment where available, and track your learning as a member."
        aside={
          actor ? (
            <div className="w-full max-w-xs rounded-2xl border border-[color:var(--t-band-rule)] bg-surface p-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[color:var(--t-accent)]">
                Your progress
              </p>
              <p className="mt-2 font-display text-3xl text-band-fg">
                {completed.size}
                <span className="text-lg text-band-muted"> / {teachings.length}</span>
              </p>
              <div className="mt-3">
                <ProgressBar value={overall} />
              </div>
              <p className="mt-3 text-[11.5px] text-band-muted">
                {monthPoints} points in {periodLabel(periodKey(new Date()))}
              </p>
            </div>
          ) : (
            <div className="w-full max-w-xs rounded-2xl border border-[color:var(--t-band-rule)] bg-surface p-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[color:var(--t-accent)]">
                Members only
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-band-muted">
                Create a free account to save progress and take assessments.
              </p>
              <ButtonLink href="/register" size="sm" className="mt-4 w-full">
                Create account
              </ButtonLink>
            </div>
          )
        }
      />

      <div className="container-page py-16">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <SectionHeading
            eyebrow="Curriculum"
            title="Teachings & assessments"
            intro="Browse published lessons and try the Academy with material labelled Sample teaching."
          />
          <div className="flex flex-wrap gap-2">
            {Object.entries(LEVEL_LABEL).map(([key, label]) => (
              <span key={key} className="chip">
                {label}
              </span>
            ))}
          </div>
        </div>

        {teachings.some((teaching) => isSampleTeaching(teaching.slug)) && (
          <p className="mt-8 rounded-2xl border border-rule bg-subtle px-5 py-4 text-[13px] leading-relaxed text-muted">
            <strong className="font-semibold text-fg">Sample teachings</strong> and their assessments
            demonstrate the Academy. They are not official church teaching or the Head Pastor&rsquo;s material.
            For published church messages, visit the{" "}
            <Link href="/sermons" className="link-underline text-fg">sermon library</Link>.
          </p>
        )}

        <div className="mt-10 space-y-12">
          {grouped.map((group) => (
            <section key={group.name}>
              <div className="mb-4 flex items-center gap-3">
                <h3 className="font-display text-xl text-fg">{group.name}</h3>
                <span className="h-px flex-1 bg-line" />
                <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
                  {group.items.length} teaching{group.items.length === 1 ? "" : "s"}
                </span>
              </div>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {group.items.map((teaching) => (
                  <TeachingCard
                    key={teaching.id}
                    teaching={teaching}
                    isComplete={completed.has(teaching.id)}
                    bestScore={teaching.quizId ? myScores.get(teaching.quizId) : undefined}
                  />
                ))}
              </div>
            </section>
          ))}

          {ungrouped.length > 0 && (
            <section>
              <div className="mb-4 flex items-center gap-3">
                <h3 className="font-display text-xl text-fg">Standalone teachings</h3>
                <span className="h-px flex-1 bg-line" />
              </div>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {ungrouped.map((teaching) => (
                  <TeachingCard
                    key={teaching.id}
                    teaching={teaching}
                    isComplete={completed.has(teaching.id)}
                    bestScore={teaching.quizId ? myScores.get(teaching.quizId) : undefined}
                  />
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="mt-16 rounded-2xl border border-rule bg-surface p-7">
          <div className="grid gap-6 md:grid-cols-3">
            {[
              {
                title: "Marks you can trust",
                body: "Answers are never marked in the browser. The server scores each attempt and stores the audit trail.",
              },
              {
                title: "Learn without pressure",
                body: "Attempt limits are set per quiz by the church. Explanations appear after marking so you learn as you go.",
              },
              {
                title: "Recognition with integrity",
                body: "Learning rankings are available in the members’ portal and reflect learning participation, not spiritual worth.",
              },
            ].map((item) => (
              <div key={item.title}>
                <p className="text-[13px] font-semibold text-fg">{item.title}</p>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

function TeachingCard({
  teaching,
  isComplete,
  bestScore,
}: {
  teaching: {
    id: string;
    slug: string;
    title: string;
    summary: string | null;
    level: string;
    estimatedMinutes: number | null;
    questionCount: number;
    series: string | null;
  };
  isComplete: boolean;
  bestScore?: number;
}) {
  return (
    <Link
      href={`/academy/${teaching.slug}`}
      className="card card-hover group flex flex-col p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={teaching.level === "foundations" ? "gold" : "neutral"}>
          {LEVEL_LABEL[teaching.level] ?? teaching.level}
        </Badge>
        {isSampleTeaching(teaching.slug) && <Badge>Sample teaching</Badge>}
        {isComplete ? (
          <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wide text-ok-fg">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M4 12.5 9 17.5 20 6.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Done
          </span>
        ) : (
          <span className="text-[10.5px] text-muted">{teaching.estimatedMinutes ?? 10} min</span>
        )}
      </div>

      <h4 className="mt-3 font-display text-[1.15rem] leading-snug text-fg group-hover:text-gold-deep">
        {teaching.title}
      </h4>
      <p className="mt-2 flex-1 line-clamp-3 text-[13px] leading-relaxed text-muted">
        {teaching.summary}
      </p>

      <div className="mt-4 flex items-center justify-between border-t border-rule pt-3">
        <span className="text-[11.5px] text-muted">
          {teaching.questionCount > 0 ? `${teaching.questionCount} questions` : "Reading"}
        </span>
        {bestScore != null ? (
          <span
            className={`text-[11.5px] font-semibold ${
              bestScore >= 70 ? "text-ok-fg" : "text-warn-fg"
            }`}
          >
            Best {bestScore}%
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-gold-deep">
            Open
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        )}
      </div>
    </Link>
  );
}
