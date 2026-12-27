import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";
import { q, queryOne } from "@/lib/db";
import { readingRow, readRows } from "@/lib/db/normalise";
import { providerStatus } from "@/lib/assistant/provider";
import { QuizForm, QuestionForm, PublishToggle, DeleteQuestionForm } from "@/components/admin/academy-forms";
import { Badge } from "@/components/ui";
import { AcademyQuizGenerator } from "@/components/admin/academy-quiz-generator";
import {
  AcademyQuestionEditor,
  ApproveQuestionButton,
  DraftReviewBar,
} from "@/components/admin/academy-question-editor";

export const metadata = { title: "Edit quiz" };
export const dynamic = "force-dynamic";

function parseOptions(value: unknown): { id: string; label: string; explanation?: string }[] {
  if (Array.isArray(value)) return value as { id: string; label: string; explanation?: string }[];
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export default async function EditQuizPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin("quizzes.manage");
  const { id } = await params;

  const row = await queryOne(
    `SELECT id, teaching_id, title, instructions, pass_mark, time_limit_minutes,
            max_attempts, shuffle_questions, is_published
       FROM quizzes WHERE id = $1`,
    [id],
  );
  if (!row) notFound();
  const quiz = readingRow<{
    id: string;
    teaching_id: string | null;
    title: string;
    instructions: string | null;
    pass_mark: number;
    time_limit_minutes: number | null;
    max_attempts: number | null;
    shuffle_questions: boolean;
    is_published: boolean;
  }>(row);

  const [teachings, questions] = await Promise.all([
    q<{ id: string; title: string }>("SELECT id, title FROM teachings ORDER BY title ASC"),
    readRows<{
      id: string;
      prompt: string;
      type: string;
      options: unknown;
      correct: unknown;
      explanation: string | null;
      points: number;
      sort_order: number;
      difficulty: string;
      origin: string;
      review_status: string;
    }>(
      await q(
        `SELECT id, prompt, type, options, correct, explanation, points, sort_order,
                difficulty, origin, review_status
           FROM questions WHERE quiz_id = $1 ORDER BY sort_order ASC`,
        [id],
      ),
    ),
  ]);

  const linkedTeachingTitle =
    teachings.find((teaching) => teaching.id === quiz.teaching_id)?.title ?? null;

  // Read provider configuration state server-side only (never sends any key).
  const aiProvider = providerStatus();
  const draftCount = questions.filter((question) => question.review_status === "draft").length;
  const aiDraftCount = questions.filter(
    (question) => question.origin === "ai_generated" && question.review_status === "draft",
  ).length;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-fg">{quiz.title}</h1>
          <p className="mt-1 text-[13px] text-muted">
            {questions.length} question{questions.length === 1 ? "" : "s"} · pass mark {quiz.pass_mark}%
            {draftCount > 0 ? ` · ${draftCount} awaiting review` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={quiz.is_published ? "success" : "neutral"}>
            {quiz.is_published ? "Published" : "Draft"}
          </Badge>
          <PublishToggle id={quiz.id} published={quiz.is_published} kind="quiz" />
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Quiz settings</h2>
          <div className="mt-4">
            <QuizForm
              quiz={{
                id: quiz.id,
                teachingId: quiz.teaching_id,
                title: quiz.title,
                instructions: quiz.instructions,
                passMark: quiz.pass_mark,
                timeLimit: quiz.time_limit_minutes,
                maxAttempts: quiz.max_attempts,
                shuffle: quiz.shuffle_questions,
                isPublished: quiz.is_published,
              }}
              teachings={teachings.map((teaching) => ({ value: teaching.id, label: teaching.title }))}
            />
          </div>
        </section>

        <section className="space-y-4">
          <AcademyQuizGenerator
            quizId={quiz.id}
            teachingTitle={linkedTeachingTitle}
            published={quiz.is_published}
            existingQuestionCount={questions.length}
            providerConfigured={aiProvider.configured}
            providerMissing={aiProvider.configured ? undefined : aiProvider.missing}
          />

          <DraftReviewBar
            quizId={quiz.id}
            draftCount={draftCount}
            aiDraftCount={aiDraftCount}
            published={quiz.is_published}
          />

          <div className="card p-5">
            <h2 className="text-[13px] font-semibold text-fg">Questions</h2>
            <ol className="mt-3 space-y-2">
              {questions.map((question, index) => {
                const options = parseOptions(question.options);
                const correct = Array.isArray(question.correct)
                  ? question.correct.map(String)
                  : typeof question.correct === "string"
                    ? [question.correct]
                    : [];
                const qType =
                  question.type === "multiple_choice" || question.type === "true_false"
                    ? question.type
                    : "single_choice";
                const qDifficulty =
                  question.difficulty === "easy" || question.difficulty === "hard"
                    ? question.difficulty
                    : "medium";
                const qStatus = question.review_status === "draft" ? "draft" : "approved";

                return (
                  <li key={question.id} className="rounded-lg border border-rule bg-surface p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-[12.5px] font-medium text-fg">
                        {index + 1}. {question.prompt}
                      </p>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Badge tone={qStatus === "draft" ? "warn" : "success"}>
                          {question.origin === "ai_generated"
                            ? qStatus === "draft" ? "AI draft" : "AI approved"
                            : "Manual"}
                        </Badge>
                        <Badge tone="neutral">{qDifficulty}</Badge>
                        <span className="text-[10px] uppercase tracking-wide text-muted">
                          {question.type.replace("_", " ")}
                        </span>
                        {qStatus === "draft" && !quiz.is_published && (
                          <ApproveQuestionButton id={question.id} />
                        )}
                        {!quiz.is_published && <DeleteQuestionForm id={question.id} />}
                      </div>
                    </div>
                    <ul className="mt-1.5 space-y-0.5">
                      {options.map((option) => (
                        <li
                          key={option.id}
                          className={`text-[11.5px] ${
                            correct.includes(option.id) ? "font-semibold text-ok-fg" : "text-muted"
                          }`}
                        >
                          {option.id}. {option.label}
                          {correct.includes(option.id) && " ✓"}
                        </li>
                      ))}
                    </ul>
                    {question.explanation && (
                      <p className="mt-1.5 text-[11px] italic text-muted">Explanation: {question.explanation}</p>
                    )}
                    <AcademyQuestionEditor
                      published={quiz.is_published}
                      question={{
                        id: question.id,
                        type: qType,
                        difficulty: qDifficulty,
                        reviewStatus: qStatus,
                        prompt: question.prompt,
                        options: options.map((option) => ({
                          id: option.id,
                          label: option.label,
                          explanation: option.explanation ?? "",
                        })),
                        correctIds: correct,
                        explanation: question.explanation ?? "",
                        points: question.points,
                      }}
                    />
                  </li>
                );
              })}
              {questions.length === 0 && (
                <li className="rounded-lg border border-dashed border-rule px-3 py-4 text-center text-[12px] text-muted">
                  No questions yet. Add the first one below or generate drafts with AI.
                </li>
              )}
            </ol>
          </div>

          <div className="card p-5">
            <h2 className="text-[13px] font-semibold text-fg">Add a question</h2>
            <div className="mt-4">
              <QuestionForm quizId={quiz.id} />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
