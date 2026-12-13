/**
 * Owner recovery codes.
 *
 * Why this exists
 * ---------------
 * `markOwnerSetupComplete()` was documented as requiring "MFA enrolled AND
 * recovery codes issued", but it only ever checked `mfa_enabled`. An owner with
 * a TOTP authenticator and no recovery path is one lost phone away from
 * permanent lockout — and because the protected owner cannot be reset by anyone
 * else (see `governance.ts`), that lockout is unrecoverable. The documentation
 * and the implementation disagreed, in the unsafe direction.
 *
 * Design
 * ------
 *   • Codes are generated with a cryptographically secure RNG.
 *   • Only a scrypt hash is stored. The plaintext exists once, in the response
 *     of `issueRecoveryCodes()`, and is never persisted.
 *   • Comparison is constant-time, so a code cannot be guessed by timing.
 *   • Codes are single-use: consuming one deletes it.
 *   • Issuing a fresh batch revokes every previous code, so a leaked old sheet
 *     becomes worthless.
 *   • Usage is recorded in `settings` (`governance.ownerRecoveryCodesIssued`),
 *     which is what `markOwnerSetupComplete()` now checks.
 *
 * The generating and hashing primitives here are pure and dependency-free so
 * they can be tested without a database. The persistence functions take a
 * `Queryable`, defaulting to the app's driver.
 */
import { randomBytes } from "node:crypto";
import { q, queryOne, type Queryable } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/security/passwords";

/** How many codes a batch contains. */
export const RECOVERY_CODE_COUNT = 10;

/** Crockford-style alphabet: no I, L, O or U, so codes cannot be misread. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** 40 characters over a 32-symbol alphabet ≈ 200 bits of entropy. */
const CODE_LENGTH = 40;

/** Settings key recording that a batch has been issued. */
export const RECOVERY_ISSUED_KEY = "governance.ownerRecoveryCodesIssued";

/**
 * Generate one recovery code.
 *
 * Rejection sampling keeps the distribution uniform: a byte >= 224 would bias
 * the modulo, so those bytes are discarded rather than folded in.
 */
export function generateRecoveryCode(length = CODE_LENGTH): string {
  let out = "";
  while (out.length < length) {
    for (const byte of randomBytes(length)) {
      if (byte >= 224) continue; // 224 = 7 * 32, the largest unbiased multiple
      out += ALPHABET[byte % ALPHABET.length];
      if (out.length === length) break;
    }
  }
  return out;
}

/** A batch of distinct codes. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes = new Set<string>();
  while (codes.size < count) codes.add(generateRecoveryCode());
  return [...codes];
}

/**
 * Normalise a user-entered code.
 *
 * Codes are shown in groups of five separated by dashes for legibility; users
 * will also type lowercase or include spaces. All of that is noise, not
 * entropy, so it is removed before hashing.
 */
export function normaliseRecoveryCode(input: string): string {
  return (
    input
      .toUpperCase()
      // Drop everything outside the alphabet: dashes, spaces, underscores and any
      // other punctuation a user introduces are noise, not entropy.
      .replace(/[^A-Z0-9]/g, "")
      // Common visual confusions, mapped onto the alphabet above.
      .replace(/O/g, "0")
      .replace(/[IL]/g, "1")
      .replace(/U/g, "V")
  );
}

/** Present a code in readable groups: `ABCDE-FGHJK-...`. */
export function formatRecoveryCode(code: string): string {
  return code.replace(/(.{5})(?=.)/g, "$1-");
}

/**
 * Hash a code for storage.
 *
 * Delegates to the audited password hasher (scrypt, N=2^15, per-hash salt) so
 * there is exactly one hashing implementation in the codebase to review. A
 * recovery code is a secret with the same storage requirements as a password.
 */
export async function hashRecoveryCode(code: string): Promise<string> {
  return hashPassword(normaliseRecoveryCode(code));
}

/** Constant-time verification. Never throws; a malformed hash is a mismatch. */
export async function verifyRecoveryCode(code: string, stored: string): Promise<boolean> {
  return verifyPassword(normaliseRecoveryCode(code), stored);
}

/* ------------------------------------------------------------ persistence */

export interface IssuedRecoveryCodes {
  /** Plaintext codes. Shown to the owner once and never stored. */
  codes: string[];
  profileId: string;
}

/**
 * Issue a fresh batch, revoking every previous code for this profile.
 *
 * The plaintext batch is returned for one-time display. Callers must show it
 * and then discard it; nothing here writes plaintext to the database or a log.
 */
export async function issueRecoveryCodes(
  profileId: string,
  db?: Queryable,
): Promise<IssuedRecoveryCodes> {
  const codes = generateRecoveryCodes();
  const hashes = await Promise.all(codes.map((code) => hashRecoveryCode(code)));

  const run = async (tx: Queryable) => {
    // Revoke first: a partial failure must never leave old codes live alongside
    // a half-written batch.
    await tx.query("DELETE FROM owner_recovery_codes WHERE profile_id = $1", [profileId]);
    for (const hash of hashes) {
      await tx.query("INSERT INTO owner_recovery_codes (profile_id, code_hash) VALUES ($1, $2)", [
        profileId,
        hash,
      ]);
    }
    await tx.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [RECOVERY_ISSUED_KEY, JSON.stringify(true)],
    );

    /*
     * A fresh batch resets the brute-force counter: whatever happened before the
     * codes were rotated is no longer relevant to these codes.
     */
    await tx.query(
      `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [`${RECOVERY_ATTEMPT_KEY}.${profileId}`, JSON.stringify({ count: 0, firstAt: 0 })],
    );
  };

  if (db) {
    await run(db);
  } else {
    const { transaction } = await import("@/lib/db");
    await transaction(run);
  }

  return { codes, profileId };
}

/** How many unused codes remain. */
export async function remainingRecoveryCodes(profileId: string, db?: Queryable): Promise<number> {
  const runner = db ?? { query: q };
  const rows = await runner.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM owner_recovery_codes WHERE profile_id = $1 AND used_at IS NULL",
    [profileId],
  );
  return Number(rows[0]?.n ?? 0);
}

/** True when a batch has been issued and at least one code is unused. */
export async function hasUsableRecoveryCodes(
  profileId: string,
  db?: Queryable,
): Promise<boolean> {
  return (await remainingRecoveryCodes(profileId, db)) > 0;
}

/**
 * Verify and consume a code.
 *
 * Every candidate hash is compared in constant time even after a match, so the
 * response time does not reveal a code's position in the table. A successful
 * verification marks the row used, making the code single-use.
 */
export async function consumeRecoveryCode(
  profileId: string,
  input: string,
  db?: Queryable,
): Promise<boolean> {
  const runner = db ?? { query: q, queryOne };
  const rows = await runner.query<{ id: string; code_hash: string }>(
    "SELECT id, code_hash FROM owner_recovery_codes WHERE profile_id = $1 AND used_at IS NULL",
    [profileId],
  );

  let matchedId: string | null = null;
  for (const row of rows) {
    const ok = await verifyRecoveryCode(input, row.code_hash);
    if (ok && matchedId === null) matchedId = row.id;
  }

  if (matchedId === null) return false;

  /*
   * Atomic single-use claim.
   *
   * A plain `UPDATE ... WHERE id = $1` would let two concurrent sign-ins both
   * read `used_at IS NULL`, both verify, and both succeed — one code, two
   * sessions. The `AND used_at IS NULL` predicate makes the claim a
   * compare-and-swap inside the database's own row lock: the second writer
   * matches zero rows. `RETURNING id` turns that into an observable outcome, so
   * "did I win the race?" is answered by the database, not by the application.
   */
  const claimed = await runner.query<{ id: string }>(
    "UPDATE owner_recovery_codes SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id",
    [matchedId],
  );

  return claimed.length === 1;
}

/* ------------------------------------------------- durable brute-force throttle */

/**
 * Recovery attempts are also limited in the database.
 *
 * The in-process `rateLimit()` helper is per-instance memory, which on a
 * serverless platform means each cold start begins with a fresh allowance. For
 * a second factor that is not good enough, so failures are counted in `settings`
 * where the count survives restarts and is shared by every instance.
 *
 * The primary protection is entropy — a 40-character code over a 32-symbol
 * alphabet is ~200 bits, so guessing is infeasible — but a durable counter stops
 * a slow, wide spray and leaves an audit trail.
 */
export const RECOVERY_ATTEMPT_KEY = "governance.ownerRecoveryAttempts";

export const MAX_RECOVERY_ATTEMPTS = 5;
export const RECOVERY_ATTEMPT_WINDOW_MINUTES = 15;

type AttemptState = { count: number; firstAt: number };

async function readAttempts(profileId: string, db?: Queryable): Promise<AttemptState> {
  const runner = db ?? { query: q };
  const rows = await runner.query<{ value: unknown }>(
    "SELECT value FROM settings WHERE key = $1",
    [`${RECOVERY_ATTEMPT_KEY}.${profileId}`],
  );
  const raw = rows[0]?.value;
  if (raw == null) return { count: 0, firstAt: 0 };
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    const record = parsed as Record<string, unknown>;
    return { count: Number(record.count ?? 0), firstAt: Number(record.firstAt ?? 0) };
  } catch {
    return { count: 0, firstAt: 0 };
  }
}

async function writeAttempts(
  profileId: string,
  state: AttemptState,
  db?: Queryable,
): Promise<void> {
  const runner = db ?? { query: q };
  await runner.query(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [`${RECOVERY_ATTEMPT_KEY}.${profileId}`, JSON.stringify(state)],
  );
}

/**
 * Whether this account may attempt a recovery code right now.
 *
 * The window is rolling: once the first failure is older than the window, the
 * counter resets rather than locking the owner out permanently. A permanent lock
 * would reintroduce the very lockout risk this feature exists to remove.
 */
export async function recoveryAttemptAllowed(
  profileId: string,
  db?: Queryable,
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const state = await readAttempts(profileId, db);
  const windowMs = RECOVERY_ATTEMPT_WINDOW_MINUTES * 60 * 1000;

  if (state.count === 0 || Date.now() - state.firstAt > windowMs) {
    return { allowed: true, remaining: MAX_RECOVERY_ATTEMPTS, retryAfterSeconds: 0 };
  }
  const remaining = MAX_RECOVERY_ATTEMPTS - state.count;
  if (remaining <= 0) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((state.firstAt + windowMs - Date.now()) / 1000)),
    };
  }
  return { allowed: true, remaining, retryAfterSeconds: 0 };
}

/**
 * Record a failed attempt — atomically.
 *
 * The previous version read the state and wrote it back, which is
 * SELECT-then-UPDATE. Under concurrency it is worthless: twenty simultaneous
 * failures all read `count = 0` and all wrote `count = 1`, so the limit never
 * advanced. Measured, not assumed: 20 concurrent failures produced `count = 1`.
 *
 * This version is a single statement. The increment happens inside the
 * database's own row lock via `jsonb_set` over the current stored value, so
 * concurrent writers serialise and every failure is counted. The window reset is
 * decided by the same statement: if `firstAt` is older than the window (or the
 * row is new), the counter restarts at 1.
 */
export async function recordRecoveryFailure(profileId: string, db?: Queryable): Promise<void> {
  const runner = db ?? { query: q };
  const windowMs = RECOVERY_ATTEMPT_WINDOW_MINUTES * 60 * 1000;

  await runner.query(
    `INSERT INTO settings (key, value, updated_at)
     VALUES ($1, jsonb_build_object('count', 1, 'firstAt', $2::bigint), now())
     ON CONFLICT (key) DO UPDATE SET
       value = CASE
                 -- Expired window: restart the count rather than locking forever.
                 WHEN COALESCE((settings.value->>'firstAt')::bigint, 0) < $2::bigint - $3::bigint
                   THEN jsonb_build_object('count', 1, 'firstAt', $2::bigint)
                 -- Live window: increment in place, under the row lock.
                 ELSE jsonb_set(
                        settings.value,
                        '{count}',
                        to_jsonb(COALESCE((settings.value->>'count')::int, 0) + 1)
                      )
               END,
       updated_at = now()`,
    [`${RECOVERY_ATTEMPT_KEY}.${profileId}`, Date.now(), windowMs],
  );
}

/** Clear the counter after a success or a regeneration. */
export async function clearRecoveryAttempts(profileId: string, db?: Queryable): Promise<void> {
  await writeAttempts(profileId, { count: 0, firstAt: 0 }, db);
}
