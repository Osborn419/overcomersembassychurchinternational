/**
 * Authoritative Best-Score Recording for the Teaching Academy.
 *
 * Core rule:
 *   When a participant attempts the same quiz multiple times, ONLY their highest
 *   score counts as their official recorded score. Scores from multiple attempts
 *   of the same quiz are NEVER added together, and a lower subsequent score NEVER
 *   reduces an existing best score.
 *
 * Historical attempts:
 *   Every individual attempt row in `attempts` is preserved permanently for
 *   history and audit purposes. `quiz_best_scores` stores exactly one official
 *   record per (profile_id, quiz_id), with `attempt_count` tracked separately.
 *
 * Tie-handling rule (consistent across best-score updates and rankings):
 *   1. Higher `best_score_percent` wins.
 *   2. Equal `best_score_percent`: earlier `best_achieved_at` wins (first to reach
 *      that score keeps the record; a later equal score does not overwrite it).
 *   3. Equal timestamp: deterministic `profile_id` (or `attempt_no` / `id`) ascending.
 */
import { q, queryOne, type Queryable } from "@/lib/db";

export interface FinalisedAttemptLike {
  id: string;
  profile_id: string;
  quiz_id: string;
  attempt_no: number;
  score_points: number | null;
  score_possible: number | null;
  score_percent: number | null;
  passed: boolean | null;
  submitted_at: string | null;
  created_at?: string | null;
  status?: string;
}

export interface OfficialBestRecord {
  profile_id: string;
  quiz_id: string;
  best_attempt_id: string;
  best_score_points: number;
  best_score_possible: number;
  best_score_percent: number;
  passed: boolean;
  best_achieved_at: string;
  attempt_count: number;
  first_attempt_passed: boolean;
  first_completed_at: string;
}

function clampPercent(value: number | null | undefined): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.min(100, Math.max(0, Math.round(num)));
}

function nonNegativeInt(value: number | null | undefined): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.round(num));
}

function timestampOf(attempt: FinalisedAttemptLike): string {
  return attempt.submitted_at ?? attempt.created_at ?? "9999-12-31T23:59:59.999Z";
}

function isFinalised(attempt: FinalisedAttemptLike): boolean {
  if (attempt.score_percent === null || attempt.score_percent === undefined) return false;
  if (!attempt.status) return true;
  return attempt.status === "submitted" || attempt.status === "expired";
}

/**
 * Pure rule: should a new attempt replace the current official best score?
 * Returns true ONLY when the new attempt achieves a strictly higher score.
 * Equal or lower scores never overwrite the existing best score or timestamp.
 */
export function shouldReplaceBest(
  current: Pick<OfficialBestRecord, "best_score_percent"> | null | undefined,
  candidatePercent: number,
): boolean {
  if (!current) return true;
  return clampPercent(candidatePercent) > clampPercent(current.best_score_percent);
}

/**
 * Pure function: compute the single official best-score record for each
 * (profile_id, quiz_id) pair from raw attempt rows.
 *
 * Never sums attempts of the same quiz. Preserves separate `attempt_count`.
 * Ties on equal score keep the earliest achieved attempt.
 */
export function computeOfficialBestByQuiz(
  attempts: FinalisedAttemptLike[],
): OfficialBestRecord[] {
  const groups = new Map<string, FinalisedAttemptLike[]>();
  for (const attempt of attempts) {
    if (!isFinalised(attempt)) continue;
    const key = `${attempt.profile_id}::${attempt.quiz_id}`;
    const list = groups.get(key) ?? [];
    list.push(attempt);
    groups.set(key, list);
  }

  const results: OfficialBestRecord[] = [];
  for (const group of groups.values()) {
    const byAttemptOrder = [...group].sort((a, b) => {
      if (a.attempt_no !== b.attempt_no) return a.attempt_no - b.attempt_no;
      const timeCmp = timestampOf(a).localeCompare(timestampOf(b));
      if (timeCmp !== 0) return timeCmp;
      return a.id.localeCompare(b.id);
    });

    const byBestOrder = [...group].sort((a, b) => {
      const scoreDiff = clampPercent(b.score_percent) - clampPercent(a.score_percent);
      if (scoreDiff !== 0) return scoreDiff;
      const timeCmp = timestampOf(a).localeCompare(timestampOf(b));
      if (timeCmp !== 0) return timeCmp;
      if (a.attempt_no !== b.attempt_no) return a.attempt_no - b.attempt_no;
      return a.id.localeCompare(b.id);
    });

    const best = byBestOrder[0]!;
    const first = byAttemptOrder[0]!;
    const firstCompletedAt = group.reduce(
      (earliest, attempt) =>
        timestampOf(attempt) < earliest ? timestampOf(attempt) : earliest,
      timestampOf(group[0]!),
    );

    results.push({
      profile_id: best.profile_id,
      quiz_id: best.quiz_id,
      best_attempt_id: best.id,
      best_score_points: nonNegativeInt(best.score_points),
      best_score_possible: nonNegativeInt(best.score_possible),
      best_score_percent: clampPercent(best.score_percent),
      passed: group.some((attempt) => Boolean(attempt.passed)),
      best_achieved_at: timestampOf(best),
      attempt_count: group.length,
      first_attempt_passed: Boolean(first.passed),
      first_completed_at: firstCompletedAt,
    });
  }

  return results;
}

/**
 * Pure tie-handling helper for single-quiz best-score rankings.
 * Each participant must appear at most once per quiz.
 *
 * Tie-break rule:
 *   1. Higher `best_score_percent`
 *   2. Earlier `best_achieved_at`
 *   3. `profile_id` ascending (deterministic)
 */
export function rankBestScores<
  T extends Pick<OfficialBestRecord, "profile_id" | "best_score_percent" | "best_achieved_at">,
>(rows: T[]): (T & { rank: number })[] {
  // Deduplicate defensively by profile_id keeping the best record per the rule.
  const bestByProfile = new Map<string, T>();
  for (const row of rows) {
    const existing = bestByProfile.get(row.profile_id);
    if (!existing) {
      bestByProfile.set(row.profile_id, row);
      continue;
    }
    const diff = clampPercent(row.best_score_percent) - clampPercent(existing.best_score_percent);
    if (
      diff > 0 ||
      (diff === 0 && String(row.best_achieved_at).localeCompare(String(existing.best_achieved_at)) < 0)
    ) {
      bestByProfile.set(row.profile_id, row);
    }
  }

  const sorted = [...bestByProfile.values()].sort((a, b) => {
    const scoreDiff = clampPercent(b.best_score_percent) - clampPercent(a.best_score_percent);
    if (scoreDiff !== 0) return scoreDiff;
    const timeCmp = String(a.best_achieved_at).localeCompare(String(b.best_achieved_at));
    if (timeCmp !== 0) return timeCmp;
    return a.profile_id.localeCompare(b.profile_id);
  });

  return sorted.map((row, index) => ({ ...row, rank: index + 1 }));
}

/**
 * Evaluate completion, achievement or certificate threshold strictly against the
 * participant's official best score — never against the sum of retries or a
 * lower subsequent attempt.
 */
export function qualifiesForThreshold(
  best: Pick<OfficialBestRecord, "best_score_percent" | "passed"> | null | undefined,
  requiredPercent: number,
): boolean {
  if (!best) return false;
  return clampPercent(best.best_score_percent) >= clampPercent(requiredPercent);
}

/**
 * Transactionally recompute and upsert the single authoritative
 * `quiz_best_scores` row for (profileId, quizId) from preserved `attempts`.
 *
 * Locking the participant's `profiles` row serialises simultaneous submissions
 * for the same learner on both PostgreSQL and PGlite so concurrent attempts can
 * never race, regress a best score, or miscount attempts.
 */
export async function recomputeQuizBestScore(
  tx: Queryable,
  profileId: string,
  quizId: string,
): Promise<OfficialBestRecord | null> {
  await tx.query("SELECT id FROM profiles WHERE id = $1 FOR UPDATE", [profileId]);

  const attempts = await tx.query<FinalisedAttemptLike>(
    `SELECT id, profile_id, quiz_id, attempt_no, score_points, score_possible,
            score_percent, passed, submitted_at, created_at, status
       FROM attempts
      WHERE profile_id = $1
        AND quiz_id = $2
        AND status IN ('submitted', 'expired')
        AND score_percent IS NOT NULL`,
    [profileId, quizId],
  );

  const [best] = computeOfficialBestByQuiz(attempts);
  if (!best) {
    return null;
  }

  await tx.query(
    `INSERT INTO quiz_best_scores (
       profile_id, quiz_id, best_attempt_id,
       best_score_points, best_score_possible, best_score_percent,
       passed, best_achieved_at, attempt_count,
       first_attempt_passed, first_completed_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
     ON CONFLICT (profile_id, quiz_id) DO UPDATE SET
       best_attempt_id = CASE
         WHEN EXCLUDED.best_score_percent > quiz_best_scores.best_score_percent THEN EXCLUDED.best_attempt_id
         WHEN EXCLUDED.best_score_percent = quiz_best_scores.best_score_percent
              AND EXCLUDED.best_achieved_at < quiz_best_scores.best_achieved_at THEN EXCLUDED.best_attempt_id
         ELSE quiz_best_scores.best_attempt_id
       END,
       best_score_points = CASE
         WHEN EXCLUDED.best_score_percent > quiz_best_scores.best_score_percent THEN EXCLUDED.best_score_points
         WHEN EXCLUDED.best_score_percent = quiz_best_scores.best_score_percent
              AND EXCLUDED.best_achieved_at < quiz_best_scores.best_achieved_at THEN EXCLUDED.best_score_points
         ELSE quiz_best_scores.best_score_points
       END,
       best_score_possible = CASE
         WHEN EXCLUDED.best_score_percent > quiz_best_scores.best_score_percent THEN EXCLUDED.best_score_possible
         WHEN EXCLUDED.best_score_percent = quiz_best_scores.best_score_percent
              AND EXCLUDED.best_achieved_at < quiz_best_scores.best_achieved_at THEN EXCLUDED.best_score_possible
         ELSE quiz_best_scores.best_score_possible
       END,
       best_score_percent = GREATEST(quiz_best_scores.best_score_percent, EXCLUDED.best_score_percent),
       passed = quiz_best_scores.passed OR EXCLUDED.passed,
       best_achieved_at = CASE
         WHEN EXCLUDED.best_score_percent > quiz_best_scores.best_score_percent THEN EXCLUDED.best_achieved_at
         WHEN EXCLUDED.best_score_percent = quiz_best_scores.best_score_percent THEN LEAST(quiz_best_scores.best_achieved_at, EXCLUDED.best_achieved_at)
         ELSE quiz_best_scores.best_achieved_at
       END,
       attempt_count = EXCLUDED.attempt_count,
       first_attempt_passed = EXCLUDED.first_attempt_passed,
       first_completed_at = LEAST(quiz_best_scores.first_completed_at, EXCLUDED.first_completed_at),
       updated_at = now()`,
    [
      best.profile_id,
      best.quiz_id,
      best.best_attempt_id,
      best.best_score_points,
      best.best_score_possible,
      best.best_score_percent,
      best.passed,
      best.best_achieved_at,
      best.attempt_count,
      best.first_attempt_passed,
      best.first_completed_at,
    ],
  );

  return best;
}

export async function getQuizBestScore(
  profileId: string,
  quizId: string,
): Promise<OfficialBestRecord | null> {
  return queryOne<OfficialBestRecord>(
    `SELECT profile_id, quiz_id, best_attempt_id,
            best_score_points, best_score_possible, best_score_percent,
            passed, best_achieved_at, attempt_count,
            first_attempt_passed, first_completed_at
       FROM quiz_best_scores
      WHERE profile_id = $1 AND quiz_id = $2`,
    [profileId, quizId],
  );
}

export async function getParticipantBestScores(
  profileId: string,
): Promise<OfficialBestRecord[]> {
  return q<OfficialBestRecord>(
    `SELECT profile_id, quiz_id, best_attempt_id,
            best_score_points, best_score_possible, best_score_percent,
            passed, best_achieved_at, attempt_count,
            first_attempt_passed, first_completed_at
       FROM quiz_best_scores
      WHERE profile_id = $1`,
    [profileId],
  );
}
