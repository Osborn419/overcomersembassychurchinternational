/**
 * Monthly scoring & recognition.
 *
 * Rules (church-configurable via Settings):
 *   • 10 participation points for every completed quiz attempt
 *   • + score percentage (0–100) for the best attempt of each quiz in the period
 *   • + 20 bonus points for a passing first attempt
 *   • + 50 bonus points for a perfect score
 * Scores are rebuilt from `attempts` — never incremented blindly — so re-running
 * scoring is always safe and idempotent.
 *
 * Ranking ties are broken by: more perfect scores → higher best percentage →
 * earlier first completion in the period (rewards promptness fairly).
 */
import { q } from "@/lib/db";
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

/** Pure function: compute scores from attempts. Unit-testable without a DB. */
export function computeScores(
  attempts: AttemptRow[],
  rules: ScoringRules = DEFAULT_SCORING_RULES,
): ScoreRow[] {
  const byProfile = new Map<
    string,
    {
      points: number;
      bestByQuiz: Map<string, number>;
      perfect: number;
      firstCompletion: string | null;
      attempts: number;
    }
  >();

  for (const attempt of attempts) {
    const entry =
      byProfile.get(attempt.profile_id) ??
      {
        points: 0,
        bestByQuiz: new Map<string, number>(),
        perfect: 0,
        firstCompletion: null,
        attempts: 0,
      };

    entry.points += rules.participationPoints;
    entry.attempts += 1;
    const percent = Math.max(0, Math.min(100, Number(attempt.score_percent) || 0));
    const previousBest = entry.bestByQuiz.get(attempt.quiz_id) ?? -1;
    if (percent > previousBest) entry.bestByQuiz.set(attempt.quiz_id, percent);
    if (percent === 100) entry.perfect += 1;
    if (attempt.attempt_no === 1 && attempt.passed) entry.points += rules.firstAttemptPassBonus;
    if (!entry.firstCompletion || attempt.submitted_at < entry.firstCompletion) {
      entry.firstCompletion = attempt.submitted_at;
    }
    byProfile.set(attempt.profile_id, entry);
  }

  return [...byProfile.entries()].map(([profileId, entry]) => {
    const bestValues = [...entry.bestByQuiz.values()];
    const bestPercent = bestValues.length ? Math.max(...bestValues) : 0;
    const quizPoints = bestValues.reduce((sum, value) => sum + value, 0);
    return {
      profile_id: profileId,
      points: entry.points + quizPoints + entry.perfect * rules.perfectBonus,
      quizzes_completed: entry.bestByQuiz.size,
      perfect_scores: entry.perfect,
      best_percent: bestPercent,
      first_completion: entry.firstCompletion,
    };
  });
}

export function rankScores(rows: ScoreRow[]): (ScoreRow & { rank: number })[] {
  const sorted = [...rows].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.perfect_scores !== a.perfect_scores) return b.perfect_scores - a.perfect_scores;
    if (b.best_percent !== a.best_percent) return b.best_percent - a.best_percent;
    return String(a.first_completion ?? "9999").localeCompare(String(b.first_completion ?? "9999"));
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
 * Rebuild `monthly_scores` for a period from submitted attempts.
 * Only counts a member's best attempt per quiz; others add participation.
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
      WHERE status = 'submitted'
        AND submitted_at >= $1
        AND submitted_at < $2
        AND score_percent IS NOT NULL`,
    [start, end],
  );

  const rows = computeScores(attempts, rules);

  await q("DELETE FROM monthly_scores WHERE period = $1", [period]);
  for (const row of rows) {
    await q(
      `INSERT INTO monthly_scores
         (period, profile_id, points, quizzes_completed, perfect_scores, best_percent, computed_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())`,
      [period, row.profile_id, row.points, row.quizzes_completed, row.perfect_scores, row.best_percent],
    );
  }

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
         ON a.profile_id = ms.profile_id AND a.status = 'submitted' AND a.period = $2
      WHERE ms.period = $1 AND p.status = 'active'
      GROUP BY ms.profile_id, ms.points, ms.quizzes_completed, ms.perfect_scores,
               ms.best_percent, p.full_name, p.display_name, p.leaderboard_consent, p.status
      ORDER BY ms.points DESC, ms.perfect_scores DESC, ms.best_percent DESC, first_completion ASC`,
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
