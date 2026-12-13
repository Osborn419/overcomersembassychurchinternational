/**
 * Platform ownership.
 *
 * Overcomers Embassy Church International has exactly **one** protected owner —
 * the Head Pastor. That designation is data (a settings row), not a role, so it
 * cannot be granted by an administrator or conferred by editing a role.
 *
 * Invariants enforced here and by every caller:
 *   • At most one protected owner exists.
 *   • The owner account can never be demoted, suspended, removed, or have its
 *     password reset by anyone else.
 *   • Ownership may only move through an explicit transfer that requires the
 *     current owner's password AND a valid TOTP code.
 *   • The platform is not production-ready until the owner has enrolled MFA and
 *     been issued recovery codes (`ownerSetupComplete`).
 */
import { q, queryOne } from "@/lib/db";

export const OWNER_PROFILE_KEY = "governance.ownerProfileId";
export const OWNER_SETUP_KEY = "governance.ownerSetupComplete";

export interface OwnerRecord {
  profileId: string;
  setupComplete: boolean;
}

async function readSetting(key: string): Promise<string | null> {
  const row = await queryOne<{ value: unknown }>(
    "SELECT value FROM settings WHERE key = $1",
    [key],
  );
  if (!row) return null;
  const value = row.value;
  if (typeof value === "string") return value.replace(/^"|"$/g, "");
  return value == null ? null : String(value);
}

async function writeSetting(key: string, value: string): Promise<void> {
  await q(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}

/** The current protected owner, if one has been designated. */
export async function getOwner(): Promise<OwnerRecord | null> {
  const profileId = await readSetting(OWNER_PROFILE_KEY);
  if (!profileId) return null;
  return { profileId, setupComplete: (await readSetting(OWNER_SETUP_KEY)) === "true" };
}

/**
 * Designate the owner. Refuses if an owner already exists — transferring
 * ownership is a separate, explicitly authorised operation, never an upsert.
 */
export async function designateOwner(profileId: string): Promise<void> {
  const existing = await getOwner();
  if (existing) {
    throw new Error(
      "A protected owner already exists. Ownership can only change through an explicit transfer.",
    );
  }
  const profile = await queryOne<{ id: string; role: string }>(
    "SELECT id, role FROM profiles WHERE id = $1",
    [profileId],
  );
  if (!profile) throw new Error("Profile not found.");
  if (profile.role !== "super_admin") {
    throw new Error("The protected owner must hold the super_admin role.");
  }
  await writeSetting(OWNER_PROFILE_KEY, profileId);
  await writeSetting(OWNER_SETUP_KEY, "false");
}

/**
 * Mark owner setup complete — requires MFA enrolled AND recovery codes issued.
 *
 * The recovery-code half of this gate was previously documented but not
 * enforced: only `mfa_enabled` was checked. That left the protected owner — who
 * cannot be reset by anyone else — one lost authenticator away from permanent
 * lockout. The check below is the documented one.
 */
export async function markOwnerSetupComplete(profileId: string): Promise<void> {
  const owner = await getOwner();
  if (!owner || owner.profileId !== profileId) {
    throw new Error("Only the protected owner can complete owner setup.");
  }
  const row = await queryOne<{ mfa_enabled: boolean }>(
    "SELECT mfa_enabled FROM profiles WHERE id = $1",
    [profileId],
  );
  if (!row?.mfa_enabled) {
    throw new Error("Owner setup cannot complete before multi-factor authentication is enrolled.");
  }

  /*
   * Recovery codes must exist and at least one must still be unused. Imported
   * lazily so this module keeps no hard dependency on the recovery subsystem
   * for callers that only read ownership.
   */
  const { hasUsableRecoveryCodes } = await import("@/lib/security/recovery-codes");
  if (!(await hasUsableRecoveryCodes(profileId))) {
    throw new Error(
      "Owner setup cannot complete before recovery codes are issued. " +
        "Issue them from the owner security page; without them a lost authenticator " +
        "would lock the protected owner out permanently.",
    );
  }

  await writeSetting(OWNER_SETUP_KEY, "true");
}

/** True when this profile is the protected owner. */
export async function isProtectedOwner(profileId: string): Promise<boolean> {
  const owner = await getOwner();
  return owner?.profileId === profileId;
}

/**
 * Guard for destructive operations on an account. Throws when the target is the
 * protected owner. Deliberately signature-compatible with the admin actions so
 * callers cannot forget it.
 */
export async function assertNotProtectedOwner(profileId: string, action: string): Promise<void> {
  if (await isProtectedOwner(profileId)) {
    throw new Error(
      `The Head Pastor's account is protected and cannot be ${action}. Ownership transfer is a separate, audited process.`,
    );
  }
}

/**
 * Record that the protected owner was created. Auditing is best-effort: if the
 * log cannot be written the account still exists and the caller is told, rather
 * than being left with a half-created owner and no explanation.
 */
export async function recordOwnerCreation(
  actor: { id: string; email: string; fullName: string; role: "super_admin"; status: string },
  metadata?: Record<string, unknown>,
): Promise<boolean> {
  const { recordActivity } = await import("@/lib/audit");
  try {
    await recordActivity(
      { ...actor, leaderboardConsent: false, mfaEnabled: false, permissions: [] },
      {
        action: "governance.owner_created",
        entityType: "profile",
        entityId: actor.id,
        summary: "Protected owner created via npm run owner:create",
        metadata,
      },
    );
    return true;
  } catch (error) {
    console.warn("[owner] audit entry could not be written:", (error as Error).message);
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/* Phase 1 addendum — SUPER ADMIN MFA access gate                             */
/* -------------------------------------------------------------------------- */

/**
 * Administrative surfaces must not be reachable with a password alone.
 *
 * The rule: an actor holding `super_admin` whose `profiles.mfa_enabled` is false
 * is confined to enrolment, password change and sign-out. Everything else in
 * `/admin` — pages, server actions, privileged API routes — is refused.
 *
 * The status comes from the database on every request (`getActor()` selects
 * `mfa_enabled` from `profiles`), never from a client-supplied flag.
 *
 * Deliberately applied to `super_admin` only, as approved. Other administrative
 * roles are unaffected by this gate.
 */
export const MFA_SETUP_ROUTE = "/account/security";

/** True when this actor must enrol MFA before using administrative functions. */
export function requiresMfaEnrolment(actor: {
  role: string;
  mfaEnabled: boolean;
} | null | undefined): boolean {
  if (!actor) return false;
  return actor.role === "super_admin" && !actor.mfaEnabled;
}

/**
 * Paths an unenrolled super admin may still reach. Anything not listed here and
 * under a protected prefix is refused. Kept explicit so that adding a new
 * administrative route cannot accidentally become reachable.
 */
export const MFA_SETUP_PATHS = [
  MFA_SETUP_ROUTE,
  "/account/password",
  "/logout",
] as const;

/** True when `pathname` is one of the enrolment/escape-hatch paths. */
export function isMfaSetupPath(pathname: string): boolean {
  return MFA_SETUP_PATHS.some(
    (allowed) => pathname === allowed || pathname.startsWith(`${allowed}/`),
  );
}

/**
 * Owner security posture, for display and for the setup gate.
 *
 * Deliberately a *status*, not an access control decision. Standing between an
 * owner and the security page when their codes run out would create the very
 * lockout recovery codes exist to prevent: they would be unable to reach the
 * page that issues new ones. So the owner keeps full access and is shown a
 * warning; what changes is whether the platform can be called "fully secure".
 */
export interface OwnerSecurityStatus {
  isOwner: boolean;
  mfaEnabled: boolean;
  setupComplete: boolean;
  remainingRecoveryCodes: number;
  /** True only when MFA is on, setup is complete and a usable code remains. */
  fullySecured: boolean;
  /** Human-readable reasons the account is not fully secured. */
  warnings: string[];
}

export async function ownerSecurityStatus(profileId: string): Promise<OwnerSecurityStatus> {
  const owner = await getOwner();
  const isOwner = owner?.profileId === profileId;
  const mfaRow = await queryOne<{ mfa_enabled: boolean }>(
    "SELECT mfa_enabled FROM profiles WHERE id = $1",
    [profileId],
  );
  const mfaEnabled = Boolean(mfaRow?.mfa_enabled);
  const setupComplete = Boolean(owner?.setupComplete);

  let remainingRecoveryCodes = 0;
  if (isOwner) {
    const { remainingRecoveryCodes: remaining } = await import("@/lib/security/recovery-codes");
    remainingRecoveryCodes = await remaining(profileId);
  }

  const warnings: string[] = [];
  if (!mfaEnabled) warnings.push("Two-step verification is not enabled.");
  if (isOwner && remainingRecoveryCodes === 0) {
    warnings.push(
      "No unused recovery codes remain. If you lose your authenticator you will be locked out.",
    );
  }
  if (isOwner && !setupComplete) warnings.push("Owner setup is not marked complete.");

  return {
    isOwner,
    mfaEnabled,
    setupComplete,
    remainingRecoveryCodes,
    fullySecured: mfaEnabled && setupComplete && (!isOwner || remainingRecoveryCodes > 0),
    warnings,
  };
}
