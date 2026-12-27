"use client";

import { useActionState, useState } from "react";
import { Notice } from "@/components/ui";
import {
  approveAllDraftQuestions,
  approveQuestion,
  discardDraftQuestions,
  updateQuestion,
  type ContentState,
} from "@/lib/actions/academy-admin";

const FOUR_IDS = ["a", "b", "c", "d"] as const;
const TF_IDS = ["a", "b"] as const;

export function AcademyQuestionEditor({
  question,
  published = false,
}: {
  question: {
    id: string;
    type: "single_choice" | "multiple_choice" | "true_false";
    difficulty: "easy" | "medium" | "hard";
    reviewStatus: "draft" | "approved";
    prompt: string;
    options: { id: string; label: string; explanation: string }[];
    correctIds: string[];
    explanation: string;
    points: number;
  };
  published?: boolean;
}) {
  const [state, action, pending] = useActionState<ContentState | null, FormData>(
    updateQuestion,
    null,
  );
  const ids = question.type === "true_false" ? TF_IDS : FOUR_IDS;

  return (
    <details className="mt-4 rounded-xl border border-gold/30 bg-subtle p-4">
      <summary className="cursor-pointer text-[13px] font-semibold text-gold-deep">
        Review and edit question
      </summary>

      {published && (
        <div className="mt-3">
          <Notice tone="warning">Unpublish this quiz before saving edits.</Notice>
        </div>
      )}

      <form action={action} className="mt-4 space-y-4">
        <input type="hidden" name="id" value={question.id} />

        <label className="block">
          <span className="field-label">Question</span>
          <textarea
            name="prompt"
            required
            rows={3}
            maxLength={600}
            defaultValue={question.prompt}
            className="field-input"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="field-label">Difficulty</span>
            <select
              name="difficulty"
              defaultValue={question.difficulty}
              className="field-input"
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </label>
          <label className="block">
            <span className="field-label">Points</span>
            <input
              name="points"
              type="number"
              min={1}
              max={10}
              defaultValue={question.points}
              required
              className="field-input"
            />
          </label>
        </div>

        {ids.map((optionId) => {
          const option = question.options.find((item) => item.id === optionId);
          return (
            <fieldset key={optionId} className="space-y-2 rounded-lg border border-rule p-3">
              <legend className="text-[12px] font-semibold text-fg">
                Option {optionId.toUpperCase()}
              </legend>
              {question.type === "true_false" ? (
                <p className="text-[12.5px] font-medium text-fg">
                  {optionId === "a" ? "True" : "False"}
                </p>
              ) : (
                <label className="block">
                  <span className="field-label">Answer</span>
                  <textarea
                    name={`option_${optionId}_label`}
                    required
                    rows={2}
                    maxLength={240}
                    defaultValue={option?.label ?? ""}
                    className="field-input"
                  />
                </label>
              )}
              <label className="block">
                <span className="field-label">Explanation for this answer</span>
                <textarea
                  name={`option_${optionId}_explanation`}
                  required
                  rows={2}
                  maxLength={700}
                  defaultValue={option?.explanation ?? ""}
                  className="field-input"
                />
              </label>
            </fieldset>
          );
        })}

        {question.type === "multiple_choice" ? (
          <fieldset className="space-y-2 rounded-lg border border-rule p-3">
            <legend className="field-label">Correct answers (select 2 or 3)</legend>
            <div className="flex flex-wrap gap-3">
              {ids.map((id) => (
                <label key={id} className="inline-flex items-center gap-2 text-[12px] text-fg">
                  <input
                    type="checkbox"
                    name="correct_multiple"
                    value={id}
                    defaultChecked={question.correctIds.includes(id)}
                    className="h-4 w-4 accent-[var(--t-accent)]"
                  />
                  {id.toUpperCase()}
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          <label className="block">
            <span className="field-label">Correct answer</span>
            <select
              name="correct"
              required
              defaultValue={question.correctIds[0] ?? "a"}
              className="field-input"
            >
              {ids.map((id) => (
                <option key={id} value={id}>
                  {id.toUpperCase()} —{" "}
                  {question.type === "true_false"
                    ? id === "a" ? "True" : "False"
                    : question.options.find((item) => item.id === id)?.label ?? ""}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="block">
          <span className="field-label">Overall explanation</span>
          <textarea
            name="explanation"
            required
            rows={3}
            maxLength={700}
            defaultValue={question.explanation}
            className="field-input"
          />
        </label>

        {question.reviewStatus === "draft" && (
          <label className="flex items-center gap-2 text-[12px] text-fg">
            <input
              type="checkbox"
              name="approve"
              className="h-4 w-4 accent-[var(--t-accent)]"
            />
            Mark this question as reviewed and approved
          </label>
        )}

        {state?.message && (
          <Notice tone={state.ok ? "success" : "error"}>{state.message}</Notice>
        )}

        <button type="submit" disabled={pending || published} className="btn btn-primary btn-sm">
          {pending ? "Saving..." : "Save corrections"}
        </button>
      </form>
    </details>
  );
}

export function ApproveQuestionButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState<ContentState | null, FormData>(
    approveQuestion,
    null,
  );
  return (
    <form action={action} className="inline-flex items-center gap-1.5">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        className="text-[11px] font-semibold text-ok-fg hover:underline"
      >
        {pending ? "Approving…" : "Approve"}
      </button>
      {state && !state.ok && state.message && (
        <span className="text-[10.5px] text-danger-fg">{state.message}</span>
      )}
    </form>
  );
}

export function DraftReviewBar({
  quizId,
  draftCount,
  aiDraftCount,
  published,
}: {
  quizId: string;
  draftCount: number;
  aiDraftCount: number;
  published: boolean;
}) {
  const [approveState, approveAction, approving] = useActionState<ContentState | null, FormData>(
    approveAllDraftQuestions,
    null,
  );
  const [discardState, discardAction, discarding] = useActionState<ContentState | null, FormData>(
    discardDraftQuestions,
    null,
  );
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  if (draftCount === 0 && !approveState?.message && !discardState?.message) {
    return null;
  }

  return (
    <div className="rounded-xl border border-warn-bd bg-warn-bg p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[12.5px] font-semibold text-warn-fg">
            {draftCount > 0
              ? `${draftCount} draft question${draftCount === 1 ? "" : "s"} awaiting manual review`
              : "Review actions complete"}
          </p>
          {draftCount > 0 && (
            <p className="mt-0.5 text-[11.5px] text-warn-fg/90">
              AI-generated questions never publish automatically. Review, edit or discard them, then
              approve manually before publishing this quiz.
            </p>
          )}
        </div>

        {draftCount > 0 && !published && (
          <div className="flex flex-wrap items-center gap-2">
            <form action={approveAction}>
              <input type="hidden" name="quizId" value={quizId} />
              <button type="submit" disabled={approving} className="btn btn-primary btn-sm">
                {approving ? "Approving…" : "Approve all drafts"}
              </button>
            </form>

            {aiDraftCount > 0 && (
              confirmDiscard ? (
                <form action={discardAction} className="inline-flex items-center gap-2">
                  <input type="hidden" name="quizId" value={quizId} />
                  <button
                    type="submit"
                    disabled={discarding}
                    className="btn btn-outline btn-sm text-danger-fg"
                  >
                    {discarding ? "Discarding…" : `Confirm discard (${aiDraftCount})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDiscard(false)}
                    className="text-[11.5px] text-muted hover:text-fg"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDiscard(true)}
                  className="btn btn-outline btn-sm text-danger-fg"
                >
                  Discard AI drafts
                </button>
              )
            )}
          </div>
        )}
      </div>

      {approveState?.message && (
        <div className="mt-3">
          <Notice tone={approveState.ok ? "success" : "error"}>{approveState.message}</Notice>
        </div>
      )}
      {discardState?.message && (
        <div className="mt-3">
          <Notice tone={discardState.ok ? "success" : "error"}>{discardState.message}</Notice>
        </div>
      )}
    </div>
  );
}
