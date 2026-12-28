/**
 * Password recovery tokens (migration 018).
 *
 * • 32-byte random tokens; only SHA-256 hashes are stored.
 *   • Single-use (conditional UPDATE … RETURNING), 30-minute expiry.
 *   • Issuing a new token supersedes every earlier unused one.
 *   • The plaintext token is returned exactly once to the caller that created
 *     it — an email send, or an authorized administrator handing the link to a
 *     member — and is never returned by the public "forgot password" action,
 *     which always answers the same generic message whether the email exists
 *     or not (no account enumeration).
 *
 * Email delivery uses the existing configuredEmailTransport() seam. It is
 * null today (decision X15: no provider/domain yet), so self-service requests
 * are recorded and queued honestly, and the office path uses the
 * administrator-issued link (members.manage, audited).
 */
import type { Queryable } from "@/lib/db";
import { configuredEmailTransport } from "@/lib/messages/email";
import { checkPasswordPolicy, hashPassword } from "@/lib/security/passwords";
import { hashToken, randomToken } from "@/lib/security/tokens";
import { siteUrl } from "@/lib/env";

export const PASSWORD_RESET_TTL_MINUTES = 30;

export function isResetTokenUsable(
  row: { expires_at: string | Date; used_at: string | Date | null },
  now = new Date(),
): boolean {
  if (row.used_at) return false;
  return new Date(row.expires_at).getTime() > now.getTime();
}

export interface CreateResetDeps {
  query: Queryable;
  now?: () => Date;
}

export async function createPasswordResetToken(
  deps: CreateResetDeps,
  input: { profileId: string; ipHash?: string | null; createdByAdminId?: string | null },
): Promise<{ token: string; expiresAt: Date }> {
  const now = deps.now?.() ?? new Date();
  const token = randomToken(32);
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MINUTES * 60_000);
  await deps.query.query(
    `UPDATE password_reset_tokens SET used_at = $2 WHERE profile_id = $1 AND used_at IS NULL`,
    [input.profileId, now],
  );
  await deps.query.query(
    `INSERT INTO password_reset_tokens (profile_id, token_hash, expires_at, ip_hash, created_by_admin_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [input.profileId, hashToken(token), expiresAt, input.ipHash ?? null, input.createdByAdminId ?? null],
  );
  return { token, expiresAt };
}

export function passwordResetUrl(token: string): string {
  return `${siteUrl()}/reset-password?token=${encodeURIComponent(token)}`;
}

/**
 * Request a reset for an email address. Returns whether a token was created
 * (for internal delivery decisions) — callers must not leak this to the
 * browser. Delivery is best-effort through the email seam; when no transport
 * is configured the request is simply recorded (the token expires unused),
 * which is the pre-X15 reality, and the office can issue a link instead.
 */
export async function requestPasswordReset(
  deps: CreateResetDeps,
  input: { email: string; ipHash?: string | null },
): Promise<{ created: boolean; delivered: boolean }> {
  const email = input.email.trim().toLowerCase();
  const rows = await deps.query.query<{ id: string; status: string }>(
    `SELECT id, status FROM profiles WHERE email_normalised = lower($1) LIMIT 1`,
    [email],
  );
  const profile = rows[0];
  if (!profile || profile.status !== "active") {
    return { created: false, delivered: false };
  }
  const { token } = await createPasswordResetToken(deps, {
    profileId: profile.id,
    ipHash: input.ipHash ?? null,
  });
  const transport = configuredEmailTransport();
  if (!transport) return { created: true, delivered: false };
  try {
    await transport.send({
      to: email,
      subject: "Reset your Overcomers Embassy password",
      text: [
        "Someone requested a password reset for your Overcomers Embassy account.",
        "",
        `Use this link within ${PASSWORD_RESET_TTL_MINUTES} minutes:`,
        passwordResetUrl(token),
        "",
        "If this was not you, ignore this message — your password has not changed.",
      ].join("\n"),
      reference: `pw-reset-${profile.id}`,
      idempotencyKey: `pw-reset-${profile.id}-${hashToken(token).slice(0, 16)}`,
    });
    return { created: true, delivered: true };
  } catch {
    return { created: true, delivered: false };
  }
}

export type ConsumeResetResult =
  | { ok: true; profileId: string }
  | { ok: false; reason: "not_found" | "expired_or_used" | "weak_password"; problems?: string[] };

/**
 * Spend a reset token and set a new password atomically. All sessions for the
 * account are revoked — a reset is exactly the moment when other devices
 * must be signed out.
 */
export async function consumePasswordReset(
  deps: { query: Queryable; runTx: <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T>; now?: () => Date },
  input: { token: string; newPassword: string },
): Promise<ConsumeResetResult> {
  const now = deps.now?.() ?? new Date();
  const row = (
    await deps.query.query<{ id: string; profile_id: string; full_name: string; email: string; expires_at: string; used_at: string | null }>(
      `SELECT t.id, t.profile_id, p.full_name, p.email, t.expires_at, t.used_at
         FROM password_reset_tokens t JOIN profiles p ON p.id = t.profile_id
        WHERE t.token_hash = $1 LIMIT 1`,
      [hashToken(input.token)],
    )
  )[0];
  if (!row) return { ok: false, reason: "not_found" };
  if (!isResetTokenUsable(row, now)) return { ok: false, reason: "expired_or_used" };

  const policy = checkPasswordPolicy(input.newPassword, [row.full_name, row.email.split("@")[0]]);
  if (!policy.ok) return { ok: false, reason: "weak_password", problems: policy.problems };

  const hash = await hashPassword(input.newPassword);
  const spent = await deps.runTx(async (tx) => {
    const spentRows = await tx.query<{ profile_id: string }>(
      `UPDATE password_reset_tokens SET used_at = $2
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > $2
        RETURNING profile_id`,
      [hashToken(input.token), now],
    );
    const spentRow = spentRows[0];
    if (!spentRow) return null;
    await tx.query(
      `UPDATE profiles
          SET password_hash = $2, must_change_password = false,
              failed_login_count = 0, locked_until = NULL, updated_at = now()
        WHERE id = $1`,
      [spentRow.profile_id, hash],
    );
    await tx.query(
      `UPDATE sessions SET revoked_at = now() WHERE profile_id = $1 AND revoked_at IS NULL`,
      [spentRow.profile_id],
    );
    return spentRow.profile_id;
  });
  if (!spent) return { ok: false, reason: "expired_or_used" };
  return { ok: true, profileId: spent };
}
