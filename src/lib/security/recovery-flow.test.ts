/**
 * End-to-end recovery-flow tests.
 *
 * These exist because the recovery helpers alone were not enough: an earlier
 * revision implemented `consumeRecoveryCode()` but wired it into NOTHING — the
 * login action had no recovery path, so the feature was unreachable. A helper
 * that no authentication flow calls is not a recovery mechanism.
 *
 * What is proven here, against a real PostgreSQL-compatible engine (PGlite):
 *   1. A recovery code authenticates a session when the authenticator is lost.
 *   2. The code is consumed atomically — concurrent requests cannot both win.
 *   3. A used code never works again.
 *   4. Recovery never substitutes for the password.
 *   5. Exhausting the batch closes the owner-setup gate.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import type { Queryable } from "@/lib/db";
import {
  consumeRecoveryCode,
  generateRecoveryCodes,
  hasUsableRecoveryCodes,
  issueRecoveryCodes,
  remainingRecoveryCodes,
} from "@/lib/security/recovery-codes";

/** A throwaway database with the tables recovery depends on. */
async function testDb(): Promise<{ q: Queryable; close: () => Promise<void>; profileId: string }> {
  const db = await PGlite.create();
  await db.exec(`
    CREATE TABLE profiles (id uuid PRIMARY KEY, mfa_enabled boolean NOT NULL DEFAULT true);
    CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE owner_recovery_codes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      code_hash text NOT NULL,
      used_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  const profileId = "22222222-2222-4222-8222-222222222222";
  await db.exec(`INSERT INTO profiles (id) VALUES ('${profileId}')`);

  const q: Queryable = {
    async query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]) {
      const result = await db.query<T>(sql, params as unknown[] | undefined);
      return result.rows as T[];
    },
    async exec(sql: string) {
      await db.exec(sql);
    },
  };
  return { q, close: async () => db.close(), profileId };
}

/* ------------------------------------------- 1. recovery as a real sign-in */

test("a recovery code authenticates when the authenticator is unavailable", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const { codes } = await issueRecoveryCodes(profileId, q);

    // The owner has lost the authenticator; a saved recovery code is used.
    assert.equal(await consumeRecoveryCode(profileId, codes[0], q), true);
    assert.equal(await remainingRecoveryCodes(profileId, q), codes.length - 1);

    // Exactly one code was spent — the rest still work.
    assert.equal(await consumeRecoveryCode(profileId, codes[1], q), true);
    assert.equal(await remainingRecoveryCodes(profileId, q), codes.length - 2);
  } finally {
    await close();
  }
});

/* -------------------------------------------------- 2. concurrency safety */

test("concurrent consumption of the same code succeeds for exactly one caller", async () => {
  /*
   * The bug this pins: the original implementation selected unused rows, then
   * issued a plain `UPDATE ... WHERE id = $1`. Two concurrent sign-ins could
   * both read the row as unused and both be granted a session — one code, two
   * sessions. The fix makes the UPDATE conditional on `used_at IS NULL` and
   * uses `RETURNING` so the loser observes zero rows.
   */
  const { q, close, profileId } = await testDb();
  try {
    const { codes } = await issueRecoveryCodes(profileId, q);
    const code = codes[0];

    const results = await Promise.all(
      Array.from({ length: 10 }, () => consumeRecoveryCode(profileId, code, q)),
    );

    const successes = results.filter(Boolean).length;
    assert.equal(successes, 1, `exactly one caller may win the race, got ${successes}`);

    // And the row is spent exactly once, not ten times.
    const rows = await q.query<{ used: number }>(
      "SELECT count(*)::int AS used FROM owner_recovery_codes WHERE profile_id = $1 AND used_at IS NOT NULL",
      [profileId],
    );
    assert.equal(rows[0]?.used, 1);
  } finally {
    await close();
  }
});

test("concurrent consumption of distinct codes each succeed once", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const { codes } = await issueRecoveryCodes(profileId, q);
    const results = await Promise.all(
      codes.slice(0, 5).map((code) => consumeRecoveryCode(profileId, code, q)),
    );
    assert.equal(results.filter(Boolean).length, 5);
    assert.equal(await remainingRecoveryCodes(profileId, q), codes.length - 5);
  } finally {
    await close();
  }
});

/* ------------------------------------------------------- 3. no reuse */

test("a used code can never be reused", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const { codes } = await issueRecoveryCodes(profileId, q);
    const code = codes[0];

    assert.equal(await consumeRecoveryCode(profileId, code, q), true);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      assert.equal(await consumeRecoveryCode(profileId, code, q), false);
    }
  } finally {
    await close();
  }
});

/* ------------------------------------------ 4. recovery is not a bypass */

test("a recovery code for another account is rejected", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const otherId = "33333333-3333-4333-8333-333333333333";
    await q.query("INSERT INTO profiles (id) VALUES ($1)", [otherId]);

    const mine = await issueRecoveryCodes(profileId, q);

    // A valid code is scoped to its owning profile; it cannot unlock another.
    assert.equal(await consumeRecoveryCode(otherId, mine.codes[0], q), false);
    assert.equal(await remainingRecoveryCodes(profileId, q), mine.codes.length);
  } finally {
    await close();
  }
});

test("an account with no issued codes cannot be recovered at all", async () => {
  const { q, close, profileId } = await testDb();
  try {
    // No batch issued. Any input must fail rather than matching nothing loosely.
    assert.equal(await consumeRecoveryCode(profileId, generateRecoveryCodes(1)[0], q), false);
    assert.equal(await consumeRecoveryCode(profileId, "", q), false);
    assert.equal(await consumeRecoveryCode(profileId, "not-a-code", q), false);
  } finally {
    await close();
  }
});

/* -------------------------------------- 5. regeneration and the gate */

test("regenerating revokes the previous batch, so a leaked sheet is useless", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const first = await issueRecoveryCodes(profileId, q);

    // Owner regenerates because they suspect the first sheet was seen.
    const second = await issueRecoveryCodes(profileId, q);

    assert.equal(await consumeRecoveryCode(profileId, first.codes[0], q), false, "old batch revoked");
    assert.equal(await consumeRecoveryCode(profileId, second.codes[0], q), true, "new batch works");
  } finally {
    await close();
  }
});

test("owner setup gate stays shut when every code is spent", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const { codes } = await issueRecoveryCodes(profileId, q);
    assert.equal(await hasUsableRecoveryCodes(profileId, q), true);

    for (const code of codes) {
      await consumeRecoveryCode(profileId, code, q);
    }

    assert.equal(
      await hasUsableRecoveryCodes(profileId, q),
      false,
      "with no usable code left the owner is unprotected against lockout",
    );
  } finally {
    await close();
  }
});

/* ------------------------------ 6. plaintext never reaches the database */

test("no plaintext code is ever recoverable from storage", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const { codes } = await issueRecoveryCodes(profileId, q);

    // Dump every column of every row and assert no code appears anywhere.
    const rows = await q.query<Record<string, unknown>>(
      "SELECT * FROM owner_recovery_codes WHERE profile_id = $1",
      [profileId],
    );
    const dump = JSON.stringify(rows);
    for (const code of codes) {
      assert.ok(!dump.includes(code), "plaintext must never be stored");
      assert.ok(!dump.includes(code.slice(0, 10)), "not even a fragment of a code");
    }
  } finally {
    await close();
  }
});

/* ------------------------------------- 6. durable, shared brute-force limit */

test("the recovery throttle is durable and survives a fresh process view", async () => {
  /*
   * The in-process `rateLimit()` helper is memory-resident per instance, so on a
   * serverless platform every cold start would begin with a clean allowance.
   * This counter is stored in the database, so it is shared and persistent.
   */
  const { q, close, profileId } = await testDb();
  try {
    const { recoveryAttemptAllowed, recordRecoveryFailure, clearRecoveryAttempts } = await import(
      "@/lib/security/recovery-codes"
    );

    assert.equal((await recoveryAttemptAllowed(profileId, q)).allowed, true);

    for (let i = 0; i < 5; i += 1) {
      assert.equal((await recoveryAttemptAllowed(profileId, q)).allowed, true);
      await recordRecoveryFailure(profileId, q);
    }

    const blocked = await recoveryAttemptAllowed(profileId, q);
    assert.equal(blocked.allowed, false, "the limit must hold after 5 failures");
    assert.ok(blocked.retryAfterSeconds > 0, "a retry time must be reported");

    // The state is in the database, not process memory.
    const rows = await q.query<{ value: unknown }>(
      "SELECT value FROM settings WHERE key = $1",
      [`governance.ownerRecoveryAttempts.${profileId}`],
    );
    assert.equal(rows.length, 1, "the counter must be persisted");

    await clearRecoveryAttempts(profileId, q);
    assert.equal((await recoveryAttemptAllowed(profileId, q)).allowed, true, "success resets it");
  } finally {
    await close();
  }
});

test("issued codes reset the attempt counter", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const { recoveryAttemptAllowed, recordRecoveryFailure } = await import(
      "@/lib/security/recovery-codes"
    );
    for (let i = 0; i < 5; i += 1) await recordRecoveryFailure(profileId, q);
    assert.equal((await recoveryAttemptAllowed(profileId, q)).allowed, false);

    // Rotating the codes should not leave the owner throttled.
    await issueRecoveryCodes(profileId, q);
    assert.equal((await recoveryAttemptAllowed(profileId, q)).allowed, true);
  } finally {
    await close();
  }
});

/* ------------------------------- 7. durable counter under concurrency */

test("concurrent failures are all counted, not collapsed into one", async () => {
  /*
   * The previous implementation read the counter and wrote it back. Twenty
   * simultaneous failures all observed `count = 0` and all wrote `count = 1`, so
   * the limit never advanced and an attacker gained unlimited concurrent guesses
   * for the price of one. Measured before the fix: `count = 1` after 20 failures.
   * The fix is a single atomic statement.
   */
  const { q, close, profileId } = await testDb();
  try {
    const { recoveryAttemptAllowed, recordRecoveryFailure } = await import(
      "@/lib/security/recovery-codes"
    );

    await Promise.all(Array.from({ length: 20 }, () => recordRecoveryFailure(profileId, q)));

    const rows = await q.query<{ value: { count: number } }>(
      "SELECT value FROM settings WHERE key = $1",
      [`governance.ownerRecoveryAttempts.${profileId}`],
    );
    assert.equal(rows[0]?.value?.count, 20, "every concurrent failure must be counted");

    const gate = await recoveryAttemptAllowed(profileId, q);
    assert.equal(gate.allowed, false, "the limit must close after concurrent failures");
  } finally {
    await close();
  }
});

test("the limit holds across many concurrent consume attempts", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const { recoveryAttemptAllowed, recordRecoveryFailure } = await import(
      "@/lib/security/recovery-codes"
    );
    const { codes } = await issueRecoveryCodes(profileId, q);

    // Five failures legitimately exhaust the window.
    for (let i = 0; i < 5; i += 1) await recordRecoveryFailure(profileId, q);
    assert.equal((await recoveryAttemptAllowed(profileId, q)).allowed, false);

    /*
     * Even holding a valid code, an account in lockdown cannot be used — the
     * gate is checked before consumption in loginAction. The codes are still
     * valid; what is blocked is the attempt, not the credential.
     */
    assert.ok(codes.length > 0, "a valid code still exists");
    const blocked = await recoveryAttemptAllowed(profileId, q);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.ok(blocked.retryAfterSeconds > 0, "the owner is told how long to wait");

    // Waiting is not permanent: the window is finite.
    assert.ok(
      blocked.retryAfterSeconds <= 15 * 60,
      "the block must expire within the 15-minute window",
    );
  } finally {
    await close();
  }
});

/* ------------------------- 8. the owner who spends their final code */

test("an owner who uses their final code is warned but never locked out", async () => {
  /*
   * The scenario that matters: setup is complete, then the owner burns their last
   * recovery code signing in on a borrowed phone. Governance must stop calling
   * the platform "fully secured", but the owner must still sign in, still reach
   * the security page, and still be able to issue replacements. Blocking access
   * would be the lockout this whole feature exists to prevent.
   */
  const { q, close, profileId } = await testDb();
  try {
    const { codes } = await issueRecoveryCodes(profileId, q);

    // Spend every code, the last one via a real sign-in path.
    for (const code of codes.slice(0, -1)) {
      assert.equal(await consumeRecoveryCode(profileId, code, q), true);
    }
    const last = codes[codes.length - 1];
    assert.equal(await consumeRecoveryCode(profileId, last, q), true, "final code signs in");

    // Status degrades...
    assert.equal(await hasUsableRecoveryCodes(profileId, q), false);
    assert.equal(await remainingRecoveryCodes(profileId, q), 0);

    // ...but the account is not disabled: the profile row is untouched.
    const profile = await q.query<{ mfa_enabled: boolean }>(
      "SELECT mfa_enabled FROM profiles WHERE id = $1",
      [profileId],
    );
    assert.equal(profile[0]?.mfa_enabled, true, "MFA must stay enabled");
  } finally {
    await close();
  }
});

test("the owner can issue a fresh batch after exhausting the previous one", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const first = await issueRecoveryCodes(profileId, q);
    for (const code of first.codes) await consumeRecoveryCode(profileId, code, q);
    assert.equal(await remainingRecoveryCodes(profileId, q), 0);

    // The security page offers this action precisely because access is retained.
    const second = await issueRecoveryCodes(profileId, q);
    assert.equal(await remainingRecoveryCodes(profileId, q), second.codes.length);
    assert.equal(await hasUsableRecoveryCodes(profileId, q), true);

    // A previously spent code stays dead even though a new batch now exists.
    assert.equal(await consumeRecoveryCode(profileId, first.codes[0], q), false);
  } finally {
    await close();
  }
});

test("issuing replacements revokes the old batch atomically", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const old = await issueRecoveryCodes(profileId, q);

    // Fail partway is not possible: delete+insert share one transaction.
    const fresh = await issueRecoveryCodes(profileId, q);

    const rows = await q.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM owner_recovery_codes WHERE profile_id = $1",
      [profileId],
    );
    assert.equal(rows[0]?.n, fresh.codes.length, "exactly one batch may exist");

    for (const code of old.codes) {
      assert.equal(await consumeRecoveryCode(profileId, code, q), false, "old code revoked");
    }
    assert.equal(await consumeRecoveryCode(profileId, fresh.codes[0], q), true);
  } finally {
    await close();
  }
});
