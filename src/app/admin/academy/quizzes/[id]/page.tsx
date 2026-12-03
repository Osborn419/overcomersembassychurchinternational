import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";
import { q, queryOne } from "@/lib/db";
import { readingRow, readRows } from "@/lib/db/normalise";
import { QuizForm, QuestionForm, PublishToggle, DeleteQuestionForm } from "@/components/admin/academy-forms";
import { Badge } from "@/components/ui";

export const metadata = { title: "Edit quiz" };
export const dynamic = "force-dynamic";

function parseOptions(value: unknown): { id: string; label: string }[] {
  if (Array.isArray(value)) return value as { id: string; label: string }[];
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
    }>(
      await q(
        "SELECT id, prompt, type, options, correct, explanation, points, sort_order FROM questions WHERE quiz_id = $1 ORDER BY sort_order ASC",
        [id],
      ),
    ),
  ]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-ink">{quiz.title}</h1>
          <p className="mt-1 text-[13px] text-stone">
            {questions.length} question{questions.length === 1 ? "" : "s"} · pass mark {quiz.pass_mark}%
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
          <h2 className="text-[13px] font-semibold text-ink">Quiz settings</h2>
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
          <div className="card p-5">
            <h2 className="text-[13px] font-semibold text-ink">Questions</h2>
            <ol className="mt-3 space-y-2">
              {questions.map((question, index) => {
                const options = parseOptions(question.options);
                const correct = Array.isArray(question.correct)
                  ? question.correct
                  : typeof question.correct === "string"
                    ? [question.correct]
                    : [];
                return (
                  <li key={question.id} className="rounded-lg border border-line bg-white p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[12.5px] font-medium text-ink">
                        {index + 1}. {question.prompt}
                      </p>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-[10px] uppercase tracking-wide text-stone">
                          {question.type.replace("_", " ")}
                        </span>
                        <DeleteQuestionForm id={question.id} />
                      </div>
                    </div>
                    <ul className="mt-1.5 space-y-0.5">
                      {options.map((option) => (
                        <li
                          key={option.id}
                          className={`text-[11.5px] ${
                            correct.includes(option.id) ? "font-semibold text-emerald-700" : "text-stone"
                          }`}
                        >
                          {option.id}. {option.label}
                          {correct.includes(option.id) && " ✓"}
                        </li>
                      ))}
                    </ul>
                    {question.explanation && (
                      <p className="mt-1.5 text-[11px] italic text-stone">Explanation: {question.explanation}</p>
                    )}
                  </li>
                );
              })}
              {questions.length === 0 && (
                <li className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-[12px] text-stone">
                  No questions yet. Add the first one below.
                </li>
              )}
            </ol>
          </div>

          <div className="card p-5">
            <h2 className="text-[13px] font-semibold text-ink">Add a question</h2>
            <div className="mt-4">
              <QuestionForm quizId={quiz.id} />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
