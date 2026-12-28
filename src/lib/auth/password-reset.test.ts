/**
 * Password-recovery tests against PGlite with the full schema.
 *
 * Properties: tokens are stored hashed only, single-use, expiring,
 * superseded by newer issues, and spending one sets the password + revokes
 * every session. The public request path creates nothing for unknown emails.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "@/lib/db/schema";
import type { Queryable } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/security/passwords";
import { hashToken } from "@/lib/security/tokens";
import {
  consumePasswordReset,
  createPasswordResetToken,
  isResetTokenUsable,
  requestPasswordReset,
} from "./password-reset";

async function migratedDb() {
  const db = await PGlite.create();
  const queryable: Queryable = {
    async query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]) {
      const result = await db.query<T>(sql, params as unknown[] | undefined);
      return result.rows as T[];
    },
    async exec(sql: string) {
      await db.exec(sql);
    },
  };
  for (const migration of MIGRATIONS) {
    await queryable.exec("BEGIN");
    try {
      await queryable.exec(migration.sql);
      await queryable.query("INSERT INTO schema_migrations (name) VALUES ($1)", [migration.name]);
      await queryable.exec("COMMIT");
    } catch (error) {
      await queryable.exec("ROLLBACK").catch(() => undefined);
      throw error;
    }
  }
  const runTx = async <T>(fn: (tx: Queryable) => Promise<T>): Promise<T> => {
    await queryable.exec("BEGIN");
    try {
      const result = await fn(queryable);
      await queryable.exec("COMMIT");
      return result;
    } catch (error) {
      await queryable.exec("ROLLBACK").catch(() => undefined);
      throw error;
    }
  };
  return { queryable, runTx, close: () => db.close() };
}

const STRONG = "A-new-strong-passphrase-9";

async function memberWithSession(deps: Awaited<ReturnType<typeof migratedDb>>): Promise<string> {
  const rows = await deps.queryable.query<{ id: string }>(
    `INSERT INTO profiles (email, password_hash, full_name, role, status, must_change_password, country)
     VALUES ('member@example.test', $1, 'Test Member', 'member', 'active', true, 'Ghana') RETURNING id`,
    [await hashPassword("Old-passphrase-9")],
  );
  const id = rows[0]!.id;
  await deps.queryable.query(
    "INSERT INTO sessions (profile_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')",
    [id, hashToken("existing-session-token")],
  );
  return id;
}

test("only the hash is stored; the token works once and revokes sessions", async () => {
  const deps = await migratedDb();
  try {
    const profileId = await memberWithSession(deps);
    const { token } = await createPasswordResetToken({ query: deps.queryable }, { profileId });
    const stored = await deps.queryable.query<{ token_hash: string }>(
      "SELECT token_hash FROM password_reset_tokens WHERE profile_id = $1",
      [profileId],
    );
    assert.equal(stored[0]?.token_hash, hashToken(token));
    assert.notEqual(stored[0]?.token_hash, token, "plaintext must never be stored");

    const done = await consumePasswordReset(
      { query: deps.queryable, runTx: deps.runTx },
      { token, newPassword: STRONG },
    );
    assert.deepEqual(done, { ok: true, profileId });

    const profile = (
      await deps.queryable.query<{ password_hash: string; must_change_password: boolean }>(
        "SELECT password_hash, must_change_password FROM profiles WHERE id = $1",
        [profileId],
      )
    )[0];
    assert.equal(profile?.must_change_password, false);
    assert.equal(await verifyPassword(STRONG, profile!.password_hash), true);
    assert.equal(await verifyPassword("Old-passphrase-9", profile!.password_hash), false);

    const liveSessions = await deps.queryable.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM sessions WHERE profile_id = $1 AND revoked_at IS NULL",
      [profileId],
    );
    assert.equal(liveSessions[0]?.n, 0, "all sessions are revoked on reset");

    const again = await consumePasswordReset(
      { query: deps.queryable, runTx: deps.runTx },
      { token, newPassword: "Another-strong-9-pass" },
    );
    assert.deepEqual(again, { ok: false, reason: "expired_or_used" }, "single-use enforced");
  } finally {
    await deps.close();
  }
});

test("issuing a new token supersedes the previous one", async () => {
  const deps = await migratedDb();
  try {
    const profileId = await memberWithSession(deps);
    const first = await createPasswordResetToken({ query: deps.queryable }, { profileId });
    const second = await createPasswordResetToken({ query: deps.queryable }, { profileId });
    const stale = await consumePasswordReset(
      { query: deps.queryable, runTx: deps.runTx },
      { token: first.token, newPassword: STRONG },
    );
    assert.equal(stale.ok, false);
    const fresh = await consumePasswordReset(
      { query: deps.queryable, runTx: deps.runTx },
      { token: second.token, newPassword: STRONG },
    );
    assert.equal(fresh.ok, true);
  } finally {
    await deps.close();
  }
});

test("expired tokens and weak passwords are refused without burning a good token", async () => {
  const deps = await migratedDb();
  try {
    const profileId = await memberWithSession(deps);
    assert.equal(isResetTokenUsable({ expires_at: new Date(Date.now() - 1000), used_at: null }), false);
    assert.equal(isResetTokenUsable({ expires_at: new Date(Date.now() + 1000), used_at: null }), true);
    assert.equal(isResetTokenUsable({ expires_at: new Date(Date.now() + 1000), used_at: new Date() }), false);

    const { token } = await createPasswordResetToken({ query: deps.queryable }, { profileId });
    const weak = await consumePasswordReset(
      { query: deps.queryable, runTx: deps.runTx },
      { token, newPassword: "short1" },
    );
    assert.equal(weak.ok, false);
    if (!weak.ok) assert.equal(weak.reason, "weak_password");
    const stillGood = await consumePasswordReset(
      { query: deps.queryable, runTx: deps.runTx },
      { token, newPassword: STRONG },
    );
    assert.equal(stillGood.ok, true, "a weak-password attempt must not burn the token");

    const second = await createPasswordResetToken({ query: deps.queryable }, { profileId });
    await deps.queryable.exec(
      `UPDATE password_reset_tokens SET expires_at = now() - interval '1 minute' WHERE token_hash = '${hashToken(second.token)}'`,
    );
    const expired = await consumePasswordReset(
      { query: deps.queryable, runTx: deps.runTx },
      { token: second.token, newPassword: STRONG },
    );
    assert.deepEqual(expired, { ok: false, reason: "expired_or_used" });
  } finally {
    await deps.close();
  }
});

test("requestPasswordReset creates nothing for unknown emails and reports no delivery without an email provider", async () => {
  const deps = await migratedDb();
  try {
    const profileId = await memberWithSession(deps);
    void profileId;
    const unknown = await requestPasswordReset({ query: deps.queryable }, { email: "nobody@example.test" });
    assert.deepEqual(unknown, { created: false, delivered: false });
    const known = await requestPasswordReset({ query: deps.queryable }, { email: "Member@Example.test" });
    assert.equal(known.created, true);
    assert.equal(known.delivered, false, "no email provider is configured (X15) — recorded, not claimed sent");
    const unknownResult = await consumePasswordReset(
      { query: deps.queryable, runTx: deps.runTx },
      { token: "totally-made-up-token", newPassword: STRONG },
    );
    assert.deepEqual(unknownResult, { ok: false, reason: "not_found" });
  } finally {
    await deps.close();
  }
});
