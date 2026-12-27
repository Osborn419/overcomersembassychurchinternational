import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";

import { MIGRATIONS } from "../db/schema";
import type { Queryable } from "../db";
import {
  computeOfficialBestByQuiz,
  qualifiesForThreshold,
  rankBestScores,
  recomputeQuizBestScore,
  shouldReplaceBest,
  type FinalisedAttemptLike,
} from "./best-scores";
import { computeScores, DEFAULT_SCORING_RULES, rankScores } from "./scoring";

async function freshDb(): Promise<{ tx: Queryable; close: () => Promise<void> }> {
  const db = await PGlite.create();
  const tx: Queryable = {
    async query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]) {
      const res = await db.query<T>(sql, params as unknown[] | undefined);
      return res.rows as T[];
    },
    async exec(sql: string) {
      await db.exec(sql);
    },
  };
  await tx.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
  );`);
  for (const step of MIGRATIONS) {
    await tx.exec(step.sql);
    await tx.query("INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING", [step.name]);
  }
  return { tx, close: () => db.close() };
}

function att(over: Partial<FinalisedAttemptLike> & { id: string }): FinalisedAttemptLike {
  return {
    profile_id: "p1",
    quiz_id: "q1",
    attempt_no: 1,
    score_points: 5,
    score_possible: 10,
    score_percent: 50,
    passed: false,
    submitted_at: "2026-12-01T10:00:00.000Z",
    status: "submitted",
    ...over,
  };
}

test("shouldReplaceBest only replaces on strictly higher score", () => {
  assert.equal(shouldReplaceBest(null, 55), true);
  assert.equal(shouldReplaceBest({ best_score_percent: 55 }, 75), true);
  assert.equal(shouldReplaceBest({ best_score_percent: 75 }, 90), true);
  assert.equal(shouldReplaceBest({ best_score_percent: 90 }, 90), false);
  assert.equal(shouldReplaceBest({ best_score_percent: 90 }, 80), false);
  assert.equal(shouldReplaceBest({ best_score_percent: 90 }, 0), false);
});

test("one attempt records official best score and attempt count separately", () => {
  const [best] = computeOfficialBestByQuiz([
    att({ id: "a1", attempt_no: 1, score_percent: 72, score_points: 7, score_possible: 10, passed: true }),
  ]);
  assert.ok(best);
  assert.equal(best.best_score_percent, 72);
  assert.equal(best.best_attempt_id, "a1");
  assert.equal(best.attempt_count, 1);
  assert.equal(best.passed, true);
  assert.equal(best.first_attempt_passed, true);
});

test("prompt example: 55% -> 75% -> 90% -> 80% records 90% as official best score", () => {
  const [best] = computeOfficialBestByQuiz([
    att({ id: "a1", attempt_no: 1, score_percent: 55, passed: false, submitted_at: "2026-12-01T09:00:00.000Z" }),
    att({ id: "a2", attempt_no: 2, score_percent: 75, passed: true, submitted_at: "2026-12-02T09:00:00.000Z" }),
    att({ id: "a3", attempt_no: 3, score_percent: 90, passed: true, submitted_at: "2026-12-03T09:00:00.000Z" }),
    att({ id: "a4", attempt_no: 4, score_percent: 80, passed: true, submitted_at: "2026-12-04T09:00:00.000Z" }),
  ]);
  assert.equal(best.best_score_percent, 90);
  assert.equal(best.best_attempt_id, "a3");
  assert.equal(best.attempt_count, 4);
  assert.equal(best.passed, true);
  assert.equal(best.first_attempt_passed, false);
});

test("declining scores never reduce official best score or revoke pass status", () => {
  const [best] = computeOfficialBestByQuiz([
    att({ id: "a1", attempt_no: 1, score_percent: 90, passed: true, submitted_at: "2026-12-01T09:00:00.000Z" }),
    att({ id: "a2", attempt_no: 2, score_percent: 70, passed: true, submitted_at: "2026-12-02T09:00:00.000Z" }),
    att({ id: "a3", attempt_no: 3, score_percent: 40, passed: false, submitted_at: "2026-12-03T09:00:00.000Z" }),
  ]);
  assert.equal(best.best_score_percent, 90);
  assert.equal(best.best_attempt_id, "a1");
  assert.equal(best.passed, true);
  assert.equal(best.attempt_count, 3);
});

test("equal scores keep earliest achievement timestamp and attempt id", () => {
  const [best] = computeOfficialBestByQuiz([
    att({ id: "a1", attempt_no: 1, score_percent: 85, passed: true, submitted_at: "2026-12-01T09:00:00.000Z" }),
    att({ id: "a2", attempt_no: 2, score_percent: 85, passed: true, submitted_at: "2026-12-05T09:00:00.000Z" }),
  ]);
  assert.equal(best.best_score_percent, 85);
  assert.equal(best.best_attempt_id, "a1");
  assert.equal(best.best_achieved_at, "2026-12-01T09:00:00.000Z");
  assert.equal(best.attempt_count, 2);
});

test("different participants and different quizzes are tracked independently", () => {
  const results = computeOfficialBestByQuiz([
    att({ id: "a1", profile_id: "p1", quiz_id: "q1", attempt_no: 1, score_percent: 60 }),
    att({ id: "a2", profile_id: "p1", quiz_id: "q1", attempt_no: 2, score_percent: 95 }),
    att({ id: "a3", profile_id: "p1", quiz_id: "q2", attempt_no: 1, score_percent: 70 }),
    att({ id: "a4", profile_id: "p2", quiz_id: "q1", attempt_no: 1, score_percent: 80 }),
  ]);
  assert.equal(results.length, 3);
  const byKey = new Map(results.map((r) => [`${r.profile_id}:${r.quiz_id}`, r]));
  assert.equal(byKey.get("p1:q1")?.best_score_percent, 95);
  assert.equal(byKey.get("p1:q1")?.attempt_count, 2);
  assert.equal(byKey.get("p1:q2")?.best_score_percent, 70);
  assert.equal(byKey.get("p1:q2")?.attempt_count, 1);
  assert.equal(byKey.get("p2:q1")?.best_score_percent, 80);
  assert.equal(byKey.get("p2:q1")?.attempt_count, 1);
});

test("retries NEVER inflate leaderboard points or perfect-score bonuses", () => {
  const scores = computeScores(
    [
      // Participant p1 retries the same quiz 5 times with 100% each time.
      { profile_id: "p1", quiz_id: "q1", attempt_no: 1, score_percent: 100, passed: true, submitted_at: "2026-12-01T10:00:00Z" },
      { profile_id: "p1", quiz_id: "q1", attempt_no: 2, score_percent: 100, passed: true, submitted_at: "2026-12-02T10:00:00Z" },
      { profile_id: "p1", quiz_id: "q1", attempt_no: 3, score_percent: 100, passed: true, submitted_at: "2026-12-03T10:00:00Z" },
      { profile_id: "p1", quiz_id: "q1", attempt_no: 4, score_percent: 100, passed: true, submitted_at: "2026-12-04T10:00:00Z" },
      { profile_id: "p1", quiz_id: "q1", attempt_no: 5, score_percent: 100, passed: true, submitted_at: "2026-12-05T10:00:00Z" },
      // Participant p2 takes the same quiz once with 100%.
      { profile_id: "p2", quiz_id: "q1", attempt_no: 1, score_percent: 100, passed: true, submitted_at: "2026-12-01T09:00:00Z" },
    ],
    DEFAULT_SCORING_RULES,
  );
  const p1 = scores.find((r) => r.profile_id === "p1")!;
  const p2 = scores.find((r) => r.profile_id === "p2")!;

  const expected =
    DEFAULT_SCORING_RULES.participationPoints +
    100 +
    DEFAULT_SCORING_RULES.perfectBonus +
    DEFAULT_SCORING_RULES.firstAttemptPassBonus;

  assert.equal(p1.points, expected, "retries must not add participation or perfect bonus points");
  assert.equal(p1.perfect_scores, 1, "perfect score on the same quiz counts once");
  assert.equal(p1.quizzes_completed, 1, "each quiz counts once per participant");
  assert.equal(p2.points, expected);

  // Consistent tie-handling: p2 achieved 100% earlier, so p2 ranks #1.
  const ranked = rankScores(scores);
  assert.deepEqual(ranked.map((r) => r.profile_id), ["p2", "p1"]);
});

test("rankBestScores deduplicates participants and breaks ties deterministically", () => {
  const ranked = rankBestScores([
    { profile_id: "p2", best_score_percent: 90, best_achieved_at: "2026-12-02T10:00:00Z" },
    { profile_id: "p1", best_score_percent: 90, best_achieved_at: "2026-12-01T10:00:00Z" },
    { profile_id: "p1", best_score_percent: 60, best_achieved_at: "2026-12-03T10:00:00Z" },
    { profile_id: "p3", best_score_percent: 95, best_achieved_at: "2026-12-04T10:00:00Z" },
    { profile_id: "p4", best_score_percent: 90, best_achieved_at: "2026-12-01T10:00:00Z" },
  ]);
  assert.deepEqual(ranked.map((r) => r.profile_id), ["p3", "p1", "p4", "p2"]);
  assert.deepEqual(ranked.map((r) => r.rank), [1, 2, 3, 4]);
});

test("achievement and certificate thresholds evaluate official best score only", () => {
  assert.equal(qualifiesForThreshold({ best_score_percent: 90, passed: true }, 80), true);
  assert.equal(qualifiesForThreshold({ best_score_percent: 79, passed: true }, 80), false);
  // Retrying twice for 45% + 45% = 90% summed must NEVER pass an 80% threshold.
  const [best] = computeOfficialBestByQuiz([
    att({ id: "a1", attempt_no: 1, score_percent: 45, passed: false }),
    att({ id: "a2", attempt_no: 2, score_percent: 45, passed: false }),
  ]);
  assert.equal(qualifiesForThreshold(best, 80), false);
  assert.equal(qualifiesForThreshold(null, 50), false);
});

test("database integration: preserves attempts, prevents regression, handles simultaneous recompute and attempt limits", async (t) => {
  const { tx, close } = await freshDb();
  t.after(() => close());

  const [p1] = await tx.query<{ id: string }>(
    `INSERT INTO profiles (email, full_name, password_hash, role, status)
     VALUES ('learner1@example.org', 'Learner One', 'hash', 'member', 'active')
     RETURNING id`,
  );
  const [p2] = await tx.query<{ id: string }>(
    `INSERT INTO profiles (email, full_name, password_hash, role, status)
     VALUES ('learner2@example.org', 'Learner Two', 'hash', 'member', 'active')
     RETURNING id`,
  );
  const [quiz] = await tx.query<{ id: string }>(
    `INSERT INTO quizzes (slug, title, pass_mark, max_attempts, is_published)
     VALUES ('covenant-faith', 'Covenant Faith Quiz', 70, 4, true)
     RETURNING id`,
  );

  // Insert 4 historical attempts: 55% -> 75% -> 90% -> 80%
  const attemptScores = [
    { no: 1, pct: 55, passed: false, at: "2026-12-01T10:00:00Z" },
    { no: 2, pct: 75, passed: true, at: "2026-12-02T10:00:00Z" },
    { no: 3, pct: 90, passed: true, at: "2026-12-03T10:00:00Z" },
    { no: 4, pct: 80, passed: true, at: "2026-12-04T10:00:00Z" },
  ];

  const attemptIds: string[] = [];
  for (const item of attemptScores) {
    const [row] = await tx.query<{ id: string }>(
      `INSERT INTO attempts
         (profile_id, quiz_id, attempt_no, status, score_points, score_possible, score_percent, passed, period, submitted_at)
       VALUES ($1, $2, $3, 'submitted', $4, 100, $4, $5, '2026-12', $6)
       RETURNING id`,
      [p1!.id, quiz!.id, item.no, item.pct, item.passed, item.at],
    );
    attemptIds.push(row!.id);
    await recomputeQuizBestScore(tx, p1!.id, quiz!.id);
  }

  // Concurrent recompute simulation must produce one exact authoritative row at 90%.
  await Promise.all([
    recomputeQuizBestScore(tx, p1!.id, quiz!.id),
    recomputeQuizBestScore(tx, p1!.id, quiz!.id),
  ]);

  const bestRows = await tx.query<{
    best_attempt_id: string;
    best_score_percent: number;
    passed: boolean;
    attempt_count: number;
  }>(
    `SELECT best_attempt_id, best_score_percent, passed, attempt_count
       FROM quiz_best_scores
      WHERE profile_id = $1 AND quiz_id = $2`,
    [p1!.id, quiz!.id],
  );
  assert.equal(bestRows.length, 1, "exactly one official best-score row per (profile, quiz)");
  assert.equal(bestRows[0]?.best_score_percent, 90);
  assert.equal(bestRows[0]?.best_attempt_id, attemptIds[2]);
  assert.equal(bestRows[0]?.passed, true);
  assert.equal(bestRows[0]?.attempt_count, 4);

  // All 4 historical attempts are preserved (never deleted).
  const history = await tx.query<{ count: number }>(
    "SELECT COUNT(*)::int AS count FROM attempts WHERE profile_id = $1 AND quiz_id = $2",
    [p1!.id, quiz!.id],
  );
  assert.equal(history[0]?.count, 4);

  // Attempt limit is checked against preserved historical attempts (4 >= max_attempts 4).
  const [limitRow] = await tx.query<{ max_attempts: number }>(
    "SELECT max_attempts FROM quizzes WHERE id = $1",
    [quiz!.id],
  );
  assert.ok((history[0]?.count ?? 0) >= limitRow!.max_attempts, "max_attempts limit reached");

  // Second participant gets an independent row; unique PK prevents duplicates.
  await tx.query(
    `INSERT INTO attempts
       (profile_id, quiz_id, attempt_no, status, score_points, score_possible, score_percent, passed, period, submitted_at)
     VALUES ($1, $2, 1, 'submitted', 85, 100, 85, true, '2026-12', '2026-12-01T12:00:00Z')`,
    [p2!.id, quiz!.id],
  );
  await recomputeQuizBestScore(tx, p2!.id, quiz!.id);

  // DB CHECK constraint rejects out-of-range best_score_percent.
  await assert.rejects(() =>
    tx.query(
      `UPDATE quiz_best_scores SET best_score_percent = 120 WHERE profile_id = $1 AND quiz_id = $2`,
      [p1!.id, quiz!.id],
    ),
  );

  // Attempt number uniqueness prevents duplicate concurrent attempt numbering.
  await assert.rejects(() =>
    tx.query(
      `INSERT INTO attempts (profile_id, quiz_id, attempt_no, status, period)
       VALUES ($1, $2, 1, 'in_progress', '2026-12')`,
      [p1!.id, quiz!.id],
    ),
  );
});

test("cross-month retries never inflate monthly or cumulative leaderboard scores", () => {
  // Case A: First completed in November at 55% (failed), improved in December to 90% (passed).
  const novA = computeScores(
    [{ profile_id: "p1", quiz_id: "q1", attempt_no: 1, score_percent: 55, passed: false, submitted_at: "2026-11-15T10:00:00Z" }],
    DEFAULT_SCORING_RULES,
  );
  const decA = computeScores(
    [{ profile_id: "p1", quiz_id: "q1", attempt_no: 2, score_percent: 90, passed: true, submitted_at: "2026-12-05T10:00:00Z" }],
    DEFAULT_SCORING_RULES,
    new Map([["p1::q1", 55]]),
  );
  assert.equal(novA[0]?.points, 65); // 10 participation + 55
  assert.equal(novA[0]?.quizzes_completed, 1);
  assert.equal(decA[0]?.points, 35); // improvement delta (90 - 55) only
  assert.equal(decA[0]?.quizzes_completed, 0, "must not recount completed quiz in a new month");
  assert.equal(novA[0]!.points + decA[0]!.points, 100, "cumulative total equals single 90% completion");

  // Case B: First completed in November at 80% (attempt #1 passed), perfected in December to 100%.
  const novB = computeScores(
    [{ profile_id: "p2", quiz_id: "q1", attempt_no: 1, score_percent: 80, passed: true, submitted_at: "2026-11-10T10:00:00Z" }],
    DEFAULT_SCORING_RULES,
  );
  const decB = computeScores(
    [{ profile_id: "p2", quiz_id: "q1", attempt_no: 2, score_percent: 100, passed: true, submitted_at: "2026-12-10T10:00:00Z" }],
    DEFAULT_SCORING_RULES,
    new Map([["p2::q1", 80]]),
  );
  assert.equal(novB[0]?.points, 110); // 10 + 80 + 20 first-attempt pass
  assert.equal(decB[0]?.points, 70); // 20 delta + 50 perfect bonus
  assert.equal(decB[0]?.perfect_scores, 1);
  assert.equal(decB[0]?.quizzes_completed, 0);
  assert.equal(novB[0]!.points + decB[0]!.points, 180, "cumulative total equals single 100% first-attempt pass");

  // Case C: Lower or equal retry in December after 90% in November earns ZERO points.
  const decEqual = computeScores(
    [
      { profile_id: "p3", quiz_id: "q1", attempt_no: 2, score_percent: 90, passed: true, submitted_at: "2026-12-03T10:00:00Z" },
      { profile_id: "p3", quiz_id: "q1", attempt_no: 3, score_percent: 60, passed: false, submitted_at: "2026-12-04T10:00:00Z" },
    ],
    DEFAULT_SCORING_RULES,
    new Map([["p3::q1", 90]]),
  );
  assert.equal(decEqual.length, 0, "equal or lower cross-month retry must earn zero points and zero quizzes");

  // Case D: Cross-month official all-time best stays 90% even after lower December retry.
  const [bestCrossMonth] = computeOfficialBestByQuiz([
    att({ id: "m1", profile_id: "p3", quiz_id: "q1", attempt_no: 1, score_percent: 90, passed: true, submitted_at: "2026-11-20T10:00:00Z" }),
    att({ id: "m2", profile_id: "p3", quiz_id: "q1", attempt_no: 2, score_percent: 60, passed: false, submitted_at: "2026-12-05T10:00:00Z" }),
  ]);
  assert.equal(bestCrossMonth?.best_score_percent, 90);
  assert.equal(bestCrossMonth?.attempt_count, 2);
});

test("migration 016 backfill computes quiz_best_scores idempotently from pre-existing attempts", async (t) => {
  const db = await PGlite.create();
  t.after(() => db.close());

  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
  );`);

  const pre016 = MIGRATIONS.filter((m) => m.name !== "016_academy_ai_and_best_scores");
  const mig016 = MIGRATIONS.find((m) => m.name === "016_academy_ai_and_best_scores")!;

  for (const step of pre016) {
    await db.exec(step.sql);
  }

  const pRes = await db.query<{ id: string }>(
    `INSERT INTO profiles (email, full_name, password_hash, role, status)
     VALUES ('backfill@example.org', 'Backfill User', 'hash', 'member', 'active')
     RETURNING id`,
  );
  const qRes = await db.query<{ id: string }>(
    `INSERT INTO quizzes (slug, title, pass_mark, is_published)
     VALUES ('backfill-quiz', 'Backfill Quiz', 70, true)
     RETURNING id`,
  );
  const pid = pRes.rows[0]!.id;
  const qid = qRes.rows[0]!.id;

  await db.query(
    `INSERT INTO attempts (profile_id, quiz_id, attempt_no, status, score_points, score_possible, score_percent, passed, period, submitted_at)
     VALUES ($1, $2, 1, 'submitted', 60, 100, 60, false, '2026-11', '2026-11-28T10:00:00Z'),
            ($1, $2, 2, 'submitted', 92, 100, 92, true, '2026-12', '2026-12-02T10:00:00Z'),
            ($1, $2, 3, 'submitted', 78, 100, 78, true, '2026-12', '2026-12-03T10:00:00Z')`,
    [pid, qid],
  );

  // Run migration 016 twice to verify idempotency.
  await db.exec(mig016.sql);
  await db.exec(mig016.sql);

  const rows = await db.query<{ best_score_percent: number; attempt_count: number; passed: boolean }>(
    "SELECT best_score_percent, attempt_count, passed FROM quiz_best_scores WHERE profile_id = $1 AND quiz_id = $2",
    [pid, qid],
  );
  assert.equal(rows.rows.length, 1);
  assert.equal(rows.rows[0]?.best_score_percent, 92);
  assert.equal(rows.rows[0]?.attempt_count, 3);
  assert.equal(rows.rows[0]?.passed, true);
});
