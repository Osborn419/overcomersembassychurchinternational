"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Notice } from "@/components/ui";

type QuestionTypeOption = "single_choice" | "multiple_choice" | "true_false";
type SourceTypeOption = "teaching" | "transcript" | "notes";
type DifficultyOption = "mixed" | "easy" | "medium" | "hard";

export function AcademyQuizGenerator({
  quizId,
  teachingTitle,
  published,
  existingQuestionCount,
  providerConfigured,
  providerMissing,
}: {
  quizId: string;
  teachingTitle: string | null;
  published: boolean;
  existingQuestionCount: number;
  providerConfigured: boolean;
  providerMissing?: string;
}) {
  const router = useRouter();
  const [sourceType, setSourceType] = useState<SourceTypeOption>(
    teachingTitle ? "teaching" : "transcript",
  );
  const [sourceTitle, setSourceTitle] = useState("");
  const [sourceMaterial, setSourceMaterial] = useState("");
  const [sourceConfirmed, setSourceConfirmed] = useState(false);
  const [count, setCount] = useState("10");
  const [difficulty, setDifficulty] = useState<DifficultyOption>("mixed");
  const [selectedTypes, setSelectedTypes] = useState<QuestionTypeOption[]>([
    "single_choice",
    "true_false",
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const usingPastedSource = sourceType !== "teaching";
  const missingSource = usingPastedSource
    ? sourceMaterial.trim().length < 100 || !sourceConfirmed
    : !teachingTitle;

  const blocked =
    !providerConfigured ||
    published ||
    existingQuestionCount > 0 ||
    selectedTypes.length === 0 ||
    missingSource ||
    busy;

  function toggleType(type: QuestionTypeOption) {
    setSelectedTypes((current) => {
      if (current.includes(type)) {
        if (current.length === 1) return current;
        return current.filter((item) => item !== type);
      }
      return [...current, type];
    });
  }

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
          body: JSON.stringify({
            count: Number(count),
            questionTypes: selectedTypes,
            difficulty,
            sourceType,
            ...(usingPastedSource
              ? {
                  sourceTitle: sourceTitle.trim() || undefined,
                  sourceMaterial: sourceMaterial.trim(),
                  sourceConfirmed,
                }
              : { sourceConfirmed: true }),
          }),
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
          : "Draft questions generated. Review and approve every question before publishing.",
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
          <p className="text-[13px] font-semibold text-fg">Generate draft questions with AI</p>
          <p className="mt-1 text-[12px] leading-relaxed text-muted">
            Questions are always saved as drafts with answer keys, explanations and difficulty levels.
            AI content never publishes automatically.
          </p>
        </div>
        <span className="rounded-full border border-gold/30 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-gold-deep">
          {providerConfigured ? "AI generator" : "Unconfigured"}
        </span>
      </div>

      {!providerConfigured && (
        <div className="mt-3">
          <Notice tone="warning" title="AI provider not configured">
            No AI provider key is configured for this deployment
            {providerMissing ? ` (${providerMissing})` : ""}. Generation is disabled and nothing
            is simulated — you can still author and publish questions manually below.
          </Notice>
        </div>
      )}

      {published && (
        <div className="mt-3">
          <Notice tone="warning">Unpublish this quiz before generating questions.</Notice>
        </div>
      )}

      {existingQuestionCount > 0 && (
        <div className="mt-3">
          <Notice tone="warning">
            This quiz already has {existingQuestionCount} question{existingQuestionCount === 1 ? "" : "s"}.
            Remove or discard existing questions first to avoid accidental duplication.
          </Notice>
        </div>
      )}

      <div className="mt-4 space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor={`ai-source-type-${quizId}`} className="field-label">
              Source material
            </label>
            <select
              id={`ai-source-type-${quizId}`}
              value={sourceType}
              onChange={(event) => setSourceType(event.target.value as SourceTypeOption)}
              className="field-input"
              disabled={busy || !providerConfigured}
            >
              <option value="teaching" disabled={!teachingTitle}>
                Linked teaching{teachingTitle ? "" : " (none linked)"}
              </option>
              <option value="transcript">Approved sermon transcript</option>
              <option value="notes">Approved sermon notes</option>
            </select>
          </div>

          <div>
            <label htmlFor={`ai-question-count-${quizId}`} className="field-label">
              Number of questions
            </label>
            <select
              id={`ai-question-count-${quizId}`}
              value={count}
              onChange={(event) => setCount(event.target.value)}
              className="field-input"
              disabled={busy || !providerConfigured}
            >
              <option value="5">5 questions</option>
              <option value="10">10 questions</option>
              <option value="15">15 questions</option>
              <option value="20">20 questions</option>
            </select>
          </div>

          <div>
            <label htmlFor={`ai-difficulty-${quizId}`} className="field-label">
              Difficulty level
            </label>
            <select
              id={`ai-difficulty-${quizId}`}
              value={difficulty}
              onChange={(event) => setDifficulty(event.target.value as DifficultyOption)}
              className="field-input"
              disabled={busy || !providerConfigured}
            >
              <option value="mixed">Mixed (easy / medium / hard)</option>
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="field-label">Question types</legend>
          <div className="flex flex-wrap gap-3">
            {[
              { key: "single_choice" as const, label: "Single choice (4 options)" },
              { key: "multiple_choice" as const, label: "Multiple choice (2–3 answers)" },
              { key: "true_false" as const, label: "True / False" },
            ].map((item) => (
              <label key={item.key} className="inline-flex items-center gap-2 text-[12px] text-fg">
                <input
                  type="checkbox"
                  checked={selectedTypes.includes(item.key)}
                  onChange={() => toggleType(item.key)}
                  disabled={busy || !providerConfigured}
                  className="h-4 w-4 accent-[var(--t-accent)]"
                />
                {item.label}
              </label>
            ))}
          </div>
        </fieldset>

        {!usingPastedSource && teachingTitle && (
          <p className="text-[12px] text-muted">
            Source: linked teaching <span className="font-semibold text-fg">“{teachingTitle}”</span>.
          </p>
        )}

        {usingPastedSource && (
          <div className="space-y-3 rounded-lg border border-rule bg-surface p-3">
            <div>
              <label htmlFor={`ai-source-title-${quizId}`} className="field-label">
                Sermon or teaching title (optional)
              </label>
              <input
                id={`ai-source-title-${quizId}`}
                type="text"
                maxLength={200}
                value={sourceTitle}
                onChange={(event) => setSourceTitle(event.target.value)}
                disabled={busy || !providerConfigured}
                placeholder="e.g. Walking in Covenant Faith"
                className="field-input"
              />
            </div>
            <div>
              <label htmlFor={`ai-source-material-${quizId}`} className="field-label">
                Approved {sourceType === "transcript" ? "sermon transcript" : "sermon notes"}
              </label>
              <textarea
                id={`ai-source-material-${quizId}`}
                rows={6}
                maxLength={25000}
                value={sourceMaterial}
                onChange={(event) => setSourceMaterial(event.target.value)}
                disabled={busy || !providerConfigured}
                placeholder="Paste at least 100 characters of approved church material…"
                className="field-input"
              />
              <p className="mt-1 text-[11px] text-muted">
                {sourceMaterial.trim().length} / 25,000 characters (minimum 100).
              </p>
            </div>
            <label className="flex items-start gap-2 text-[12px] text-fg">
              <input
                type="checkbox"
                checked={sourceConfirmed}
                onChange={(event) => setSourceConfirmed(event.target.checked)}
                disabled={busy || !providerConfigured}
                className="mt-0.5 h-4 w-4 accent-[var(--t-accent)]"
              />
              <span>I confirm this material is approved for use in the OECI Teaching Academy.</span>
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={blocked}
            onClick={generate}
          >
            {busy ? "Generating draft questions…" : "Generate draft questions"}
          </button>
          <span className="text-[11px] text-muted">
            Generated questions remain unpublished until you review and approve them manually.
          </span>
        </div>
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
    </div>
  );
}
