/**
 * Recovery-code tests.
 *
 * These cover a documented-but-unenforced control: `markOwnerSetupComplete()`
 * claimed to require recovery codes and did not. An owner with MFA and no
 * recovery path is one lost phone from permanent lockout, and the protected
 * owner cannot be reset by anyone else.
 *
 * Pure functions are tested directly; persistence is exercised against a real
 * PostgreSQL-compatible engine (PGlite, in memory), never a mock.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import type { Queryable } from "@/lib/db";
import {
  consumeRecoveryCode,
  formatRecoveryCode,
  generateRecoveryCode,
  generateRecoveryCodes,
  hashRecoveryCode,
  hasUsableRecoveryCodes,
  issueRecoveryCodes,
  normaliseRecoveryCode,
  remainingRecoveryCodes,
  verifyRecoveryCode,
  RECOVERY_CODE_COUNT,
} from "@/lib/security/recovery-codes";

/* ------------------------------------------------ pure: generation & shape */

test("a generated code uses only the unambiguous alphabet", () => {
  const code = generateRecoveryCode();
  // No I, L, O or U, so a code cannot be misread from handwriting or print.
  assert.match(code, /^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{40}$/);
});

test("generated codes are distinct within a batch", () => {
  const codes = generateRecoveryCodes();
  assert.equal(codes.length, RECOVERY_CODE_COUNT);
  assert.equal(new Set(codes).size, RECOVERY_CODE_COUNT);
});

test("separate batches do not repeat", () => {
  const a = generateRecoveryCodes();
  const b = generateRecoveryCodes();
  assert.equal(a.filter((code) => b.includes(code)).length, 0);
});

test("a batch has the expected count", () => {
  assert.equal(generateRecoveryCodes(5).length, 5);
});

/* ------------------------------------------------ pure: normalisation */

test("normalisation strips the formatting noise users introduce", () => {
  const canonical = "ABCDE12345FGHJK67890MNPQR12345STVWX";
  const messy = "abcde-12345 fghjk_67890 mnpqr 12345 stvwx";
  assert.equal(normaliseRecoveryCode(messy), normaliseRecoveryCode(canonical));
});

test("the confusable characters map onto the alphabet", () => {
  // O -> 0, I/L -> 1, U -> V.
  assert.equal(normaliseRecoveryCode("OILU"), "011V");
});

test("formatting groups a code in fives for display", () => {
  assert.equal(formatRecoveryCode("ABCDEFGHJKLMN"), "ABCDE-FGHJK-LMN");
});

/* ------------------------------------------------ pure: hashing */

test("the plaintext code is never present in its hash", async () => {
  const code = generateRecoveryCode();
  const hash = await hashRecoveryCode(code);
  assert.ok(!hash.includes(code), "the stored hash must not contain the code");
  assert.match(hash, /^scrypt\$/);
});

test("a code verifies against its own hash", async () => {
  const code = generateRecoveryCode();
  assert.equal(await verifyRecoveryCode(code, await hashRecoveryCode(code)), true);
});

test("a different code does not verify", async () => {
  const [a, b] = generateRecoveryCodes(2);
  assert.equal(await verifyRecoveryCode(a, await hashRecoveryCode(b)), false);
});

test("the same code hashes differently each time (salted)", async () => {
  const code = generateRecoveryCode();
  assert.notEqual(await hashRecoveryCode(code), await hashRecoveryCode(code));
});

test("a malformed stored hash is a mismatch, not a crash", async () => {
  assert.equal(await verifyRecoveryCode("ABC", "not-a-hash"), false);
  assert.equal(await verifyRecoveryCode("ABC", ""), false);
});

test("verification tolerates the formatted form of the code", async () => {
  const code = generateRecoveryCode();
  const hash = await hashRecoveryCode(code);
  assert.equal(await verifyRecoveryCode(formatRecoveryCode(code).toLowerCase(), hash), true);
});

/* ------------------------------------ persistence against a real engine */

/** A throwaway PGlite with just the tables recovery codes need. */
async function testDb(): Promise<{ q: Queryable; close: () => Promise<void>; profileId: string }> {
  const db = await PGlite.create();
  await db.exec(`
    CREATE TABLE profiles (id uuid PRIMARY KEY);
    CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE owner_recovery_codes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      profile_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      code_hash text NOT NULL,
      used_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
  const profileId = "11111111-1111-4111-8111-111111111111";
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

test("issuing stores only hashes, never plaintext", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const { codes } = await issueRecoveryCodes(profileId, q);
    assert.equal(codes.length, RECOVERY_CODE_COUNT);

    const rows = await q.query<{ code_hash: string }>(
      "SELECT code_hash FROM owner_recovery_codes WHERE profile_id = $1",
      [profileId],
    );
    assert.equal(rows.length, RECOVERY_CODE_COUNT);

    for (const row of rows) {
      for (const code of codes) {
        assert.ok(!row.code_hash.includes(code), "no plaintext code may reach the database");
      }
      assert.match(row.code_hash, /^scrypt\$/);
    }
  } finally {
    await close();
  }
});

test("issuing marks the batch as issued in settings", async () => {
  const { q, close, profileId } = await testDb();
  try {
    await issueRecoveryCodes(profileId, q);
    const rows = await q.query<{ value: unknown }>(
      "SELECT value FROM settings WHERE key = 'governance.ownerRecoveryCodesIssued'",
    );
    assert.equal(rows.length, 1);
    assert.equal(String(rows[0]?.value).includes("true"), true);
  } finally {
    await close();
  }
});

test("a valid code is consumed and cannot be used twice", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const { codes } = await issueRecoveryCodes(profileId, q);
    const code = codes[0];

    assert.equal(await consumeRecoveryCode(profileId, code, q), true);
    assert.equal(
      await consumeRecoveryCode(profileId, code, q),
      false,
      "a recovery code must be single-use",
    );
    assert.equal(await remainingRecoveryCodes(profileId, q), RECOVERY_CODE_COUNT - 1);
  } finally {
    await close();
  }
});

test("an unknown code is rejected and changes nothing", async () => {
  const { q, close, profileId } = await testDb();
  try {
    await issueRecoveryCodes(profileId, q);
    assert.equal(await consumeRecoveryCode(profileId, generateRecoveryCode(), q), false);
    assert.equal(await remainingRecoveryCodes(profileId, q), RECOVERY_CODE_COUNT);
  } finally {
    await close();
  }
});

test("re-issuing revokes every previous code", async () => {
  const { q, close, profileId } = await testDb();
  try {
    const first = await issueRecoveryCodes(profileId, q);
    const second = await issueRecoveryCodes(profileId, q);

    // An old code must stop working the moment a new batch is issued.
    assert.equal(await consumeRecoveryCode(profileId, first.codes[0], q), false);
    assert.equal(await consumeRecoveryCode(profileId, second.codes[0], q), true);

    const rows = await q.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM owner_recovery_codes WHERE profile_id = $1",
      [profileId],
    );
    assert.equal(rows[0]?.n, RECOVERY_CODE_COUNT, "old rows must be deleted, not merged");
  } finally {
    await close();
  }
});

test("hasUsableRecoveryCodes is false before issue and after exhaustion", async () => {
  const { q, close, profileId } = await testDb();
  try {
    assert.equal(await hasUsableRecoveryCodes(profileId, q), false);

    const { codes } = await issueRecoveryCodes(profileId, q);
    assert.equal(await hasUsableRecoveryCodes(profileId, q), true);

    for (const code of codes) {
      assert.equal(await consumeRecoveryCode(profileId, code, q), true);
    }
    assert.equal(
      await hasUsableRecoveryCodes(profileId, q),
      false,
      "the gate must close once every code is spent",
    );
  } finally {
    await close();
  }
});
