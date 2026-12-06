"use server";

/**
 * Academy server actions: progress tracking, starting an attempt, submitting an
 * attempt (marked on the server) and reading results.
 */
import { redirect } from "next/navigation";
import { q, queryOne } from "@/lib/db";
import { getActor } from "@/lib/auth/session";
import { actionErrorMessage } from "@/lib/auth/guards";
import { markAttempt, shuffleWithSeed, type StoredQuestion, type SubmittedAnswer } from "./marking";
import { periodKey } from "./periods";
import { rebuildMonthlyScores } from "./scoring";

export interface AttemptState {
  ok: boolean;
  message?: string;
  attemptId?: string;
}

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

export async function markTeachingProgress(teachingId: string, percent: number): Promise<void> {
  const actor = await getActor();
  if (!actor) return;
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const status = clamped >= 90 ? "completed" : "started";
  await q(
    `INSERT INTO teaching_progress (profile_id, teaching_id, status, progress_percent, last_viewed_at, completed_at)
     VALUES ($1, $2, $3, $4, now(), CASE WHEN $3 = 'completed' THEN now() ELSE NULL END)
     ON CONFLICT (profile_id, teaching_id) DO UPDATE
       SET progress_percent = GREATEST(teaching_progress.progress_percent, EXCLUDED.progress_percent),
           status = CASE WHEN EXCLUDED.progress_percent >= 90 THEN 'completed' ELSE teaching_progress.status END,
           last_viewed_at = now(),
           completed_at = COALESCE(teaching_progress.completed_at,
                                   CASE WHEN EXCLUDED.progress_percent >= 90 THEN now() ELSE NULL END)`,
    [actor.id, teachingId, status, clamped],
  );
}

/** Begin (or resume) an attempt. Enforces time limit and attempt limit server-side. */
export async function startAttempt(
  _prev: AttemptState | null,
  formData: FormData,
): Promise<AttemptState> {
  try {
    const actor = await getActor();
    const quizId = String(formData.get("quizId") ?? "");
    if (!actor) {
      const slug = String(formData.get("slug") ?? "");
      redirect(`/login?next=${encodeURIComponent(`/academy/quiz/${slug}`)}`);
    }

    const quiz = await queryOne<{
      id: string;
      slug: string;
      is_published: boolean;
      time_limit_minutes: number | null;
      max_attempts: number | null;
      shuffle_questions: boolean;
    }>(
      `SELECT id, slug, is_published, time_limit_minutes, max_attempts, shuffle_questions
         FROM quizzes WHERE id = $1`,
      [quizId],
    );
    if (!quiz || !quiz.is_published) return { ok: false, message: "This assessment is not available." };

    const existing = await queryOne<{ id: string; deadline_at: string | null; status: string }>(
      `SELECT id, deadline_at, status FROM attempts
        WHERE profile_id = $1 AND quiz_id = $2 AND status = 'in_progress'
        ORDER BY started_at DESC LIMIT 1`,
      [actor.id, quiz.id],
    );
    if (existing) {
      if (existing.deadline_at && new Date(existing.deadline_at) < new Date()) {
        await q(
          "UPDATE attempts SET status = 'expired', submitted_at = now() WHERE id = $1",
          [existing.id],
        );
      } else {
        redirect(`/academy/attempt/${existing.id}`);
      }
    }

    if (quiz.max_attempts != null) {
      const used = await queryOne<{ count: number }>(
        "SELECT COUNT(*)::int AS count FROM attempts WHERE profile_id = $1 AND quiz_id = $2",
        [actor.id, quiz.id],
      );
      if ((used?.count ?? 0) >= quiz.max_attempts) {
        return {
          ok: false,
          message: `You have used all ${quiz.max_attempts} attempts for this assessment. Contact the Quiz Administrator if you need another.`,
        };
      }
    }

    const questions = await q<{ id: string }>(
      "SELECT id FROM questions WHERE quiz_id = $1 ORDER BY sort_order ASC",
      [quiz.id],
    );
    const order = quiz.shuffle_questions
      ? shuffleWithSeed(questions.map((question) => question.id), `${actor.id}:${quiz.id}`)
      : questions.map((question) => question.id);

    const deadline = quiz.time_limit_minutes
      ? new Date(Date.now() + quiz.time_limit_minutes * 60 * 1000).toISOString()
      : null;

    const attemptNoRow = await queryOne<{ next: number }>(
      "SELECT COALESCE(MAX(attempt_no), 0) + 1 AS next FROM attempts WHERE profile_id = $1 AND quiz_id = $2",
      [actor.id, quiz.id],
    );

    const rows = await q<{ id: string }>(
      `INSERT INTO attempts (profile_id, quiz_id, attempt_no, question_order, deadline_at, period, status)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, 'in_progress')
       RETURNING id`,
      [
        actor.id,
        quiz.id,
        attemptNoRow?.next ?? 1,
        JSON.stringify(order),
        deadline,
        periodKey(new Date()),
      ],
    );

    redirect(`/academy/attempt/${rows[0].id}`);
  } catch (error) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") throw error;
    // redirect() throws a special error that must propagate.
    if (typeof error === "object" && error && "digest" in error) throw error;
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/**
 * Submit an attempt. The browser sends question IDs and selected option IDs
 * only — never a score. Marking happens here, on the server.
 */
export async function submitAttempt(
  _prev: AttemptState | null,
  formData: FormData,
): Promise<AttemptState> {
  try {
    const actor = await getActor();
    if (!actor) return { ok: false, message: "Your session has ended. Please sign in again." };

    const attemptId = String(formData.get("attemptId") ?? "");
    const attempt = await queryOne<{
      id: string;
      profile_id: string;
      quiz_id: string;
      status: string;
      deadline_at: string | null;
      question_order: unknown;
    }>(
      `SELECT id, profile_id, quiz_id, status, deadline_at, question_order
         FROM attempts WHERE id = $1`,
      [attemptId],
    );

    if (!attempt || attempt.profile_id !== actor.id) {
      return { ok: false, message: "That attempt could not be found." };
    }
    if (attempt.status !== "in_progress") {
      redirect(`/academy/result/${attempt.id}`);
    }

    const expired = attempt.deadline_at ? new Date(attempt.deadline_at) < new Date() : false;

    const quiz = await queryOne<{ pass_mark: number }>(
      "SELECT pass_mark FROM quizzes WHERE id = $1",
      [attempt.quiz_id],
    );

    const questionRows = await q<{
      id: string;
      prompt: string;
      type: string;
      options: unknown;
      correct: unknown;
      explanation: string | null;
      points: number;
      sort_order: number;
    }>("SELECT id, prompt, type, options, correct, explanation, points, sort_order FROM questions WHERE quiz_id = $1", [
      attempt.quiz_id,
    ]);

    const questions: StoredQuestion[] = questionRows.map((row) => ({
      id: row.id,
      prompt: row.prompt,
      type: row.type as StoredQuestion["type"],
      options: parseOptions(row.options),
      correct: row.correct,
      explanation: row.explanation,
      points: row.points,
      sort_order: row.sort_order,
    }));

    const submitted: SubmittedAnswer[] = questions.map((question) => ({
      questionId: question.id,
      selected: formData.getAll(`q_${question.id}`).map(String),
    }));

    const result = markAttempt(questions, submitted, quiz?.pass_mark ?? 70);

    await q(
      `UPDATE attempts
          SET status = $2, submitted_at = now(), score_points = $3, score_possible = $4,
              score_percent = $5, passed = $6
        WHERE id = $1`,
      [
        attempt.id,
        expired ? "expired" : "submitted",
        result.totalPoints,
        result.possiblePoints,
        result.percent,
        result.passed,
      ],
    );

    for (const answer of result.answers) {
      await q(
        `INSERT INTO attempt_answers (attempt_id, question_id, selected, is_correct, points_awarded)
         VALUES ($1, $2, $3::jsonb, $4, $5)
         ON CONFLICT (attempt_id, question_id) DO UPDATE
           SET selected = EXCLUDED.selected, is_correct = EXCLUDED.is_correct,
               points_awarded = EXCLUDED.points_awarded`,
        [attempt.id, answer.questionId, JSON.stringify(answer.selected), answer.isCorrect, answer.pointsAwarded],
      );
    }

    // Recompute this month's scores so the leaderboard is immediately current.
    await rebuildMonthlyScores(periodKey(new Date())).catch((error) =>
      console.error("[academy] score rebuild failed", error),
    );

    await q(
      `INSERT INTO notifications (profile_id, kind, title, body, href)
       VALUES ($1, 'quiz', $2, $3, $4)`,
      [
        actor.id,
        result.passed ? "Assessment passed" : "Assessment complete",
        `You scored ${result.percent}% (${result.correctCount} of ${result.questionCount} correct). ${result.passed ? "Well done — keep going." : "Review the explanations and try again when you are ready."}`,
        `/academy/result/${attempt.id}`,
      ],
    );

    redirect(`/academy/result/${attempt.id}`);
  } catch (error) {
    if (typeof error === "object" && error && "digest" in error) throw error;
    return { ok: false, message: actionErrorMessage(error) };
  }
}
