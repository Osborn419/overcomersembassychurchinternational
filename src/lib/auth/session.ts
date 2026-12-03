/**
 * Session handling. Opaque random tokens are stored hashed in `sessions` and
 * carried in an httpOnly, SameSite=Lax cookie. No JWT secrets to leak, and
 * revocation is immediate.
 */
import { cookies, headers } from "next/headers";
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
  expires_at: string;
}

export async function requestContext(): Promise<{ ipHash: string | null; userAgent: string | null }> {
  try {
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

export async function issueSession(profileId: string, remember = true): Promise<string> {
  const token = randomToken(32);
  const { ipHash, userAgent } = await requestContext();
  const ttl = remember ? SESSION_TTL_SECONDS : 60 * 60 * 8;
  const expiresAt = new Date(Date.now() + ttl * 1000);

  await q(
    `INSERT INTO sessions (profile_id, token_hash, user_agent, ip_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [profileId, hashToken(token), userAgent, ipHash, expiresAt],
  );

  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: remember ? SESSION_COOKIE_MAX_AGE : 60 * 60 * 8,
  });

  await q("UPDATE profiles SET last_login_at = now(), failed_login_count = 0 WHERE id = $1", [
    profileId,
  ]);
  return token;
}

/** Resolve the signed-in actor. Cached per request. */
export const getActor = cache(async (): Promise<Actor | null> => {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const row = await queryOne<SessionRow>(
    `SELECT s.id AS session_id, p.id AS profile_id, p.email, p.full_name, p.role,
            p.status, p.branch_id, p.leaderboard_consent, p.mfa_enabled, s.expires_at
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
    permissions: permissionsForRole(row.role) as PermissionKey[],
  };
});

export async function destroySession(): Promise<void> {
  const store = await cookies();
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
