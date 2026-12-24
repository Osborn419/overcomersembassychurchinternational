"use client";

import { useActionState } from "react";
import { Notice } from "@/components/ui";
import { updateQuestion, type ContentState } from "@/lib/actions/academy-admin";

const ids = ["a", "b", "c", "d"] as const;

export function AcademyQuestionEditor({ question }: {
  question: {
    id: string;
    prompt: string;
    options: { id: string; label: string; explanation: string }[];
    correctId: string;
    explanation: string;
    points: number;
  };
}) {
  const [state, action, pending] = useActionState<ContentState | null, FormData>(
    updateQuestion,
    null,
  );

  return (
    <details className="mt-4 rounded-xl border border-gold/30 bg-subtle p-4">
      <summary className="cursor-pointer text-[13px] font-semibold text-gold-deep">
        Review and edit question
      </summary>

      <form action={action} className="mt-4 space-y-4">
        <input type="hidden" name="id" value={question.id} />

        <label className="block">
          <span className="field-label">Question</span>
          <textarea name="prompt" required rows={3} maxLength={600}
            defaultValue={question.prompt} className="field-input" />
        </label>

        {ids.map((optionId) => {
          const option = question.options.find((item) => item.id === optionId);
          return (
            <fieldset key={optionId} className="space-y-2 rounded-lg border border-rule p-3">
              <legend className="text-[12px] font-semibold text-fg">
                Option {optionId.toUpperCase()}
              </legend>
              <label className="block">
                <span className="field-label">Answer</span>
                <textarea name={`option_${optionId}_label`} required rows={2}
                  maxLength={240} defaultValue={option?.label ?? ""}
                  className="field-input" />
              </label>
              <label className="block">
                <span className="field-label">Explanation for this answer</span>
                <textarea name={`option_${optionId}_explanation`} required rows={2}
                  maxLength={700} defaultValue={option?.explanation ?? ""}
                  className="field-input" />
              </label>
            </fieldset>
          );
        })}

        <label className="block">
          <span className="field-label">Correct answer</span>
          <select name="correct" required defaultValue={question.correctId}
            className="field-input">
            {ids.map((id) => (
              <option key={id} value={id}>
                {id.toUpperCase()} — {question.options.find((item) => item.id === id)?.label ?? ""}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="field-label">Overall explanation</span>
          <textarea name="explanation" required rows={3} maxLength={700}
            defaultValue={question.explanation} className="field-input" />
        </label>

        <label className="block">
          <span className="field-label">Points</span>
          <input name="points" type="number" min={1} max={10}
            defaultValue={question.points} required className="field-input" />
        </label>

        {state?.message && (
          <Notice tone={state.ok ? "success" : "error"}>{state.message}</Notice>
        )}

        <button type="submit" disabled={pending} className="btn btn-primary btn-sm">
          {pending ? "Saving..." : "Save corrections"}
        </button>
      </form>
    </details>
  );
}