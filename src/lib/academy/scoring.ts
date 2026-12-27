/**
 * Monthly scoring & recognition.
 *
 * Core best-score rule (each participant counted ONCE per quiz):
 *   • Participation points ONCE per distinct quiz completed in the period (retries
 *     never add extra participation points)
 *   • + score percentage (0–100) for the participant's BEST attempt of each quiz
 *   • + first-attempt pass bonus ONCE per quiz if attempt #1 passed
 *   • + perfect bonus ONCE per quiz whose best score is 100% (retries never stack
 *     duplicate perfect bonuses)
 * Scores are rebuilt from `attempts` — never incremented blindly — so re-running
 * scoring is always safe and idempotent. Historical attempts remain intact.
 *
 * Ranking tie-handling rule (documented and deterministic):
 *   1. Higher total `points`
 *   2. More distinct quizzes with a 100% best score (`perfect_scores`)
 *   3. Higher highest single-quiz best percentage (`best_percent`)
 *   4. Earlier achievement timestamp (`first_completion`)
 *   5. Deterministic `profile_id` ascending
 */
import { q, transaction } from "@/lib/db";
import { periodKey, periodBounds, periodLabel, DEFAULT_PERIOD_TIMEZONE } from "./periods";

export interface ScoringRules {
  participationPoints: number;
  perfectBonus: number;
  firstAttemptPassBonus: number;
  timezone: string;
}

export const DEFAULT_SCORING_RULES: ScoringRules = {
  participationPoints: 10,
  perfectBonus: 50,
  firstAttemptPassBonus: 20,
  timezone: DEFAULT_PERIOD_TIMEZONE,
};

export interface ScoreRow {
  profile_id: string;
  points: number;
  quizzes_completed: number;
  perfect_scores: number;
  best_percent: number;
  first_completion: string | null;
}

interface AttemptRow {
  profile_id: string;
  quiz_id: string;
  attempt_no: number;
  score_percent: number;
  passed: boolean;
  submitted_at: string;
}

/** Pure function: compute scores from attempts using best score per quiz. Unit-testable without a DB. */
export function computeScores(
  attempts: AttemptRow[],
  rules: ScoringRules = DEFAULT_SCORING_RULES,
): ScoreRow[] {
  type QuizSummary = {
    bestPercent: number;
    bestAchievedAt: string;
    firstAttemptPassed: boolean;
    firstCompletion: string;
  };

  const byProfile = new Map<string, Map<string, QuizSummary>>();

  for (const attempt of attempts) {
    const percent = Math.max(0, Math.min(100, Math.round(Number(attempt.score_percent) || 0)));
    const submittedAt = String(attempt.submitted_at ?? "9999-12-31T23:59:59.999Z");
    const byQuiz = byProfile.get(attempt.profile_id) ?? new Map<string, QuizSummary>();
    const existing = byQuiz.get(attempt.quiz_id);

    if (!existing) {
      byQuiz.set(attempt.quiz_id, {
        bestPercent: percent,
        bestAchievedAt: submittedAt,
        firstAttemptPassed: attempt.attempt_no === 1 && Boolean(attempt.passed),
        firstCompletion: submittedAt,
      });
    } else {
      if (
        percent > existing.bestPercent ||
        (percent === existing.bestPercent && submittedAt < existing.bestAchievedAt)
      ) {
        existing.bestPercent = percent;
        existing.bestAchievedAt = submittedAt;
      }
      if (attempt.attempt_no === 1 && Boolean(attempt.passed)) {
        existing.firstAttemptPassed = true;
      }
      if (submittedAt < existing.firstCompletion) {
        existing.firstCompletion = submittedAt;
      }
    }

    byProfile.set(attempt.profile_id, byQuiz);
  }

  return [...byProfile.entries()].map(([profileId, byQuiz]) => {
    const summaries = [...byQuiz.values()];
    const quizzesCompleted = summaries.length;
    const bestPercent = quizzesCompleted
      ? Math.max(...summaries.map((item) => item.bestPercent))
      : 0;
    const perfectScores = summaries.filter((item) => item.bestPercent === 100).length;
    const quizScorePoints = summaries.reduce((sum, item) => sum + item.bestPercent, 0);
    const firstPassBonuses =
      summaries.filter((item) => item.firstAttemptPassed).length * rules.firstAttemptPassBonus;
    const participationPoints = quizzesCompleted * rules.participationPoints;
    const perfectBonuses = perfectScores * rules.perfectBonus;

    // Earliest timestamp among the participant's best-score achievements (deterministic tie-break).
    const firstCompletion = summaries.reduce<string | null>(
      (earliest, item) =>
        !earliest || item.firstCompletion < earliest ? item.firstCompletion : earliest,
      null,
    );

    return {
      profile_id: profileId,
      points: participationPoints + quizScorePoints + perfectBonuses + firstPassBonuses,
      quizzes_completed: quizzesCompleted,
      perfect_scores: perfectScores,
      best_percent: bestPercent,
      first_completion: firstCompletion,
    };
  });
}

export function rankScores(rows: ScoreRow[]): (ScoreRow & { rank: number })[] {
  const sorted = [...rows].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.perfect_scores !== a.perfect_scores) return b.perfect_scores - a.perfect_scores;
    if (b.best_percent !== a.best_percent) return b.best_percent - a.best_percent;
    const timeCmp = String(a.first_completion ?? "9999").localeCompare(
      String(b.first_completion ?? "9999"),
    );
    if (timeCmp !== 0) return timeCmp;
    return a.profile_id.localeCompare(b.profile_id);
  });
  return sorted.map((row, index) => ({ ...row, rank: index + 1 }));
}

export async function loadScoringRules(): Promise<ScoringRules> {
  try {
    const rows = await q<{ value: Partial<ScoringRules> }>(
      "SELECT value FROM settings WHERE key = 'scoring.rules' LIMIT 1",
    );
    const stored = rows[0]?.value ?? {};
    return { ...DEFAULT_SCORING_RULES, ...stored };
  } catch {
    return DEFAULT_SCORING_RULES;
  }
}

/**
 * Rebuild `monthly_scores` for a period from submitted/expired marked attempts.
 * Counts each participant ONCE per quiz using only their best score for that quiz.
 * Executed atomically inside a transaction so concurrent rebuilds never expose an
 * empty leaderboard.
 */
export async function rebuildMonthlyScores(
  period = periodKey(new Date()),
  rulesOverride?: ScoringRules,
): Promise<{ period: string; members: number; rows: ScoreRow[] }> {
  const rules = rulesOverride ?? (await loadScoringRules());
  const { start, end } = periodBounds(period, rules.timezone);
  const attempts = await q<AttemptRow>(
    `SELECT profile_id, quiz_id, attempt_no, score_percent, passed, submitted_at
       FROM attempts
      WHERE status IN ('submitted', 'expired')
        AND submitted_at >= $1
        AND submitted_at < $2
        AND score_percent IS NOT NULL`,
    [start, end],
  );

  const rows = computeScores(attempts, rules);

  await transaction(async (tx) => {
    await tx.query("DELETE FROM monthly_scores WHERE period = $1", [period]);
    for (const row of rows) {
      await tx.query(
        `INSERT INTO monthly_scores
           (period, profile_id, points, quizzes_completed, perfect_scores, best_percent, computed_at)
         VALUES ($1, $2, $3, $4, $5, $6, now())`,
        [period, row.profile_id, row.points, row.quizzes_completed, row.perfect_scores, row.best_percent],
      );
    }
  });

  return { period, members: rows.length, rows };
}

export interface LeaderboardEntry {
  rank: number;
  profileId: string | null;
  displayName: string;
  points: number;
  quizzesCompleted: number;
  perfectScores: number;
  bestPercent: number;
  isYou?: boolean;
  anonymous?: boolean;
}

export interface LeaderboardOptions {
  /** When false, members without consent appear as "A member of the Embassy". */
  includeAnonymous?: boolean;
  viewerId?: string;
  limit?: number;
}

/**
 * Public leaderboard. Respects consent: a member who has not opted in keeps
 * their place in the ranking but is anonymised — never silently dropped, and
 * never exposing their real name.
 */
export async function getLeaderboard(
  period = periodKey(new Date()),
  options: LeaderboardOptions = {},
): Promise<LeaderboardEntry[]> {
  const rows = await q<{
    profile_id: string;
    points: number;
    quizzes_completed: number;
    perfect_scores: number;
    best_percent: number;
    full_name: string;
    display_name: string | null;
    leaderboard_consent: boolean;
    status: string;
    first_completion: string | null;
  }>(
    `SELECT ms.profile_id, ms.points, ms.quizzes_completed, ms.perfect_scores, ms.best_percent,
            p.full_name, p.display_name, p.leaderboard_consent, p.status,
            MIN(a.submitted_at) AS first_completion
       FROM monthly_scores ms
       JOIN profiles p ON p.id = ms.profile_id
       LEFT JOIN attempts a
         ON a.profile_id = ms.profile_id
        AND a.status IN ('submitted', 'expired')
        AND a.score_percent IS NOT NULL
        AND a.period = $2
      WHERE ms.period = $1 AND p.status = 'active'
      GROUP BY ms.profile_id, ms.points, ms.quizzes_completed, ms.perfect_scores,
               ms.best_percent, p.full_name, p.display_name, p.leaderboard_consent, p.status
      ORDER BY ms.points DESC, ms.perfect_scores DESC, ms.best_percent DESC,
               first_completion ASC NULLS LAST, ms.profile_id ASC`,
    [period, period],
  );

  const ranked = rankScores(
    rows.map((row) => ({
      profile_id: row.profile_id,
      points: row.points,
      quizzes_completed: row.quizzes_completed,
      perfect_scores: row.perfect_scores,
      best_percent: row.best_percent,
      first_completion: row.first_completion,
    })),
  );

  const nameById = new Map(rows.map((row) => [row.profile_id, row]));
  const entries: LeaderboardEntry[] = ranked.map((row) => {
    const profile = nameById.get(row.profile_id);
    const isYou = Boolean(options.viewerId && options.viewerId === row.profile_id);
    const consented = Boolean(profile?.leaderboard_consent);
    const displayName = consented
      ? profile?.display_name?.trim() || shortName(profile?.full_name ?? "Member")
      : isYou
        ? "You (private)"
        : "A member of the Embassy";
    return {
      rank: row.rank,
      profileId: consented || isYou ? row.profile_id : null,
      displayName,
      points: row.points,
      quizzesCompleted: row.quizzes_completed,
      perfectScores: row.perfect_scores,
      bestPercent: row.best_percent,
      isYou,
      anonymous: !consented,
    };
  });

  return options.limit ? entries.slice(0, options.limit) : entries;
}

export function shortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Member";
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

export interface RecognitionCycle {
  period: string;
  status: "collecting" | "pending_approval" | "approved" | "published";
  winners: {
    first?: string;
    second?: string;
    third?: string;
    points: Record<string, number>;
  } | null;
  announcement: string | null;
  publishedAt: string | null;
}

export function describeCycleStatus(status: RecognitionCycle["status"]): string {
  switch (status) {
    case "collecting":
      return "Collecting results — scores are still building for this month.";
    case "pending_approval":
      return "Rankings prepared. Awaiting approval by the Head Pastor.";
    case "approved":
      return "Winners approved. Announcement scheduled.";
    case "published":
      return "Published — official monthly recognition announcement is live.";
    default:
      return status;
  }
}

export function monthSummaryLine(period: string): string {
  return `Learning participation for ${periodLabel(period)}`;
}
