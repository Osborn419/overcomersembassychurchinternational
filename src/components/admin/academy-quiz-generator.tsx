"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Notice } from "@/components/ui";

export function AcademyQuizGenerator({
  quizId,
  teachingTitle,
  published,
  existingQuestionCount,
}: {
  quizId: string;
  teachingTitle: string | null;
  published: boolean;
  existingQuestionCount: number;
}) {
  const router = useRouter();
  const [count, setCount] = useState("10");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const blocked =
    published ||
    !teachingTitle ||
    existingQuestionCount > 0 ||
    busy;

  async function generate() {
    setBusy(true);
    setError("");
    setSuccess("");

    try {
      const response = await fetch(
        `/api/admin/academy/quizzes/${quizId}/generate`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ count: Number(count) }),
        },
      );

      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        setError(
          typeof result.error === "string"
            ? result.error
            : "The questions could not be generated.",
        );
        return;
      }

      setSuccess(
        typeof result.message === "string"
          ? result.message
          : "Questions generated successfully.",
      );
      router.refresh();
    } catch {
      setError("The generation service could not be reached. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-gold/30 bg-subtle p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[13px] font-semibold text-fg">Generate questions with AI</p>
          <p className="mt-1 text-[12px] leading-relaxed text-muted">
            {teachingTitle
              ? `Questions will be based on “${teachingTitle}”. Each of the four answer options will receive its own explanation.`
              : "Link this quiz to a saved teaching before generating questions."}
          </p>
        </div>
        <span className="rounded-full border border-gold/30 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-gold-deep">
          AI generator
        </span>
      </div>

      {published && (
        <div className="mt-3">
          <Notice tone="warning">Unpublish this quiz before generating questions.</Notice>
        </div>
      )}

      {existingQuestionCount > 0 && (
        <div className="mt-3">
          <Notice tone="warning">
            This quiz already has {existingQuestionCount} question{existingQuestionCount === 1 ? "" : "s"}.
            Delete the existing questions first to avoid accidental duplication. The generator will not delete them for you.
          </Notice>
        </div>
      )}

      {!teachingTitle && (
        <div className="mt-3">
          <Notice tone="warning">Select a linked teaching in Quiz settings first.</Notice>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="min-w-[140px]">
          <label htmlFor={`ai-question-count-${quizId}`} className="field-label">
            Number of questions
          </label>
          <select
            id={`ai-question-count-${quizId}`}
            value={count}
            onChange={(event) => setCount(event.target.value)}
            className="field-input"
            disabled={busy}
          >
            <option value="5">5 questions</option>
            <option value="10">10 questions</option>
            <option value="15">15 questions</option>
            <option value="20">20 questions</option>
          </select>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={blocked}
          onClick={generate}
        >
          {busy ? "Generating questions…" : "Generate questions"}
        </button>
      </div>

      {error && (
        <div className="mt-3">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {success && (
        <div className="mt-3">
          <Notice tone="success">{success}</Notice>
        </div>
      )}

      <p className="mt-3 text-[11px] leading-relaxed text-muted">
        Generated questions remain in draft. Review their wording and answers before publishing.
        An AI provider key must be configured for this deployment.
      </p>
    </div>
  );
}