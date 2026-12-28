/**
 * Google sign-in service tests against PGlite with the full schema.
 * Google's token endpoint and JWKS are served by a fake fetch returning
 * locally signed ID tokens — the verification path is the real one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "@/lib/db/schema";
import type { Queryable } from "@/lib/db";
import { hashToken, randomToken } from "@/lib/security/tokens";
import { createGoogleService } from "./google-service";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const KID = "svc-test-key";
const JWK = { ...(publicKey.export({ format: "jwk" }) as object), kid: KID, alg: "RS256", use: "sig" };
const CLIENT = { clientId: "cid.apps.googleusercontent.com", clientSecret: "secret", redirectUri: "https://church.test/api/auth/google/callback" };
// Real wall-clock now: pending-login expiry is judged by SQL now() too.
const NOW = new Date();

function b64url(s: string): string {
  return Buffer.from(s).toString("base64url");
}

function idTokenFor(claims: Record<string, unknown>): string {
  const head = b64url(JSON.stringify({ alg: "RS256", kid: KID, typ: "JWT" }));
  const body = b64url(JSON.stringify(claims));
  const sig = sign("RSA-SHA256", Buffer.from(`${head}.${body}`), privateKey);
  return `${head}.${body}.${sig.toString("base64url")}`;
}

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

async function attempt(
  deps: Awaited<ReturnType<typeof migratedDb>>,
  opts: {
    email: string;
    sub: string;
    mode?: "sign_in" | "link";
    actorId?: string | null;
    emailVerified?: boolean;
    cookieStateOk?: boolean;
    replay?: boolean;
  },
) {
  const state = randomToken(32);
  const nonce = randomToken(32);
  await deps.queryable.query(
    `INSERT INTO oauth_transactions (state_hash, nonce_hash, mode, profile_id, next_url, expires_at)
     VALUES ($1, $2, $3, $4, '/portal', now() + interval '10 minutes')`,
    [hashToken(state), hashToken(nonce), opts.mode ?? "sign_in", opts.actorId ?? null],
  );
  const token = idTokenFor({
    iss: "https://accounts.google.com",
    aud: CLIENT.clientId,
    sub: opts.sub,
    email: opts.email,
    email_verified: opts.emailVerified ?? true,
    name: "Test Person",
    nonce,
    iat: Math.floor(NOW.getTime() / 1000) - 60,
    exp: Math.floor(NOW.getTime() / 1000) + 3600,
  });
  const fetchImpl = async (url: string) => {
    if (url.includes("/token")) return { ok: true, status: 200, json: async () => ({ access_token: "at", id_token: token }) };
    if (url.includes("/certs")) return { ok: true, status: 200, json: async () => ({ keys: [JWK] }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const service = createGoogleService({
    query: deps.queryable,
    runTx: deps.runTx,
    ...CLIENT,
    fetchImpl,
    now: () => NOW,
    registrationsOpen: () => true,
    createSession: async (profileId) => {
      const t = randomToken(32);
      await deps.queryable.query(
        "INSERT INTO sessions (profile_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '14 days')",
        [profileId, hashToken(t)],
      );
      return t;
    },
  });
  const call = () =>
    service.completeCallback({
      state,
      cookieState: opts.cookieStateOk === false ? "wrong-state" : state,
      cookieNonce: nonce,
      code: "code-1",
      actorProfileId: opts.actorId ?? null,
    });
  const outcome = await call();
  const replayOutcome = opts.replay ? await call() : null;
  return { outcome, replayOutcome, service };
}

async function insertProfile(
  deps: Awaited<ReturnType<typeof migratedDb>>,
  opts: { email: string; role?: string; status?: string; mfa?: boolean },
): Promise<string> {
  const rows = await deps.queryable.query<{ id: string }>(
    `INSERT INTO profiles (email, password_hash, full_name, role, status, mfa_enabled, country)
     VALUES ($1, 'scrypt:stored-hash', 'Existing Member', $2, $3, $4, 'Ghana') RETURNING id`,
    [opts.email, opts.role ?? "member", opts.status ?? "active", opts.mfa ?? false],
  );
  return rows[0]!.id;
}

test("a brand-new Google user is created as a member with no password and a linked identity", async () => {
  const deps = await migratedDb();
  try {
    const { outcome } = await attempt(deps, { email: "New@Example.test", sub: "sub-new-1" });
    assert.equal(outcome.kind, "session");
    if (outcome.kind !== "session") return;
    assert.equal(outcome.created, true);
    const profile = (
      await deps.queryable.query<{ role: string; status: string; password_hash: string | null; email_verified_at: string | null }>(
        "SELECT role, status, password_hash, email_verified_at FROM profiles WHERE id = $1",
        [outcome.profileId],
      )
    )[0];
    assert.equal(profile?.role, "member", "Google sign-up can never mint an administrator");
    assert.equal(profile?.status, "active");
    assert.equal(profile?.password_hash, null);
    assert.ok(profile?.email_verified_at);
    const identity = await deps.queryable.query<{ provider_subject: string }>(
      "SELECT provider_subject FROM external_identities WHERE profile_id = $1",
      [outcome.profileId],
    );
    assert.equal(identity[0]?.provider_subject, "sub-new-1");
  } finally {
    await deps.close();
  }
});

test("the same Google subject signs back into the same profile (no duplicate account)", async () => {
  const deps = await migratedDb();
  try {
    const first = await attempt(deps, { email: "again@example.test", sub: "sub-again" });
    const second = await attempt(deps, { email: "again@example.test", sub: "sub-again" });
    assert.equal(first.outcome.kind, "session");
    assert.equal(second.outcome.kind, "session");
    if (first.outcome.kind === "session" && second.outcome.kind === "session") {
      assert.equal(second.outcome.profileId, first.outcome.profileId);
      assert.equal(second.outcome.created, false);
    }
    const count = await deps.queryable.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM profiles WHERE email_normalised = 'again@example.test'",
    );
    assert.equal(count[0]?.n, 1);
  } finally {
    await deps.close();
  }
});

test("an email match with an existing password account does NOT sign in or link (no takeover)", async () => {
  const deps = await migratedDb();
  try {
    const existingId = await insertProfile(deps, { email: "victim@example.test" });
    const { outcome } = await attempt(deps, { email: "victim@example.test", sub: "sub-attacker" });
    assert.equal(outcome.kind, "redirect_login");
    if (outcome.kind === "redirect_login") assert.equal(outcome.error, "google_link");
    const identity = await deps.queryable.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM external_identities WHERE profile_id = $1",
      [existingId],
    );
    assert.equal(identity[0]?.n, 0, "no identity may be linked on email match alone");
    const sessions = await deps.queryable.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM sessions WHERE profile_id = $1",
      [existingId],
    );
    assert.equal(sessions[0]?.n, 0, "no session may be issued");
  } finally {
    await deps.close();
  }
});

test("signed-in linking works, preserves the finance role, and then plain sign-in works", async () => {
  const deps = await migratedDb();
  try {
    const financeId = await insertProfile(deps, { email: "treasurer@example.test", role: "finance_admin" });
    const linked = await attempt(deps, {
      email: "treasurer@gmail.com",
      sub: "sub-treasurer",
      mode: "link",
      actorId: financeId,
    });
    assert.equal(linked.outcome.kind, "session");
    const role = await deps.queryable.query<{ role: string }>(
      "SELECT role FROM profiles WHERE id = $1",
      [financeId],
    );
    assert.equal(role[0]?.role, "finance_admin", "linking must never change a role");

    const again = await attempt(deps, { email: "treasurer@gmail.com", sub: "sub-treasurer" });
    assert.equal(again.outcome.kind, "session");
    if (again.outcome.kind === "session") assert.equal(again.outcome.profileId, financeId);
  } finally {
    await deps.close();
  }
});

test("linking an identity already bound to another profile is refused", async () => {
  const deps = await migratedDb();
  try {
    const first = await insertProfile(deps, { email: "first@example.test" });
    const second = await insertProfile(deps, { email: "second@example.test" });
    await attempt(deps, { email: "first@gmail.com", sub: "sub-shared", mode: "link", actorId: first });
    const conflict = await attempt(deps, {
      email: "first@gmail.com",
      sub: "sub-shared",
      mode: "link",
      actorId: second,
    });
    assert.equal(conflict.outcome.kind, "redirect_login");
    if (conflict.outcome.kind === "redirect_login") assert.equal(conflict.outcome.error, "google_refused");
    const identity = await deps.queryable.query<{ profile_id: string }>(
      "SELECT profile_id FROM external_identities WHERE provider_subject = 'sub-shared'",
    );
    assert.equal(identity[0]?.profile_id, first, "the identity stays with its original owner");
  } finally {
    await deps.close();
  }
});

test("state replay and cookie-state mismatch are both refused", async () => {
  const deps = await migratedDb();
  try {
    const replayed = await attempt(deps, { email: "replay@example.test", sub: "sub-replay", replay: true });
    assert.equal(replayed.outcome.kind, "session");
    assert.equal(replayed.replayOutcome?.kind, "redirect_login");
    if (replayed.replayOutcome?.kind === "redirect_login") {
      assert.equal(replayed.replayOutcome.error, "google_state");
    }

    const mismatched = await attempt(deps, {
      email: "mismatch@example.test",
      sub: "sub-mismatch",
      cookieStateOk: false,
    });
    assert.equal(mismatched.outcome.kind, "redirect_login");
    if (mismatched.outcome.kind === "redirect_login") assert.equal(mismatched.outcome.error, "google_state");
    const profiles = await deps.queryable.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM profiles WHERE email_normalised = 'mismatch@example.test'",
    );
    assert.equal(profiles[0]?.n, 0);
  } finally {
    await deps.close();
  }
});

test("MFA-enabled accounts get no session from Google alone; the pending token is one-shot", async () => {
  const deps = await migratedDb();
  try {
    const ownerId = await insertProfile(deps, { email: "pastor@example.test", role: "super_admin", mfa: true });
    const linked = await attempt(deps, {
      email: "pastor@gmail.com",
      sub: "sub-pastor",
      mode: "link",
      actorId: ownerId,
    });
    // Linking while signed in: the existing session is already MFA-completed,
    // but our service still routes through the pending step for safety.
    assert.ok(linked.outcome.kind === "mfa_pending" || linked.outcome.kind === "session");

    const signIn = await attempt(deps, { email: "pastor@gmail.com", sub: "sub-pastor" });
    assert.equal(signIn.outcome.kind, "mfa_pending");
    if (signIn.outcome.kind !== "mfa_pending") return;

    const wrong = await signIn.service.completeMfa(
      signIn.outcome.pendingToken,
      { totp: "000000", recoveryCode: "" },
      async () => false,
    );
    assert.equal(wrong.kind, "redirect_login");

    const burned = await signIn.service.completeMfa(
      signIn.outcome.pendingToken,
      { totp: "123456", recoveryCode: "" },
      async () => true,
    );
    assert.equal(burned.kind, "redirect_login", "a burned pending token must not work even with a good code");

    const retry = await attempt(deps, { email: "pastor@gmail.com", sub: "sub-pastor" });
    assert.equal(retry.outcome.kind, "mfa_pending");
    if (retry.outcome.kind !== "mfa_pending") return;
    const completed = await retry.service.completeMfa(
      retry.outcome.pendingToken,
      { totp: "123456", recoveryCode: "" },
      async () => true,
    );
    assert.equal(completed.kind, "session");

    const role = await deps.queryable.query<{ role: string }>("SELECT role FROM profiles WHERE id = $1", [ownerId]);
    assert.equal(role[0]?.role, "super_admin", "role is preserved, never granted by Google");
  } finally {
    await deps.close();
  }
});
