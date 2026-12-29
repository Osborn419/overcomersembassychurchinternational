import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Badge, ButtonLink, Notice } from "@/components/ui";
import { getActor } from "@/lib/auth/session";
import { q, queryOne } from "@/lib/db";
import { formatInTimezone, periodKey, periodLabel } from "@/lib/academy/periods";

export const metadata: Metadata = { title: "Assessment Result", robots: { index: false } };
export const dynamic = "force-dynamic";

function parseOptions(value: unknown): { id: string; label: string; explanation?: string }[] {
  let raw: unknown[] = [];
  if (Array.isArray(value)) {
    raw = value;
  } else if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed)) raw = parsed;
    } catch {
      return [];
    }
  }

  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const option = item as Record<string, unknown>;
    if (typeof option.id !== "string" || typeof option.label !== "string") return [];
    return [{
      id: option.id,
      label: option.label,
      ...(typeof option.explanation === "string" ? { explanation: option.explanation } : {}),
    }];
  });
}

function parseIdList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (typeof value !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.filter((item): item is string => typeof item === "string");
    if (typeof parsed === "string") return [parsed];
  } catch {
    return [value];
  }
  return [];
}
export default async function ResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getActor();
  if (!actor) redirect(`/login?next=${encodeURIComponent(`/academy/result/${id}`)}`);

  const attempt = await queryOne<{
    id: string;
    profile_id: string;
    quiz_id: string;
    status: string;
    attempt_no: number;
    submitted_at: string | null;
    score_points: number | null;
    score_possible: number | null;
    score_percent: number | null;
    passed: boolean | null;
    quiz_title: string;
    quiz_slug: string;
    teaching_slug: string | null;
    teaching_title: string | null;
    pass_mark: number;
  }>(
    `SELECT a.id, a.profile_id, a.quiz_id, a.status, a.attempt_no, a.submitted_at, a.score_points,
            a.score_possible, a.score_percent, a.passed,
            qz.title AS quiz_title, qz.slug AS quiz_slug, qz.pass_mark,
            t.slug AS teaching_slug, t.title AS teaching_title
       FROM attempts a
       JOIN quizzes qz ON qz.id = a.quiz_id
       LEFT JOIN teachings t ON t.id = qz.teaching_id
      WHERE a.id = $1`,
    [id],
  );

  if (!attempt || attempt.profile_id !== actor.id) notFound();
  if (attempt.status === "in_progress") redirect(`/academy/attempt/${attempt.id}`);

  const [answers, officialBest] = await Promise.all([
    q<{
      question_id: string;
      prompt: string;
      options: unknown;
      correct: unknown;
      explanation: string | null;
      selected: unknown;
      is_correct: boolean;
      points_awarded: number;
      points: number;
      sort_order: number;
    }>(
      `SELECT aa.question_id, qs.prompt, qs.options, qs.correct, qs.explanation, aa.selected,
              aa.is_correct, aa.points_awarded, qs.points, qs.sort_order
         FROM attempt_answers aa
         JOIN questions qs ON qs.id = aa.question_id AND qs.review_status = 'approved'
        WHERE aa.attempt_id = $1
        ORDER BY qs.sort_order ASC`,
      [attempt.id],
    ),
    queryOne<{
      best_attempt_id: string | null;
      best_score_percent: number;
      passed: boolean;
      attempt_count: number;
    }>(
      `SELECT best_attempt_id, best_score_percent, passed, attempt_count
         FROM quiz_best_scores
        WHERE profile_id = $1 AND quiz_id = $2`,
      [actor.id, attempt.quiz_id],
    ),
  ]);

  const percent = attempt.score_percent ?? 0;
  const passed = attempt.passed ?? false;
  const ring = Math.min(100, Math.max(0, percent));
  const bestPercent = officialBest?.best_score_percent ?? percent;
  const isOfficialBest = !officialBest || officialBest.best_attempt_id === attempt.id || percent >= bestPercent;
  const totalAttempts = officialBest?.attempt_count ?? attempt.attempt_no;

  return (
    <div className="bg-canvas">
      <div className="container-page max-w-3xl py-12">
        <div className="card overflow-hidden">
          <div className="relative overflow-hidden border-b border-[color:var(--t-band-rule)] bg-band px-6 py-10 text-center text-band-fg sm:px-10">
            <div className="grain absolute inset-0" />
            <div className="relative">
              <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-[color:var(--t-accent)]">
                {attempt.status === "expired" ? "Time expired — marked" : "Assessment marked"}
              </p>
              <div className="mx-auto mt-6 flex h-32 w-32 items-center justify-center">
                <svg viewBox="0 0 120 120" className="h-32 w-32 -rotate-90" aria-hidden>
                  <circle cx="60" cy="60" r="52" fill="none" stroke="var(--t-band-rule)" strokeWidth="9" />
                  <circle
                    cx="60"
                    cy="60"
                    r="52"
                    fill="none"
                    stroke={passed ? "var(--t-ok-fg)" : "var(--t-accent)"}
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={`${(ring / 100) * 326.7} 326.7`}
                  />
                </svg>
                <div className="absolute">
                  <p className="font-display text-4xl text-band-fg">{percent}%</p>
                </div>
              </div>
              <h1 className="mt-6 font-display text-2xl text-band-fg">{attempt.quiz_title}</h1>
              <p className="mt-2 text-[13px] text-band-muted">
                {attempt.score_points ?? 0} of {attempt.score_possible ?? 0} points · attempt{" "}
                {attempt.attempt_no}
                {attempt.submitted_at && ` · ${formatInTimezone(attempt.submitted_at)}`}
              </p>
              <div className="mt-4 flex justify-center">
                <Badge tone={passed ? "success" : "warn"}>
                  {passed ? `Passed (pass mark ${attempt.pass_mark}%)` : `Below pass mark (${attempt.pass_mark}%)`}
                </Badge>
              </div>
            </div>
          </div>

          <div className="px-6 py-6 sm:px-10">
            <div className="flex flex-wrap gap-3">
              {attempt.teaching_slug && (
                <ButtonLink href={`/academy/${attempt.teaching_slug}`} variant="ink" size="sm">
                  Back to the teaching
                </ButtonLink>
              )}
              {attempt.teaching_slug && (
                <ButtonLink href={`/academy/${attempt.teaching_slug}#assessment`} variant="outline" size="sm">
                  Try again
                </ButtonLink>
              )}
              <ButtonLink href="/portal/leaderboard" variant="outline" size="sm">
                See the month&rsquo;s rankings
              </ButtonLink>
            </div>

            <div className="mt-6 rounded-xl border border-rule bg-subtle px-4 py-3 space-y-1">
              <p className="text-[12.5px] leading-relaxed text-fg">
                {isOfficialBest ? (
                  <>
                    Official recorded best score:{" "}
                    <span className="font-semibold">{bestPercent}%</span>{" "}
                    (this attempt).
                  </>
                ) : (
                  <>
                    Official recorded best score remains{" "}
                    <span className="font-semibold">{bestPercent}%</span>. This lower attempt ({percent}%) is
                    preserved in your history and does not reduce your official score.
                  </>
                )}
              </p>
              <p className="text-[12px] leading-relaxed text-muted">
                Recorded attempts: <span className="font-semibold text-fg">{totalAttempts}</span> (counted separately from your official score). Only your highest score per assessment counts in{" "}
                <span className="font-semibold text-fg">{periodLabel(periodKey(new Date()))}</span>{" "}
                participation. Rankings reflect learning effort only — never spiritual worth.
              </p>
            </div>
          </div>
        </div>

        {attempt.status === "expired" && (
          <div className="mt-5">
            <Notice tone="warning" title="The timer ran out">
              Your assessment was submitted automatically when the time limit ended. This attempt still
              counts toward your monthly participation.
            </Notice>
          </div>
        )}

        <h2 className="mt-10 font-display text-xl text-fg">Review your answers</h2>
        <p className="mt-1.5 text-[13px] text-muted">
          Explanations come from the teaching, so you can learn from every question.
        </p>

        <ol className="mt-5 space-y-3">
          {answers.map((answer, index) => {
            const options = parseOptions(answer.options);
            const selected = Array.isArray(answer.selected)
              ? (answer.selected as string[])
              : typeof answer.selected === "string"
                ? JSON.parse(answer.selected)
                : [];
            const correctIds = parseIdList(answer.correct);
            return (
              <li key={answer.question_id} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                    Question {index + 1}
                  </p>
                  <Badge tone={answer.is_correct ? "success" : "warn"}>
                    {answer.is_correct ? "Correct" : "Review"} · {answer.points_awarded}/{answer.points}
                  </Badge>
                </div>
                <p className="mt-2 text-[14.5px] font-medium leading-snug text-fg">{answer.prompt}</p>

                <ul className="mt-3 space-y-1.5">
                  {options.map((option) => {
                    const chosen = selected.includes(option.id);
                    const correctOption = correctIds.includes(option.id);
                    return (
                      <li
                        key={option.id}
                        className={`flex items-start gap-2 rounded-lg px-3 py-2 text-[13px] ${
                          correctOption
                            ? chosen
                              ? "bg-ok-bg text-ok-fg"
                              : "bg-ok-bg/50 text-ok-fg"
                            : chosen
                              ? "bg-danger-bg text-danger-fg"
                              : "text-muted"
                        }`}
                      >
                        <span className="mt-0.5">
                          {chosen ? (
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6">
                              <path d="M4 12.5 9 17.5 20 6.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          ) : (
                            <span className="block h-3 w-3 rounded-full border border-current opacity-30" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={chosen || correctOption ? "font-medium" : ""}>{option.label}</span>
                            {correctOption && <span className="text-[10px] font-semibold uppercase tracking-wide">Correct answer</span>}
                            {chosen && <span className="text-[10px] font-semibold uppercase tracking-wide">Your answer</span>}
                          </div>
                          {option.explanation && (
                            <p className="mt-1 text-[12px] leading-relaxed opacity-90">
                              {option.explanation}
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {answer.explanation && (
                  <div className="mt-3 rounded-lg border-l-2 border-gold bg-subtle px-3.5 py-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-gold-deep">
                      Explanation
                    </p>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{answer.explanation}</p>
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        <p className="mt-8 text-center text-[12px] text-muted">
          <Link href="/academy" className="link-underline font-semibold text-gold-deep">
            Return to the Academy
          </Link>
        </p>
      </div>
    </div>
  );
}
