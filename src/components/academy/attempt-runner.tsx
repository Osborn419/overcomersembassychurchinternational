"use client";

import Link from "next/link";
import { useActionState, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { submitAttempt, type AttemptState } from "@/lib/academy/actions";
import { Notice } from "@/components/ui";
import { LogoMark } from "@/components/brand/logo";

interface Question {
  id: string;
  prompt: string;
  type: string;
  options: { id: string; label: string }[];
  points: number;
}

export function AttemptRunner({
  attemptId,
  quizTitle,
  teachingSlug,
  deadlineAt,
  timeLimitMinutes,
  passMark,
  questions,
}: {
  attemptId: string;
  quizTitle: string;
  teachingSlug: string | null;
  deadlineAt: string | null;
  timeLimitMinutes: number | null;
  passMark: number;
  questions: Question[];
}) {
  const [state, formAction, pending] = useActionState<AttemptState | null, FormData>(
    submitAttempt,
    null,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [index, setIndex] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const submittedRef = useRef(false);

  const total = questions.length;
  const answeredCount = useMemo(
    () => questions.filter((question) => (answers[question.id]?.length ?? 0) > 0).length,
    [answers, questions],
  );

  const submitNow = useCallback(() => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    formRef.current?.requestSubmit();
  }, []);

  useEffect(() => {
    if (!deadlineAt) return;
    const tick = () => {
      const remaining = Math.max(
        0,
        Math.round((new Date(deadlineAt).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(remaining);
      if (remaining === 0) submitNow();
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [deadlineAt, submitNow]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (submittedRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const toggle = (question: Question, optionId: string) => {
    setAnswers((current) => {
      const existing = current[question.id] ?? [];
      if (question.type === "multiple_choice") {
        const next = existing.includes(optionId)
          ? existing.filter((id) => id !== optionId)
          : [...existing, optionId];
        return { ...current, [question.id]: next };
      }
      return { ...current, [question.id]: [optionId] };
    });
  };

  const question = questions[index];
  const progress = total > 0 ? Math.round((answeredCount / total) * 100) : 0;
  const minutes = secondsLeft != null ? Math.floor(secondsLeft / 60) : null;
  const seconds = secondsLeft != null ? secondsLeft % 60 : null;
  const urgent = secondsLeft != null && secondsLeft <= 60;

  return (
    <div className="min-h-svh bg-canvas">
      <header className="sticky top-0 z-40 border-b border-rule bg-surface/90 backdrop-blur">
        <div className="container-page flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-3">
            <Link href="/academy" aria-label="Exit assessment">
              <LogoMark size={26} className="text-fg" />
            </Link>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted">
                Assessment
              </p>
              <p className="text-[13.5px] font-semibold text-fg">{quizTitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {secondsLeft != null && (
              <div
                className={`rounded-full px-3 py-1.5 text-[12.5px] font-semibold tabular-nums ${
                  urgent ? "text-danger-fg text-danger-fg" : "bg-ink text-white"
                }`}
                role="timer"
                aria-live="off"
              >
                {minutes}:{String(seconds).padStart(2, "0")} left
              </div>
            )}
            <span className="text-[12px] text-muted">
              {answeredCount}/{total} answered
            </span>
          </div>
        </div>
        <div className="h-1 w-full bg-line/50">
          <div
            className="h-full bg-gradient-to-r from-[var(--t-accent)] to-[var(--color-gold)] transition-[width] duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
      </header>

      <main className="container-page max-w-3xl py-8">
        {state && !state.ok && state.message && (
          <div className="mb-5">
            <Notice tone="error">{state.message}</Notice>
          </div>
        )}

        <form ref={formRef} action={formAction}>
          <input type="hidden" name="attemptId" value={attemptId} />

          {questions.map((item) => (
            <div key={item.id} hidden={item.id !== question?.id}>
              {(answers[item.id] ?? []).map((value) => (
                <input key={value} type="hidden" name={`q_${item.id}`} value={value} />
              ))}
            </div>
          ))}

          {question && (
            <section className="card p-6 sm:p-8">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold-deep">
                  Question {index + 1} of {total}
                </p>
                <p className="text-[11.5px] text-muted">
                  {question.points} point{question.points === 1 ? "" : "s"}
                  {question.type === "multiple_choice" && " · select all that apply"}
                </p>
              </div>

              <h2 className="mt-4 font-display text-[1.35rem] leading-snug text-fg">
                {question.prompt}
              </h2>

              <div className="mt-6 space-y-2.5" role={question.type === "multiple_choice" ? "group" : "radiogroup"}>
                {question.options.map((option) => {
                  const selected = (answers[question.id] ?? []).includes(option.id);
                  return (
                    <label
                      key={option.id}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors ${
                        selected
                          ? "border-gold bg-[color-mix(in oklab,var(--color-gold) 10%,var(--t-surface))]"
                          : "border-rule bg-surface hover:border-gold/50"
                      }`}
                    >
                      <input
                        type={question.type === "multiple_choice" ? "checkbox" : "radio"}
                        name={`ui_${question.id}`}
                        checked={selected}
                        onChange={() => toggle(question, option.id)}
                        className="mt-0.5 h-4 w-4 accent-[var(--t-accent)]"
                      />
                      <span className="text-[14px] leading-relaxed text-ink/90">{option.label}</span>
                    </label>
                  );
                })}
              </div>

              <div className="mt-7 flex items-center justify-between gap-3 border-t border-rule pt-5">
                <button
                  type="button"
                  onClick={() => setIndex((value) => Math.max(0, value - 1))}
                  disabled={index === 0}
                  className="btn btn-outline btn-sm"
                >
                  Previous
                </button>

                <div className="flex items-center gap-1.5">
                  {questions.map((item, itemIndex) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setIndex(itemIndex)}
                      aria-label={`Go to question ${itemIndex + 1}`}
                      aria-current={itemIndex === index ? "step" : undefined}
                      className={`h-1.5 rounded-full transition-all ${
                        itemIndex === index
                          ? "w-6 bg-ink"
                          : (answers[item.id]?.length ?? 0) > 0
                            ? "w-3 bg-gold"
                            : "w-3 bg-line"
                      }`}
                    />
                  ))}
                </div>

                {index < total - 1 ? (
                  <button
                    type="button"
                    onClick={() => setIndex((value) => Math.min(total - 1, value + 1))}
                    className="btn btn-ink btn-sm"
                  >
                    Next
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirming(true)}
                    className="btn btn-primary btn-sm"
                  >
                    Finish
                  </button>
                )}
              </div>
            </section>
          )}
        </form>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11.5px] text-muted">
            Pass mark {passMark}%. Answers are marked on the server when you submit.
          </p>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="btn btn-outline btn-sm"
            disabled={pending}
          >
            Submit assessment
          </button>
        </div>
      </main>

      {confirming && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-rule bg-surface p-6 shadow-2xl">
            <h2 id="confirm-title" className="font-display text-xl text-fg">
              Submit your assessment?
            </h2>
            <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
              You have answered <span className="font-semibold text-fg">{answeredCount}</span> of{" "}
              {total} questions. Once submitted you will see your marked result and the explanation
              for every answer.
            </p>

            {answeredCount < total && (
              <div className="mt-4">
                <Notice tone="warning">
                  {total - answeredCount} question{total - answeredCount === 1 ? "" : "s"} left
                  unanswered. Unanswered questions score zero.
                </Notice>
              </div>
            )}

            <div className="mt-6 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                className="btn btn-outline flex-1"
                onClick={() => setConfirming(false)}
                disabled={pending}
              >
                Keep working
              </button>
              <button
                type="button"
                className="btn btn-primary flex-1"
                disabled={pending}
                onClick={() => {
                  setConfirming(false);
                  submitNow();
                }}
              >
                {pending ? "Marking…" : "Submit now"}
              </button>
            </div>
            {timeLimitMinutes && (
              <p className="mt-3 text-center text-[11px] text-muted">
                The assessment submits automatically when the timer ends.
              </p>
            )}
          </div>
        </div>
      )}

      {teachingSlug && (
        <p className="container-page max-w-3xl pb-10 text-[11.5px] text-muted">
          <Link href={`/academy/${teachingSlug}`} className="link-underline">
            ← Back to the teaching
          </Link>
        </p>
      )}
    </div>
  );
}
