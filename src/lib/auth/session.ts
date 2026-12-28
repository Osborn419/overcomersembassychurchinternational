/**
 * Session handling. Opaque random tokens are stored hashed in `sessions` and
 * carried in an httpOnly, SameSite=Lax cookie. No JWT secrets to leak, and
 * revocation is immediate.
 */
import { cache } from "react";
import { q, queryOne } from "@/lib/db";
import { SESSION_TTL_SECONDS } from "@/lib/env";
import { hashIp, hashToken, randomToken } from "@/lib/security/tokens";
import {
  type Actor,
  type PermissionKey,
  type RoleKey,
  permissionsForRole,
} from "@/lib/rbac";

/**
 * `next/headers` is only importable inside a request. CLI scripts
 * (`npm run owner:create`, migrations) share this module, so the import is
 * deferred until a request actually needs it.
 */
async function cookieStore() {
  const { cookies } = await import("next/headers");
  return cookies();
}

export const SESSION_COOKIE = "oeci_session";
const SESSION_COOKIE_MAX_AGE = SESSION_TTL_SECONDS;

interface SessionRow {
  session_id: string;
  profile_id: string;
  email: string;
  full_name: string;
  role: string;
  status: string;
  branch_id: string | null;
  leaderboard_consent: boolean;
  mfa_enabled: boolean;
  must_change_password: boolean;
  expires_at: string;
}

export async function requestContext(): Promise<{ ipHash: string | null; userAgent: string | null }> {
  try {
    // `next/headers` is only importable inside a request (a route, action or
    // server component). CLI scripts share this module, so it is loaded lazily.
    const { headers } = await import("next/headers");
    const headerBag = await headers();
    const forwarded = headerBag.get("x-forwarded-for") ?? "";
    const ip = forwarded.split(",")[0]?.trim() || headerBag.get("x-real-ip");
    return {
      ipHash: hashIp(ip),
      userAgent: headerBag.get("user-agent")?.slice(0, 300) ?? null,
    };
  } catch {
    return { ipHash: null, userAgent: null };
  }
}

/**
 * Create the session row and return the plaintext token WITHOUT touching
 * cookies. Route handlers that set cookies themselves (Google callback) and
 * tests use this; `issueSession` is the same thing plus the cookie.
 */
export async function createSessionRecord(
  profileId: string,
  remember = true,
  ctx?: { ipHash: string | null; userAgent: string | null },
): Promise<string> {
  const token = randomToken(32);
  const context = ctx ?? (await requestContext());
  const ttl = remember ? SESSION_TTL_SECONDS : 60 * 60 * 8;
  const expiresAt = new Date(Date.now() + ttl * 1000);

  await q(
    `INSERT INTO sessions (profile_id, token_hash, user_agent, ip_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [profileId, hashToken(token), context.userAgent, context.ipHash, expiresAt],
  );
  await q("UPDATE profiles SET last_login_at = now(), failed_login_count = 0 WHERE id = $1", [
    profileId,
  ]);
  return token;
}

export async function issueSession(profileId: string, remember = true): Promise<string> {
  const token = await createSessionRecord(profileId, remember);
  const store = await cookieStore();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: remember ? SESSION_COOKIE_MAX_AGE : 60 * 60 * 8,
  });
  return token;
}

/**
 * Post-sign-in state cookies shared by password and Google sign-in:
 *   • `oeci_mfa_required` — denial-only edge flag for a super admin who has
 *     not enrolled MFA (see guards.ts; a forged cookie grants nothing).
 *   • `oeci_pwchange` — edge backstop for temporary-credential accounts.
 */
export async function applySignInStateCookies(profile: {
  role: string;
  mfaEnabled: boolean;
  mustChangePassword: boolean;
}): Promise<void> {
  const store = await cookieStore();
  const opts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 8,
  };
  if (profile.role === "super_admin" && !profile.mfaEnabled) {
    store.set("oeci_mfa_required", "1", opts);
  } else {
    store.delete("oeci_mfa_required");
  }
  if (profile.mustChangePassword) {
    store.set("oeci_pwchange", "1", opts);
  } else {
    store.delete("oeci_pwchange");
  }
}

/** Resolve the signed-in actor. Cached per request. */
export const getActor = cache(async (): Promise<Actor | null> => {
  const store = await cookieStore();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const row = await queryOne<SessionRow>(
    `SELECT s.id AS session_id, p.id AS profile_id, p.email, p.full_name, p.role,
            p.status, p.branch_id, p.leaderboard_consent, p.mfa_enabled,
            p.must_change_password, s.expires_at
       FROM sessions s
       JOIN profiles p ON p.id = s.profile_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
      LIMIT 1`,
    [hashToken(token)],
  );

  if (!row) return null;
  if (row.status !== "active") return null;

  // Touch last_seen at most once per 5 minutes to avoid write amplification.
  void q(
    `UPDATE sessions SET last_seen_at = now()
      WHERE token_hash = $1 AND last_seen_at < now() - interval '5 minutes'`,
    [hashToken(token)],
  ).catch(() => undefined);

  return {
    id: row.profile_id,
    email: row.email,
    fullName: row.full_name,
    role: row.role as RoleKey,
    status: row.status,
    branchId: row.branch_id,
    leaderboardConsent: row.leaderboard_consent,
    mfaEnabled: row.mfa_enabled,
    mustChangePassword: row.must_change_password,
    permissions: permissionsForRole(row.role) as PermissionKey[],
  };
});

export async function destroySession(): Promise<void> {
  const store = await cookieStore();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    await q("UPDATE sessions SET revoked_at = now() WHERE token_hash = $1", [hashToken(token)]);
  }
  store.delete(SESSION_COOKIE);
}

/** Revoke every session for a member (used after password/role changes). */
export async function revokeAllSessions(profileId: string): Promise<void> {
  await q(
    "UPDATE sessions SET revoked_at = now() WHERE profile_id = $1 AND revoked_at IS NULL",
    [profileId],
  );
}

/** Housekeeping: drop expired session rows. Called opportunistically. */
export async function pruneExpiredSessions(): Promise<void> {
  await q("DELETE FROM sessions WHERE expires_at < now() - interval '7 days'");
}
