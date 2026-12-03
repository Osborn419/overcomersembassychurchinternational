import type { Metadata } from "next";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Badge, ButtonLink, ProgressBar, SectionHeading } from "@/components/ui";
import { getSeries, getTeachings } from "@/lib/content";
import { getActor } from "@/lib/auth/session";
import { q } from "@/lib/db";
import { periodKey, periodLabel } from "@/lib/academy/periods";

export const metadata: Metadata = {
  title: "Overcomers Teaching Academy",
  description:
    "Study the Word at your own pace, take marked assessments and track your progress in the Overcomers Teaching Academy.",
};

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
      `SELECT quiz_id, MAX(score_percent)::int AS best FROM attempts
        WHERE profile_id = $1 AND status = 'submitted' GROUP BY quiz_id`,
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
      <PageHero
        eyebrow="Teaching Academy"
        title="Grow in the Word — and be recognised for it."
        intro="Six teachings, six marked assessments. Read at your own pace, take the quiz as many times as you need, and watch your monthly participation grow. Every score is calculated on the server."
        aside={
          actor ? (
            <div className="w-full max-w-xs rounded-2xl border border-white/12 bg-white/[0.05] p-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold-soft">
                Your progress
              </p>
              <p className="mt-2 font-display text-3xl text-white">
                {completed.size}
                <span className="text-lg text-white/40"> / {teachings.length}</span>
              </p>
              <div className="mt-3">
                <ProgressBar value={overall} />
              </div>
              <p className="mt-3 text-[11.5px] text-white/50">
                {monthPoints} points in {periodLabel(periodKey(new Date()))}
              </p>
            </div>
          ) : (
            <div className="w-full max-w-xs rounded-2xl border border-white/12 bg-white/[0.05] p-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold-soft">
                Members only
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-white/60">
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
            intro="Each teaching is reviewed by the Quiz Administrator before publication. Assessments show explanatory answers after marking."
          />
          <div className="flex flex-wrap gap-2">
            {Object.entries(LEVEL_LABEL).map(([key, label]) => (
              <span key={key} className="chip">
                {label}
              </span>
            ))}
          </div>
        </div>

        <div className="mt-10 space-y-12">
          {grouped.map((group) => (
            <section key={group.name}>
              <div className="mb-4 flex items-center gap-3">
                <h3 className="font-display text-xl text-ink">{group.name}</h3>
                <span className="h-px flex-1 bg-line" />
                <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-stone/60">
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
                <h3 className="font-display text-xl text-ink">Standalone teachings</h3>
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

        <div className="mt-16 rounded-2xl border border-line bg-white p-7">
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
                body: "Monthly rankings reflect learning participation. The Head Pastor approves winners before any announcement.",
              },
            ].map((item) => (
              <div key={item.title}>
                <p className="text-[13px] font-semibold text-ink">{item.title}</p>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-stone">{item.body}</p>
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
      <div className="flex items-center justify-between gap-2">
        <Badge tone={teaching.level === "foundations" ? "gold" : "neutral"}>
          {LEVEL_LABEL[teaching.level] ?? teaching.level}
        </Badge>
        {isComplete ? (
          <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wide text-emerald-700">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M4 12.5 9 17.5 20 6.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Done
          </span>
        ) : (
          <span className="text-[10.5px] text-stone/60">{teaching.estimatedMinutes ?? 10} min</span>
        )}
      </div>

      <h4 className="mt-3 font-display text-[1.15rem] leading-snug text-ink group-hover:text-gold-deep">
        {teaching.title}
      </h4>
      <p className="mt-2 flex-1 line-clamp-3 text-[13px] leading-relaxed text-stone">
        {teaching.summary}
      </p>

      <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
        <span className="text-[11.5px] text-stone">
          {teaching.questionCount > 0 ? `${teaching.questionCount} questions` : "Reading"}
        </span>
        {bestScore != null ? (
          <span
            className={`text-[11.5px] font-semibold ${
              bestScore >= 70 ? "text-emerald-700" : "text-amber-700"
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
