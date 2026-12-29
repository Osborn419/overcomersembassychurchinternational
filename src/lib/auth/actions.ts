"use server";

/**
 * Authentication server actions: register, sign in, sign out, password change.
 * All validation is server-side; nothing sensitive is returned to the browser
 * beyond a success flag and a generic error message.
 */
import { redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { q, queryOne, transaction } from "@/lib/db";
import { checkPasswordPolicy, hashPassword, verifyPassword } from "@/lib/security/passwords";
import { rateLimit } from "@/lib/ratelimit";
import { requestContext } from "./session";
import { applySignInStateCookies, createSessionRecord, destroySession, issueSession, revokeAllSessions, getActor } from "./session";
import { consumePasswordReset, requestPasswordReset } from "./password-reset";
import { createGoogleService } from "./google-service";
import { googleConfig } from "./google";
import { siteUrl } from "@/lib/env";
import { recordActivity } from "@/lib/audit";
import { registrationsOpen } from "@/lib/env";

export interface ActionState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
  next?: string;
}

function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

export async function registerAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState> {
  if (!registrationsOpen()) {
    return { ok: false, message: "Registration is currently closed. Please contact the church office." };
  }

  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0] ?? "local";
  const limit = rateLimit(`register:${ip}`, 5, 60 * 30);
  if (!limit.allowed) {
    return { ok: false, message: "Too many attempts. Please try again in a little while." };
  }

  const fullName = String(formData.get("fullName") ?? "").trim();
  const email = normaliseEmail(String(formData.get("email") ?? ""));
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");
  const phone = String(formData.get("phone") ?? "").trim() || null;
  const country = String(formData.get("country") ?? "Ghana").trim() || "Ghana";
  const city = String(formData.get("city") ?? "").trim() || null;
  const consent = formData.get("leaderboardConsent") === "on";
  const acceptTerms = formData.get("acceptTerms") === "on";

  const fieldErrors: Record<string, string> = {};
  if (fullName.length < 2) fieldErrors.fullName = "Please enter your full name.";
  if (!EMAIL_PATTERN.test(email)) fieldErrors.email = "Please enter a valid email address.";
  if (password !== confirm) fieldErrors.confirmPassword = "The passwords do not match.";
  const policy = checkPasswordPolicy(password, [fullName, email.split("@")[0]]);
  if (!policy.ok) fieldErrors.password = policy.problems.join(" ");
  if (!acceptTerms) fieldErrors.acceptTerms = "Please accept the terms and privacy notice.";

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, message: "Please correct the highlighted fields.", fieldErrors };
  }

  const existing = await queryOne("SELECT id FROM profiles WHERE email_normalised = lower($1)", [email]);
  if (existing) {
    // Do not confirm which emails exist beyond what is necessary; registration
    // must remain usable, so we give a clear, standard message.
    return {
      ok: false,
      fieldErrors: { email: "An account with this email already exists. Try signing in instead." },
    };
  }

  const hash = await hashPassword(password);
  const rows = await q<{ id: string }>(
    `INSERT INTO profiles
       (email, password_hash, full_name, display_name, phone, country, city,
        role, status, leaderboard_consent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'member', 'active', $8)
     RETURNING id`,
    [email, hash, fullName, null, phone, country, city, consent],
  );

  const id = rows[0]?.id;
  if (id) {
    await q(
      `INSERT INTO notifications (profile_id, kind, title, body, href)
       VALUES ($1, 'welcome', $2, $3, '/portal/academy')`,
      [
        id,
        "Welcome to the Embassy family",
        "Your account is ready. Start with the Foundation Series in the Teaching Academy, and set your leaderboard preference in your profile at any time.",
      ],
    );
    await issueSession(id, true);
  }

  redirect("/portal?welcome=1");
}

export async function loginAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState> {

  const { ipHash } = await requestContext();
  const email = normaliseEmail(String(formData.get("email") ?? ""));
  const password = String(formData.get("password") ?? "");
  const remember = formData.get("remember") !== "off";
  const totp = String(formData.get("totp") ?? "").trim();
  const recoveryCode = String(formData.get("recoveryCode") ?? "").trim();
  const next = String(formData.get("next") ?? "/portal");

  const ipLimit = rateLimit(`login-ip:${ipHash ?? "unknown"}`, 20, 60 * 15);
  if (!ipLimit.allowed) {
    return { ok: false, message: "Too many sign-in attempts. Please wait 15 minutes and try again." };
  }

  const profile = await queryOne<{
    id: string;
    // Nullable since migration 018: Google-created members have no password
    // until they set one. Password sign-in simply cannot succeed for them.
    password_hash: string | null;
    status: string;
    failed_login_count: number;
    locked_until: string | null;
    role: string;
    full_name: string;
    mfa_enabled: boolean;
    mfa_secret: string | null;
    must_change_password: boolean;
  }>(
    `SELECT id, password_hash, status, failed_login_count, locked_until, role, full_name,
            mfa_enabled, mfa_secret, must_change_password
       FROM profiles WHERE email_normalised = lower($1) LIMIT 1`,
    [email],
  );

  const generic = { ok: false as const, message: "Those details do not match our records." };

  if (!profile) {
    // Constant-ish work: hash anyway to reduce timing signal.
    await hashPassword(password).catch(() => undefined);
    return generic;
  }

  if (profile.locked_until && new Date(profile.locked_until) > new Date()) {
    return {
      ok: false,
      message: "This account is temporarily locked after repeated attempts. Please contact the church office.",
    };
  }

  const valid = profile.password_hash
    ? await verifyPassword(password, profile.password_hash)
    : false;
  if (!valid) {
    const failures = profile.failed_login_count + 1;
    const lock = failures >= 6 ? new Date(Date.now() + 15 * 60 * 1000) : null;
    await q(
      "UPDATE profiles SET failed_login_count = $2, locked_until = $3 WHERE id = $1",
      [profile.id, failures, lock],
    );
    if (lock) {
      await recordActivity(null, {
        action: "auth.locked",
        entityType: "profile",
        entityId: profile.id,
        summary: `Account locked after ${failures} failed attempts`,
      });
    }
    return generic;
  }

  if (profile.status !== "active") {
    return {
      ok: false,
      message:
        profile.status === "pending"
          ? "Your account is awaiting approval from the membership team."
          : "This account is not active. Please contact the church office.",
    };
  }

  if (profile.mfa_enabled) {
    /*
     * Two acceptable second factors, and no weaker alternatives:
     *
     *   1. A 6-digit TOTP code from the authenticator (the normal path).
     *   2. A one-time recovery code, for when the authenticator is unavailable.
     *
     * The password has already been verified above, so recovery codes are a
     * *second* factor here, never a way in on their own. Recovery attempts are
     * rate-limited per account in addition to the per-IP login limit, because a
     * stolen password plus code-guessing is the threat this path creates.
     */
    const { verifyTotp } = await import("@/lib/security/tokens");

    const totpOk = Boolean(profile.mfa_secret) && Boolean(totp) && verifyTotp(profile.mfa_secret!, totp);

    if (!totpOk) {
      if (!recoveryCode) {
        if (!totp) {
          return {
            ok: false,
            message: "Enter the 6-digit code from your authenticator app to continue.",
          };
        }
        return { ok: false, message: "That verification code is not valid. Please try again." };
      }

      // Separate, tighter bucket: 5 recovery attempts per account per 15 minutes.
      const recoveryLimit = rateLimit(`recovery:${profile.id}`, 5, 60 * 15);
      if (!recoveryLimit.allowed) {
        await recordActivity(null, {
          action: "auth.recovery_rate_limited",
          entityType: "profile",
          entityId: profile.id,
          summary: "Recovery-code attempts exceeded the limit",
        });
        return {
          ok: false,
          message: "Too many recovery code attempts. Please wait 15 minutes and try again.",
        };
      }

      const {
        consumeRecoveryCode,
        remainingRecoveryCodes,
        recoveryAttemptAllowed,
        recordRecoveryFailure,
        clearRecoveryAttempts,
      } = await import("@/lib/security/recovery-codes");

      /*
       * Durable throttle. The in-process `rateLimit()` bucket above is per
       * instance, and on serverless each cold start gets a fresh allowance, so
       * it cannot be the only limit on a second factor. This counter lives in
       * the database and is shared by every instance.
       */
      const durable = await recoveryAttemptAllowed(profile.id);
      if (!durable.allowed) {
        await recordActivity(null, {
          action: "auth.recovery_rate_limited",
          entityType: "profile",
          entityId: profile.id,
          summary: "Recovery-code attempts exceeded the durable limit",
        });
        return {
          ok: false,
          message: `Too many recovery code attempts. Please wait ${Math.ceil(
            durable.retryAfterSeconds / 60,
          )} minute(s) and try again.`,
        };
      }

      const used = await consumeRecoveryCode(profile.id, recoveryCode);

      if (!used) {
        await recordRecoveryFailure(profile.id);
        await recordActivity(null, {
          action: "auth.recovery_failed",
          entityType: "profile",
          entityId: profile.id,
          summary: `An invalid recovery code was entered (${durable.remaining} attempt(s) left)`,
        });
        return {
          ok: false,
          message: "That recovery code is not valid, or it has already been used.",
        };
      }

      // Success resets the counter so a legitimate owner is never left throttled.
      await clearRecoveryAttempts(profile.id);

      /*
       * Invalidated immediately (the UPDATE is conditional on `used_at IS NULL`,
       * so a concurrent request loses the race and is rejected). Auditing the
       * remaining count lets the owner see when to regenerate.
       */
      const remaining = await remainingRecoveryCodes(profile.id);
      await recordActivity(null, {
        action: "auth.recovery_used",
        entityType: "profile",
        entityId: profile.id,
        summary: `Signed in with a recovery code; ${remaining} unused code(s) remain`,
      });
    }
  }

  await issueSession(profile.id, remember);
  await recordActivity(
    { id: profile.id, email, fullName: profile.full_name, role: profile.role as never, status: "active", leaderboardConsent: false, mfaEnabled: profile.mfa_enabled, permissions: [] },
    { action: "auth.sign_in", entityType: "profile", entityId: profile.id, summary: "Signed in" },
  );

  // Shared with Google sign-in: denial-only MFA flag + password-change gate.
  await applySignInStateCookies({
    role: profile.role,
    mfaEnabled: profile.mfa_enabled,
    mustChangePassword: profile.must_change_password,
  });

  if (profile.must_change_password) {
    redirect("/account/password?first=1");
  }
  redirect(next.startsWith("/") ? next : "/portal");
}

export async function logoutAction(): Promise<void> {
  const actor = await getActor().catch(() => null);
  if (actor) {
    await recordActivity(actor, { action: "auth.sign_out", entityType: "profile", entityId: actor.id });
  }
  await destroySession();
  redirect("/");
}

export async function changePasswordAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState> {
  const actor = await getActor();
  if (!actor) return { ok: false, message: "Your session has ended. Please sign in again." };

  const current = String(formData.get("currentPassword") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");

  const profile = await queryOne<{ password_hash: string | null }>(
    "SELECT password_hash FROM profiles WHERE id = $1",
    [actor.id],
  );
  /*
   * Google-created accounts have no password to check (migration 018): the
   * signed-in session is the proof, so setting the first password needs no
   * "current" password. Every other account must prove the current one.
   */
  if (!profile || (profile.password_hash && !(await verifyPassword(current, profile.password_hash)))) {
    return { ok: false, fieldErrors: { currentPassword: "Your current password is incorrect." } };
  }
  if (next !== confirm) {
    return { ok: false, fieldErrors: { confirmPassword: "The passwords do not match." } };
  }
  const policy = checkPasswordPolicy(next, [actor.fullName, actor.email.split("@")[0]]);
  if (!policy.ok) return { ok: false, fieldErrors: { newPassword: policy.problems.join(" ") } };

  const hash = await hashPassword(next);
  await q(
    "UPDATE profiles SET password_hash = $2, must_change_password = false, updated_at = now() WHERE id = $1",
    [actor.id, hash],
  );
  await revokeAllSessions(actor.id);
  // Clear the temporary-credential markers now that the account owns its password.
  (await cookies()).delete("oeci_pwchange");
  await recordActivity(actor, {
    action: "auth.password_change",
    entityType: "profile",
    entityId: actor.id,
    summary: "Changed password; all sessions revoked",
  });
  redirect("/login?changed=1");
}

/* ---------------------------------------------------------- password recovery */

const GENERIC_RESET_MESSAGE =
  "If an account with that email exists, we have recorded a reset request. For your security the message does not say whether an account was found. If you are locked out, the church office can issue you a reset link.";

/**
 * Public "forgot password" request. Always answers the same generic message
 * so the form cannot be used to enumerate accounts. Rate-limited per IP and
 * per email; the token (when one is created) is never returned here.
 */
export async function requestPasswordResetAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState> {
  const { ipHash } = await requestContext();
  const email = normaliseEmail(String(formData.get("email") ?? ""));
  const ipLimit = rateLimit(`pwreset-ip:${ipHash ?? "unknown"}`, 5, 60 * 15);
  const emailLimit = rateLimit(`pwreset-email:${email}`, 3, 60 * 15);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    return { ok: false, message: GENERIC_RESET_MESSAGE };
  }
  if (!EMAIL_PATTERN.test(email)) {
    return { ok: false, message: GENERIC_RESET_MESSAGE };
  }
  try {
    const result = await requestPasswordReset(
      { query: { query: (s, p) => q(s, p), exec: async () => undefined } },
      { email, ipHash },
    );
    await recordActivity(null, {
      action: "auth.password_reset_requested",
      entityType: "profile",
      summary: result.created
        ? "Password reset requested (token created; delivery depends on email configuration)"
        : "Password reset requested for an unknown or inactive email (no token created)",
    });
  } catch {
    // Never surface internals; the generic message above stands.
  }
  return { ok: true, message: GENERIC_RESET_MESSAGE };
}

/** Spend a reset token and set the new password. */
export async function resetPasswordAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState> {
  const token = String(formData.get("token") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  const confirm = String(formData.get("confirmPassword") ?? "");
  if (!token) return { ok: false, message: "This reset link is incomplete. Please request a new one." };
  if (next !== confirm) {
    return { ok: false, fieldErrors: { confirmPassword: "The passwords do not match." } };
  }
  const result = await consumePasswordReset(
    {
      query: { query: (s, p) => q(s, p), exec: async () => undefined },
      runTx: (fn) => transaction(fn),
    },
    { token, newPassword: next },
  );
  if (!result.ok) {
    if (result.reason === "weak_password") {
      return { ok: false, fieldErrors: { newPassword: (result.problems ?? []).join(" ") } };
    }
    return {
      ok: false,
      message: "This reset link has expired or has already been used. Please request a new one or contact the church office.",
    };
  }
  await recordActivity(null, {
    action: "auth.password_reset_completed",
    entityType: "profile",
    entityId: result.profileId,
    summary: "Password reset completed; all sessions revoked",
  });
  (await cookies()).delete("oeci_pwchange");
  redirect("/login?changed=1");
}

/* ------------------------------------------------- Google second-factor step */

/**
 * Complete a Google sign-in whose account has MFA enabled. Google proved the
 * identity; the session still requires the authenticator (or a one-time
 * recovery code). The pending token is single-use and burned on any attempt.
 */
export async function googleMfaAction(
  _prev: ActionState | null,
  formData: FormData,
): Promise<ActionState> {
  const pendingToken = String(formData.get("pendingToken") ?? "");
  const totp = String(formData.get("totp") ?? "").trim();
  const recoveryCode = String(formData.get("recoveryCode") ?? "").trim();
  if (!pendingToken) {
    return { ok: false, message: "That sign-in has expired. Please sign in with Google again." };
  }

  const config = googleConfig();
  if (!config.configured || !config.clientId || !config.clientSecret) {
    return { ok: false, message: "Google sign-in is not configured." };
  }
  const service = createGoogleService({
    query: { query: (s, p) => q(s, p), exec: async () => undefined },
    runTx: (fn) => transaction(fn),
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri ?? `${siteUrl()}/api/auth/google/callback`,
    registrationsOpen,
    createSession: (profileId) => createSessionRecord(profileId, true),
  });

  const outcome = await service.completeMfa(pendingToken, { totp, recoveryCode }, async (profileId, proof) => {
    const profile = await queryOne<{ mfa_secret: string | null }>(
      "SELECT mfa_secret FROM profiles WHERE id = $1",
      [profileId],
    );
    if (profile?.mfa_secret && proof.totp) {
      const { verifyTotp } = await import("@/lib/security/tokens");
      if (verifyTotp(profile.mfa_secret, proof.totp)) return true;
    }
    if (proof.recoveryCode) {
      const {
        consumeRecoveryCode,
        recoveryAttemptAllowed,
        recordRecoveryFailure,
        clearRecoveryAttempts,
      } = await import("@/lib/security/recovery-codes");
      const durable = await recoveryAttemptAllowed(profileId);
      if (!durable.allowed) return false;
      const used = await consumeRecoveryCode(profileId, proof.recoveryCode);
      if (!used) {
        await recordRecoveryFailure(profileId);
        return false;
      }
      await clearRecoveryAttempts(profileId);
      return true;
    }
    return false;
  });

  if (outcome.kind !== "session") {
    return { ok: false, message: outcome.kind === "redirect_login" ? outcome.message : "That verification code is not valid. Please try again." };
  }

  const profile = await queryOne<{ role: string; mfa_enabled: boolean; must_change_password: boolean }>(
    "SELECT role, mfa_enabled, must_change_password FROM profiles WHERE id = $1",
    [outcome.profileId],
  );
  const store = await cookies();
  store.set("oeci_session", outcome.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  if (profile) {
    await applySignInStateCookies({
      role: profile.role,
      mfaEnabled: profile.mfa_enabled,
      mustChangePassword: profile.must_change_password,
    });
    if (profile.must_change_password) redirect("/account/password?first=1");
  }
  redirect(outcome.next.startsWith("/") ? outcome.next : "/portal");
}
