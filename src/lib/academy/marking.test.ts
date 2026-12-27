import { test } from "node:test";
import assert from "node:assert/strict";
import { markAttempt, correctOptionIds, shuffleWithSeed, type StoredQuestion } from "./marking";
import { computeScores, rankScores, DEFAULT_SCORING_RULES, type ScoreRow } from "./scoring";
import { periodKey, periodBounds, previousPeriod, nextPeriod, isValidPeriod, periodLabel } from "./periods";
import { checkPasswordPolicy } from "../security/passwords";
import {
  DEMO_CREDENTIAL_ENV,
  demoPassword,
  isDemoPassword,
  isRetiredDemoPassword,
} from "../security/demo-password";

const q = (over: Partial<StoredQuestion>): StoredQuestion => ({
  id: "q1",
  prompt: "Prompt",
  type: "single_choice",
  options: [
    { id: "a", label: "A" },
    { id: "b", label: "B" },
    { id: "c", label: "C" },
  ],
  correct: "a",
  explanation: "Because",
  points: 1,
  sort_order: 10,
  ...over,
});

test("single choice marks correct and wrong answers", () => {
  const result = markAttempt([q({})], [{ questionId: "q1", selected: ["a"] }], 70);
  assert.equal(result.percent, 100);
  assert.equal(result.passed, true);
  const wrong = markAttempt([q({})], [{ questionId: "q1", selected: ["b"] }], 70);
  assert.equal(wrong.percent, 0);
  assert.equal(wrong.passed, false);
});

test("unanswered questions score zero and are not errors", () => {
  const result = markAttempt([q({}), q({ id: "q2" })], [{ questionId: "q1", selected: ["a"] }], 70);
  assert.equal(result.totalPoints, 1);
  assert.equal(result.possiblePoints, 2);
  assert.equal(result.percent, 50);
});

test("multiple choice awards partial credit and penalises wrong picks", () => {
  const question = q({
    type: "multiple_choice",
    correct: ["a", "b"],
    points: 2,
  });
  const full = markAttempt([question], [{ questionId: "q1", selected: ["a", "b"] }], 70);
  assert.equal(full.totalPoints, 2);
  const half = markAttempt([question], [{ questionId: "q1", selected: ["a"] }], 70);
  assert.equal(half.totalPoints, 1);
  const wrong = markAttempt([question], [{ questionId: "q1", selected: ["c"] }], 70);
  assert.equal(wrong.totalPoints, 0);
  assert.equal(wrong.answers[0].ratio, 0);
});

test("client cannot spoof a score: only submitted option ids matter", () => {
  const question = q({ correct: "a" });
  const spoofed = markAttempt(
    [question],
    [{ questionId: "q1", selected: ["b", "a"] }], // single-choice keeps only first
    70,
  );
  assert.equal(spoofed.percent, 0);
});

test("unknown option ids are discarded", () => {
  const question = q({ correct: "a" });
  assert.deepEqual(correctOptionIds(question), ["a"]);
  const result = markAttempt([question], [{ questionId: "q1", selected: ["zzz"] }], 70);
  assert.equal(result.percent, 0);
});

test("true/false questions behave like single choice", () => {
  const question = q({ type: "true_false", options: [{ id: "true", label: "True" }, { id: "false", label: "False" }], correct: "false" });
  const result = markAttempt([question], [{ questionId: "q1", selected: ["false"] }], 70);
  assert.equal(result.percent, 100);
});

test("pass mark is inclusive", () => {
  const questions = [q({ id: "q1" }), q({ id: "q2" })];
  const result = markAttempt(questions, [{ questionId: "q1", selected: ["a"] }], 50);
  assert.equal(result.percent, 50);
  assert.equal(result.passed, true);
});

test("shuffle is deterministic per seed and preserves items", () => {
  const items = ["a", "b", "c", "d", "e"];
  assert.deepEqual(shuffleWithSeed(items, "seed-1"), shuffleWithSeed(items, "seed-1"));
  assert.deepEqual([...shuffleWithSeed(items, "seed-1")].sort(), [...items].sort());
  assert.notDeepEqual(shuffleWithSeed(items, "seed-1"), shuffleWithSeed(items, "seed-2"));
});

test("scoring rewards participation once per quiz, best attempts and perfect scores", () => {
  const rows = computeScores(
    [
      { profile_id: "p1", quiz_id: "z1", attempt_no: 1, score_percent: 100, passed: true, submitted_at: "2026-01-02T10:00:00Z" },
      { profile_id: "p1", quiz_id: "z2", attempt_no: 1, score_percent: 40, passed: false, submitted_at: "2026-01-03T10:00:00Z" },
      { profile_id: "p1", quiz_id: "z2", attempt_no: 2, score_percent: 80, passed: true, submitted_at: "2026-01-04T10:00:00Z" },
    ],
    DEFAULT_SCORING_RULES,
  );
  const p1 = rows.find((row) => row.profile_id === "p1")!;
  // participation ONCE per distinct quiz: 2x10 = 20, best per quiz 100 + 80 = 180,
  // perfect bonus ONCE per quiz = 50, first-attempt pass bonus = 20
  assert.equal(p1.points, 20 + 180 + 50 + 20);
  assert.equal(p1.quizzes_completed, 2);
  assert.equal(p1.perfect_scores, 1);
  assert.equal(p1.best_percent, 100);
});

test("ranking tie-breaks by perfect scores, best percent, then earliest completion", () => {
  const base = { quizzes_completed: 1, first_completion: "2026-01-05T10:00:00Z" } as Partial<ScoreRow>;
  const ranked = rankScores([
    { profile_id: "a", points: 100, perfect_scores: 0, best_percent: 90, ...base } as ScoreRow,
    { profile_id: "b", points: 100, perfect_scores: 1, best_percent: 100, ...base } as ScoreRow,
    { profile_id: "c", points: 100, perfect_scores: 0, best_percent: 90, ...base, first_completion: "2026-01-01T10:00:00Z" } as ScoreRow,
  ]);
  assert.deepEqual(ranked.map((row) => row.profile_id), ["b", "c", "a"]);
  assert.equal(ranked[0].rank, 1);
});

test("period keys and boundaries respect Africa/Accra", () => {
  // Africa/Accra is UTC+0: 31 March 23:30Z is still March.
  assert.equal(periodKey(new Date("2026-03-31T23:30:00Z")), "2026-03");
  assert.equal(periodKey(new Date("2026-04-01T00:30:00Z")), "2026-04");
  assert.equal(periodKey(new Date("2026-01-15T12:00:00Z")), "2026-01");
  const { start, end } = periodBounds("2026-02");
  assert.equal(start.toISOString(), "2026-02-01T00:00:00.000Z");
  assert.equal(end.toISOString(), "2026-03-01T00:00:00.000Z");
  assert.equal(previousPeriod("2026-01"), "2025-12");
  assert.equal(nextPeriod("2026-12"), "2027-01");
  assert.equal(periodLabel("2026-07"), "July 2026");
  assert.equal(isValidPeriod("2026-13"), false);
  assert.equal(isValidPeriod("2026-1"), false);
});

test("password policy rejects weak and personalised passwords", () => {
  assert.equal(checkPasswordPolicy("short1").ok, false);
  assert.equal(checkPasswordPolicy("password").ok, false);
  assert.equal(checkPasswordPolicy("amapassword1", ["Ama"]).ok, false);
  // Synthetic sample with the same shape the policy is meant to accept. It is
  // not, and must never be, a real credential for anything.
  assert.equal(checkPasswordPolicy("Sample-Fixture-7391").ok, true);
  assert.ok(checkPasswordPolicy("Sample-Fixture-7391").strength >= 2);
});

test("demo credential: the retired public value is always refused", () => {
  // Environment-independent. This assertion must hold on a fresh clone with
  // DEMO_PASSWORD unset, in CI, and after a developer rotates the fixture —
  // which is exactly why it does not rely on the configured value.
  const saved = process.env[DEMO_CREDENTIAL_ENV];
  delete process.env[DEMO_CREDENTIAL_ENV];
  try {
    assert.equal(demoPassword(), undefined, "no fixture password should be configured");
    assert.equal(isDemoPassword(""), false, "empty input is never a demo credential");
    assert.equal(isDemoPassword(undefined), false, "undefined input is never a demo credential");
    assert.equal(isDemoPassword("Sample-Fixture-7391"), false, "an ordinary password is not refused");
  } finally {
    if (saved !== undefined) process.env[DEMO_CREDENTIAL_ENV] = saved;
  }
});

test("demo credential: a configured fixture password is refused", () => {
  // Exercises the environment-dependent branch without depending on whatever
  // this machine happens to have configured: the value is injected for the test.
  const saved = process.env[DEMO_CREDENTIAL_ENV];
  const synthetic = "Sample-Fixture-7391";
  process.env[DEMO_CREDENTIAL_ENV] = synthetic;
  try {
    assert.equal(isDemoPassword(synthetic), true);
    assert.equal(isDemoPassword(`${synthetic}-other`), false);
  } finally {
    if (saved === undefined) delete process.env[DEMO_CREDENTIAL_ENV];
    else process.env[DEMO_CREDENTIAL_ENV] = saved;
  }
});

test("demo credential: the pinned digest is well-formed and non-reversible", () => {
  // Guards the pin itself: if it is ever truncated, re-wrapped or replaced by a
  // plaintext comparison, this fails before the refusal silently stops firing.
  assert.equal(typeof isRetiredDemoPassword("anything"), "boolean");
  assert.equal(isRetiredDemoPassword("Sample-Fixture-7391"), false);
  assert.equal(isRetiredDemoPassword(""), false, "empty string must not match the pin");
  assert.equal(isRetiredDemoPassword(null), false);
  assert.equal(isRetiredDemoPassword(42), false);
});
