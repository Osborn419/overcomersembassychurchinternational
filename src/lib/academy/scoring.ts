/**
 * Monthly scoring & recognition.
 *
 * Official all-time best score vs Monthly leaderboard rule:
 *   • Official all-time best score (`quiz_best_scores`): ALWAYS the participant's single
 *     highest score for each quiz across all months. Lower or equal subsequent attempts
 *     never reduce it, and individual attempts remain preserved permanently.
 *   • Monthly leaderboard (`monthly_scores` for period P):
 *       - First completion month of a quiz (no finalised attempt before period P):
 *           + participation points ONCE per quiz
 *           + score percentage (0–100) for the period's best attempt of that quiz
 *           + first-attempt pass bonus ONCE per quiz if attempt #1 passed
 *           + perfect bonus ONCE per quiz if period best is 100%
 *       - Cross-month retry (participant already has a finalised attempt before period P):
 *           + 0 extra participation points & 0 extra completed-quiz counts
 *           + 0 extra first-attempt pass bonus
 *           + improvement delta ONLY: max(0, periodBest - priorBest)
 *           + perfect bonus ONLY if reaching 100% for the first time (priorBest < 100)
 *           + If periodBest <= priorBest: 0 points, 0 quizzes, 0 perfect bonuses
 *     This prevents cross-month retries from inflating monthly or cumulative scores:
 *     the sum of points earned for a quiz across all months can never exceed the value
 *     of the participant's single official all-time best score.
 *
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

/**
 * Pure function: compute monthly scores from attempts in a period using best score
 * per quiz, optionally accounting for `priorBests` achieved strictly before the period
 * so cross-month retries never inflate monthly or cumulative scores.
 */
export function computeScores(
  attempts: AttemptRow[],
  rules: ScoringRules = DEFAULT_SCORING_RULES,
  priorBests: ReadonlyMap<string, number> = new Map(),
): ScoreRow[] {
  type QuizSummary = {
    quizId: string;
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
        quizId: attempt.quiz_id,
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

  const rows: ScoreRow[] = [];
  for (const [profileId, byQuiz] of byProfile.entries()) {
    let points = 0;
    let quizzesCompleted = 0;
    let perfectScores = 0;
    let bestPercent = 0;
    let firstCompletion: string | null = null;

    for (const item of byQuiz.values()) {
      const priorKey = `${profileId}::${item.quizId}`;
      const priorBest = priorBests.get(priorKey);

      if (priorBest === undefined) {
        // First period this participant attempted this quiz.
        quizzesCompleted += 1;
        bestPercent = Math.max(bestPercent, item.bestPercent);
        points += rules.participationPoints + item.bestPercent;
        if (item.firstAttemptPassed) points += rules.firstAttemptPassBonus;
        if (item.bestPercent === 100) {
          perfectScores += 1;
          points += rules.perfectBonus;
        }
        if (!firstCompletion || item.firstCompletion < firstCompletion) {
          firstCompletion = item.firstCompletion;
        }
      } else if (item.bestPercent > priorBest) {
        // Cross-month improvement: credit delta only (never duplicate participation,
        // quiz-completed count, or first-attempt pass bonus).
        points += item.bestPercent - priorBest;
        bestPercent = Math.max(bestPercent, item.bestPercent);
        if (item.bestPercent === 100 && priorBest < 100) {
          perfectScores += 1;
          points += rules.perfectBonus;
        }
        if (!firstCompletion || item.bestAchievedAt < firstCompletion) {
          firstCompletion = item.bestAchievedAt;
        }
      }
      // If item.bestPercent <= priorBest: equal or lower retry in a later period
      // earns 0 points, 0 completed quizzes, and 0 perfect bonuses.
    }

    if (points > 0 || quizzesCompleted > 0) {
      rows.push({
        profile_id: profileId,
        points,
        quizzes_completed: quizzesCompleted,
        perfect_scores: perfectScores,
        best_percent: bestPercent,
        first_completion: firstCompletion,
      });
    }
  }

  return rows;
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
  const [attempts, priorRows] = await Promise.all([
    q<AttemptRow>(
      `SELECT profile_id, quiz_id, attempt_no, score_percent, passed, submitted_at
         FROM attempts
        WHERE status IN ('submitted', 'expired')
          AND submitted_at >= $1
          AND submitted_at < $2
          AND score_percent IS NOT NULL`,
      [start, end],
    ),
    q<{ profile_id: string; quiz_id: string; best_percent: number }>(
      `SELECT profile_id, quiz_id, MAX(score_percent)::int AS best_percent
         FROM attempts
        WHERE status IN ('submitted', 'expired')
          AND submitted_at < $1
          AND score_percent IS NOT NULL
        GROUP BY profile_id, quiz_id`,
      [start],
    ),
  ]);

  const priorBests = new Map<string, number>();
  for (const row of priorRows) {
    priorBests.set(`${row.profile_id}::${row.quiz_id}`, Math.max(0, Math.min(100, Math.round(Number(row.best_percent) || 0))));
  }

  const rows = computeScores(attempts, rules, priorBests);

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
