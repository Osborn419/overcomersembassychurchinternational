"use server";

/**
 * Academy server actions: progress tracking, starting an attempt, submitting an
 * attempt (marked on the server) and reading results.
 */
import { redirect } from "next/navigation";
import { q, queryOne, transaction } from "@/lib/db";
import { getActor } from "@/lib/auth/session";
import { actionErrorMessage } from "@/lib/auth/guards";
import { markAttempt, shuffleWithSeed, type StoredQuestion, type SubmittedAnswer } from "./marking";
import { periodKey } from "./periods";
import { rebuildMonthlyScores } from "./scoring";
import { recomputeQuizBestScore, type OfficialBestRecord } from "./best-scores";
import { questionsForAttempt } from "./questions";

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

/** Begin (or resume) an attempt. Enforces time limit and attempt limit atomically server-side. */
export async function startAttempt(
  _prev: AttemptState | null,
  formData: FormData,
): Promise<AttemptState> {
  try {
    const actor = await getActor();
    const quizId = String(formData.get("quizId") ?? "");
    if (!actor) {
      const slug = String(formData.get("slug") ?? "");
      redirect(`/login?next=${encodeURIComponent(`/academy/${slug}`)}`);
    }

    const outcome = await transaction(async (tx) => {
      // Serialise simultaneous startAttempt calls for this participant so attempt
      // limits and attempt_no sequences cannot race.
      await tx.query("SELECT id FROM profiles WHERE id = $1 FOR UPDATE", [actor.id]);

      const quizRows = await tx.query<{
        id: string;
        slug: string;
        is_published: boolean;
        time_limit_minutes: number | null;
        max_attempts: number | null;
        shuffle_questions: boolean;
        teaching_is_published: boolean;
        teaching_content_status: string;
        quiz_content_status: string;
      }>(
        `SELECT qz.id, qz.slug, qz.is_published, qz.time_limit_minutes, qz.max_attempts,
                qz.shuffle_questions, qz.content_status AS quiz_content_status,
                t.is_published AS teaching_is_published,
                t.content_status AS teaching_content_status
           FROM quizzes qz
           JOIN teachings t ON t.id = qz.teaching_id
          WHERE qz.id = $1`,
        [quizId],
      );
      const quiz = quizRows[0];
      if (
        !quiz ||
        !quiz.is_published ||
        quiz.quiz_content_status !== "verified" ||
        !quiz.teaching_is_published ||
        quiz.teaching_content_status !== "verified"
      ) {
        return { kind: "error" as const, message: "This assessment is not available." };
      }

      const existingRows = await tx.query<{ id: string; deadline_at: string | null; status: string }>(
        `SELECT id, deadline_at, status FROM attempts
          WHERE profile_id = $1 AND quiz_id = $2 AND status = 'in_progress'
          ORDER BY started_at DESC LIMIT 1`,
        [actor.id, quiz.id],
      );
      const existing = existingRows[0];
      if (existing) {
        if (existing.deadline_at && new Date(existing.deadline_at) < new Date()) {
          await tx.query(
            "UPDATE attempts SET status = 'expired', submitted_at = now() WHERE id = $1",
            [existing.id],
          );
        } else {
          return { kind: "redirect" as const, attemptId: existing.id };
        }
      }

      if (quiz.max_attempts != null) {
        const usedRows = await tx.query<{ count: number }>(
          "SELECT COUNT(*)::int AS count FROM attempts WHERE profile_id = $1 AND quiz_id = $2",
          [actor.id, quiz.id],
        );
        if ((usedRows[0]?.count ?? 0) >= quiz.max_attempts) {
          return {
            kind: "error" as const,
            message: `You have used all ${quiz.max_attempts} attempts for this assessment. Contact the Quiz Administrator if you need another.`,
          };
        }
      }

      const questions = await tx.query<{ id: string }>(
        "SELECT id FROM questions WHERE quiz_id = $1 AND review_status = 'approved' ORDER BY sort_order ASC",
        [quiz.id],
      );
      if (questions.length === 0) {
        return { kind: "error" as const, message: "This assessment is not available." };
      }
      const order = quiz.shuffle_questions
        ? shuffleWithSeed(questions.map((question) => question.id), `${actor.id}:${quiz.id}`)
        : questions.map((question) => question.id);

      const deadline = quiz.time_limit_minutes
        ? new Date(Date.now() + quiz.time_limit_minutes * 60 * 1000).toISOString()
        : null;

      const attemptNoRows = await tx.query<{ next: number }>(
        "SELECT COALESCE(MAX(attempt_no), 0) + 1 AS next FROM attempts WHERE profile_id = $1 AND quiz_id = $2",
        [actor.id, quiz.id],
      );

      const rows = await tx.query<{ id: string }>(
        `INSERT INTO attempts (profile_id, quiz_id, attempt_no, question_order, deadline_at, period, status)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, 'in_progress')
         RETURNING id`,
        [
          actor.id,
          quiz.id,
          attemptNoRows[0]?.next ?? 1,
          JSON.stringify(order),
          deadline,
          periodKey(new Date()),
        ],
      );

      return { kind: "redirect" as const, attemptId: rows[0]!.id };
    });

    if (outcome.kind === "error") {
      return { ok: false, message: outcome.message };
    }
    redirect(`/academy/attempt/${outcome.attemptId}`);
  } catch (error) {
    if (error instanceof Error && error.message === "NEXT_REDIRECT") throw error;
    // redirect() throws a special error that must propagate.
    if (typeof error === "object" && error && "digest" in error) throw error;
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/**
 * Submit an attempt. The browser sends question IDs and selected option IDs
 * only — never a score. Marking, attempt finalisation, and authoritative
 * best-score recording all happen atomically inside a server transaction.
 */
export async function submitAttempt(
  _prev: AttemptState | null,
  formData: FormData,
): Promise<AttemptState> {
  try {
    const actor = await getActor();
    if (!actor) return { ok: false, message: "Your session has ended. Please sign in again." };

    const attemptId = String(formData.get("attemptId") ?? "");

    const outcome = await transaction(async (tx) => {
      // Lock the attempt row so duplicate/simultaneous submissions cannot mark
      // or count the same attempt twice.
      const attemptRows = await tx.query<{
        id: string;
        profile_id: string;
        quiz_id: string;
        status: string;
        period: string | null;
        deadline_at: string | null;
        question_order: unknown;
      }>(
        `SELECT id, profile_id, quiz_id, status, period, deadline_at, question_order
           FROM attempts WHERE id = $1 FOR UPDATE`,
        [attemptId],
      );
      const attempt = attemptRows[0];

      if (!attempt || attempt.profile_id !== actor.id) {
        return { kind: "error" as const, message: "That attempt could not be found." };
      }
      if (attempt.status !== "in_progress") {
        return { kind: "already_done" as const, attemptId: attempt.id };
      }

      const expired = attempt.deadline_at ? new Date(attempt.deadline_at) < new Date() : false;

      const quizRows = await tx.query<{
        pass_mark: number;
        is_published: boolean;
        teaching_is_published: boolean;
        teaching_content_status: string;
        quiz_content_status: string;
      }>(
        `SELECT qz.pass_mark, qz.is_published, qz.content_status AS quiz_content_status,
                t.is_published AS teaching_is_published,
                t.content_status AS teaching_content_status
           FROM quizzes qz JOIN teachings t ON t.id = qz.teaching_id
          WHERE qz.id = $1`,
        [attempt.quiz_id],
      );
      const quiz = quizRows[0];
      if (
        !quiz ||
        !quiz.is_published ||
        quiz.quiz_content_status !== "verified" ||
        !quiz.teaching_is_published ||
        quiz.teaching_content_status !== "verified"
      ) {
        return { kind: "error" as const, message: "This assessment is not available. No score was recorded." };
      }

      const questionRows = await tx.query<{
        id: string;
        prompt: string;
        type: string;
        options: unknown;
        correct: unknown;
        explanation: string | null;
        points: number;
        sort_order: number;
      }>(
        `SELECT id, prompt, type, options, correct, explanation, points, sort_order
           FROM questions
          WHERE quiz_id = $1 AND review_status = 'approved'`,
        [attempt.quiz_id],
      );

      const approvedQuestions: StoredQuestion[] = questionRows.map((row) => ({
        id: row.id,
        prompt: row.prompt,
        type: row.type as StoredQuestion["type"],
        options: parseOptions(row.options),
        correct: row.correct,
        explanation: row.explanation,
        points: row.points,
        sort_order: row.sort_order,
      }));
      const questions = questionsForAttempt(approvedQuestions, attempt.question_order);
      if (!questions || questions.length === 0) {
        return {
          kind: "error" as const,
          message: "The assessment questions have changed. No score was recorded; please contact the Quiz Administrator.",
        };
      }

      const submitted: SubmittedAnswer[] = questions.map((question) => ({
        questionId: question.id,
        selected: formData.getAll(`q_${question.id}`).map(String),
      }));

      const result = markAttempt(questions, submitted, quiz.pass_mark);
      const period = attempt.period ?? periodKey(new Date());

      await tx.query(
        `UPDATE attempts
            SET status = $2, submitted_at = now(), score_points = $3, score_possible = $4,
                score_percent = $5, passed = $6, period = $7
          WHERE id = $1`,
        [
          attempt.id,
          expired ? "expired" : "submitted",
          result.totalPoints,
          result.possiblePoints,
          result.percent,
          result.passed,
          period,
        ],
      );

      for (const answer of result.answers) {
        await tx.query(
          `INSERT INTO attempt_answers (attempt_id, question_id, selected, is_correct, points_awarded)
           VALUES ($1, $2, $3::jsonb, $4, $5)
           ON CONFLICT (attempt_id, question_id) DO UPDATE
             SET selected = EXCLUDED.selected, is_correct = EXCLUDED.is_correct,
                 points_awarded = EXCLUDED.points_awarded`,
          [attempt.id, answer.questionId, JSON.stringify(answer.selected), answer.isCorrect, answer.pointsAwarded],
        );
      }

      // Authoritative best-score update inside the same transaction.
      // Preserves all historical attempts and never lowers an existing best score.
      const officialBest: OfficialBestRecord | null = await recomputeQuizBestScore(
        tx,
        actor.id,
        attempt.quiz_id,
      );

      return {
        kind: "marked" as const,
        attemptId: attempt.id,
        period,
        result,
        officialBest,
      };
    });

    if (outcome.kind === "error") {
      return { ok: false, message: outcome.message };
    }
    if (outcome.kind === "already_done") {
      redirect(`/academy/result/${outcome.attemptId}`);
    }

    // Recompute this period's leaderboard scores using the best-score-per-quiz rule.
    await rebuildMonthlyScores(outcome.period).catch((error) =>
      console.error("[academy] score rebuild failed", error),
    );

    const bestNote = outcome.officialBest
      ? outcome.officialBest.best_attempt_id === outcome.attemptId
        ? `Your official recorded best score is now ${outcome.officialBest.best_score_percent}%.`
        : `Your official recorded best score remains ${outcome.officialBest.best_score_percent}%.`
      : "";

    await q(
      `INSERT INTO notifications (profile_id, kind, title, body, href)
       VALUES ($1, 'quiz', $2, $3, $4)`,
      [
        actor.id,
        outcome.result.passed ? "Assessment passed" : "Assessment complete",
        `You scored ${outcome.result.percent}% (${outcome.result.correctCount} of ${outcome.result.questionCount} correct). ${bestNote} ${outcome.result.passed ? "Well done — keep going." : "Review the explanations and try again when you are ready."}`,
        `/academy/result/${outcome.attemptId}`,
      ],
    );

    redirect(`/academy/result/${outcome.attemptId}`);
  } catch (error) {
    if (typeof error === "object" && error && "digest" in error) throw error;
    return { ok: false, message: actionErrorMessage(error) };
  }
}
