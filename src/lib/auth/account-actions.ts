"use server";

/**
 * Account-security actions: Google unlinking, session revocation, and the
 * administrator-assisted password-reset link.
 *
 * Every action re-checks authority on the server (assertActor /
 * assertPermission) — the page hiding a button is never the control.
 */
import { revalidatePath } from "next/cache";
import { q, queryOne } from "@/lib/db";
import { recordActivity } from "@/lib/audit";
import { getActor } from "./session";
import { assertActor, assertPermission, actionErrorMessage } from "./guards";
import { createPasswordResetToken, passwordResetUrl } from "./password-reset";
import { requestContext } from "./session";

export interface AccountActionState {
  ok: boolean;
  message?: string;
  /** One-time reset URL for the administrator-issued flow only. */
  resetUrl?: string;
}

export interface GoogleIdentitySummary {
  email: string | null;
  linkedAt: string;
}

export async function getGoogleIdentity(profileId: string): Promise<GoogleIdentitySummary | null> {
  const row = await queryOne<{ provider_email: string | null; linked_at: string }>(
    `SELECT provider_email, linked_at FROM external_identities
      WHERE profile_id = $1 AND provider = 'google' AND revoked_at IS NULL LIMIT 1`,
    [profileId],
  );
  return row ? { email: row.provider_email, linkedAt: row.linked_at } : null;
}

export interface SessionSummary {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  userAgent: string | null;
  current: boolean;
}

export async function listUserSessions(profileId: string): Promise<SessionSummary[]> {
  const { hashToken } = await import("@/lib/security/tokens");
  const { cookies } = await import("next/headers");
  const { SESSION_COOKIE } = await import("./session");
  const currentToken = (await cookies()).get(SESSION_COOKIE)?.value;
  const currentHash = currentToken ? hashToken(currentToken) : null;
  const rows = await q<{
    id: string;
    created_at: string;
    last_seen_at: string;
    expires_at: string;
    user_agent: string | null;
    token_hash: string;
  }>(
    `SELECT id, created_at, last_seen_at, expires_at, user_agent, token_hash
       FROM sessions
      WHERE profile_id = $1 AND revoked_at IS NULL AND expires_at > now()
      ORDER BY last_seen_at DESC`,
    [profileId],
  );
  return rows.map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    expiresAt: row.expires_at,
    userAgent: row.user_agent,
    current: currentHash !== null && row.token_hash === currentHash,
  }));
}

/**
 * Unlink Google. Refused for Google-only accounts (no password set): removing
 * the only sign-in method would lock the member out — set a password first.
 * Unlinking is local: Google sign-in stops working here immediately whatever
 * the member's Google permissions page says.
 */
export async function unlinkGoogleAction(
  _prev: AccountActionState | null,
  _formData: FormData,
): Promise<AccountActionState> {
  try {
    const actor = await assertActor();
    const profile = await queryOne<{ password_hash: string | null }>(
      "SELECT password_hash FROM profiles WHERE id = $1",
      [actor.id],
    );
    if (!profile?.password_hash) {
      return {
        ok: false,
        message: "Set a password for this account first, so you are not locked out when Google is unlinked.",
      };
    }
    await q(
      `UPDATE external_identities SET revoked_at = now()
        WHERE profile_id = $1 AND provider = 'google' AND revoked_at IS NULL`,
      [actor.id],
    );
    await recordActivity(actor, {
      action: "auth.google_unlinked",
      entityType: "profile",
      entityId: actor.id,
      summary: "Google identity unlinked from this account",
    });
    revalidatePath("/account/security");
    return { ok: true, message: "Google has been unlinked. You can sign in with your password." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Revoke one of the signed-in member's other sessions. */
export async function revokeSessionAction(formData: FormData): Promise<void> {
  const actor = await assertActor();
  const sessionId = String(formData.get("sessionId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return;
  await q(
    `UPDATE sessions SET revoked_at = now()
      WHERE id = $1 AND profile_id = $2 AND revoked_at IS NULL`,
    [sessionId, actor.id],
  );
  await recordActivity(actor, {
    action: "auth.session_revoked",
    entityType: "profile",
    entityId: actor.id,
    summary: "Revoked one sign-in session",
  });
  revalidatePath("/account/security");
}

/** Revoke every other session, keeping the current one. */
export async function revokeOtherSessionsAction(): Promise<void> {
  const actor = await getActor();
  if (!actor) return;
  const { hashToken } = await import("@/lib/security/tokens");
  const { cookies } = await import("next/headers");
  const { SESSION_COOKIE } = await import("./session");
  const current = (await cookies()).get(SESSION_COOKIE)?.value;
  if (current) {
    await q(
      `UPDATE sessions SET revoked_at = now()
        WHERE profile_id = $1 AND revoked_at IS NULL AND token_hash <> $2`,
      [actor.id, hashToken(current)],
    );
  } else {
    await q(`UPDATE sessions SET revoked_at = now() WHERE profile_id = $1 AND revoked_at IS NULL`, [
      actor.id,
    ]);
  }
  await recordActivity(actor, {
    action: "auth.other_sessions_revoked",
    entityType: "profile",
    entityId: actor.id,
    summary: "Revoked all other sign-in sessions",
  });
  revalidatePath("/account/security");
}

/**
 * Administrator-assisted reset (pre-email-provider path): issues a reset
 * link shown ONCE to an administrator with members.manage, for hand-over to
 * the member through a channel the church already trusts. Audited. The link
 * is never stored in plaintext anywhere.
 */
export async function issuePasswordResetLinkAction(
  _prev: AccountActionState | null,
  formData: FormData,
): Promise<AccountActionState> {
  try {
    const actor = await assertPermission("members.manage");
    const profileId = String(formData.get("profileId") ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(profileId)) {
      return { ok: false, message: "Choose a member first." };
    }
    const target = await queryOne<{ id: string; status: string }>(
      "SELECT id, status FROM profiles WHERE id = $1",
      [profileId],
    );
    if (!target) return { ok: false, message: "Member not found." };
    const { ipHash } = await requestContext();
    const { token } = await createPasswordResetToken(
      { query: { query: (s, p) => q(s, p), exec: async () => undefined } },
      { profileId, ipHash, createdByAdminId: actor.id },
    );
    await recordActivity(actor, {
      action: "auth.password_reset_link_issued",
      entityType: "profile",
      entityId: profileId,
      summary: "Administrator issued a one-time password reset link",
    });
    return {
      ok: true,
      message: "Reset link created. It works once and expires in 30 minutes — copy it now; it will not be shown again.",
      resetUrl: passwordResetUrl(token),
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}
