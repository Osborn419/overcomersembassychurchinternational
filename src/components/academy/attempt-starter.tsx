"use client";

import { useActionState } from "react";
import { startAttempt, type AttemptState } from "@/lib/academy/actions";
import { Notice } from "@/components/ui";

export function AttemptStarter({
  quizId,
  slug,
  maxAttempts,
  usedAttempts,
}: {
  quizId: string;
  slug: string;
  maxAttempts: number | null;
  usedAttempts: number;
}) {
  const [state, formAction, pending] = useActionState<AttemptState | null, FormData>(
    startAttempt,
    null,
  );

  const exhausted = maxAttempts != null && usedAttempts >= maxAttempts;

  if (exhausted) {
    return (
      <Notice tone="warning" title="Attempt limit reached">
        You have used all {maxAttempts} attempts for this assessment. If you need another, please
        contact the Quiz Administrator through the church office.
      </Notice>
    );
  }

  return (
    <form action={formAction}>
      <input type="hidden" name="quizId" value={quizId} />
      <input type="hidden" name="slug" value={slug} />
      {state && !state.ok && state.message && (
        <div className="mb-3">
          <Notice tone="error">{state.message}</Notice>
        </div>
      )}
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending
          ? "Preparing your assessment…"
          : usedAttempts > 0
            ? "Take the assessment again"
            : "Start the assessment"}
      </button>
      <p className="mt-2 text-[11.5px] text-stone">
        The timer starts when you begin. Your answers are marked on the server.
      </p>
    </form>
  );
}
