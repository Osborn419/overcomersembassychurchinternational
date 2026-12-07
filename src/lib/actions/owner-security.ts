"use server";

/**
 * Owner security actions: recovery codes and setup completion.
 *
 * Recovery codes were previously documented as part of owner setup but were
 * never implemented. `markOwnerSetupComplete()` now enforces them, so these
 * actions are the supported way to satisfy that gate.
 *
 * Security properties:
 *   • Only the protected owner can issue or complete setup.
 *   • Plaintext codes are returned once for display and never stored.
 *   • Re-issuing revokes every previous code (see recovery-codes.ts).
 *   • Every privileged action is recorded in the activity log.
 *   • Nothing here creates or elevates an account.
 */
import { getActor } from "@/lib/auth/session";
import type { Actor } from "@/lib/rbac";
import { getOwner, markOwnerSetupComplete, isProtectedOwner } from "@/lib/governance";
import { recordActivity } from "@/lib/audit";
import {
  issueRecoveryCodes,
  remainingRecoveryCodes,
  formatRecoveryCode,
} from "@/lib/security/recovery-codes";

/** Refuse unless the caller is the protected owner. */
async function requireProtectedOwner(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) throw new Error("Please sign in.");
  if (!(await isProtectedOwner(actor.id))) {
    throw new Error("Only the protected owner can manage owner security.");
  }
  return actor;
}

/**
 * Issue a fresh batch of recovery codes.
 *
 * Returns the formatted plaintext codes exactly once. The caller must display
 * them and then discard them; they cannot be retrieved again because only
 * hashes are stored.
 */
export async function generateOwnerRecoveryCodes(): Promise<{
  ok: boolean;
  codes?: string[];
  message?: string;
}> {
  const actor = await requireProtectedOwner();

  try {
    const owner = await getOwner();
    if (!owner) return { ok: false, message: "No protected owner is designated." };

    const { codes } = await issueRecoveryCodes(owner.profileId);

    await recordActivity(actor, {
      action: "owner.recovery_codes_issued",
      entityType: "profile",
      entityId: actor.id,
      // The count is auditable; the codes themselves must never be logged.
      summary: `Issued ${codes.length} recovery codes (previous codes revoked)`,
    });

    return { ok: true, codes: codes.map(formatRecoveryCode) };
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
}

/** How many unused codes remain, so the UI can warn about running low. */
export async function ownerRecoveryCodeStatus(): Promise<{ remaining: number; total: number }> {
  const actor = await requireProtectedOwner();
  const remaining = await remainingRecoveryCodes(actor.id);
  return { remaining, total: 10 };
}

/**
 * Mark owner setup complete.
 *
 * Enforced by `markOwnerSetupComplete()`: the owner must have MFA enrolled and
 * at least one unused recovery code.
 */
export async function completeOwnerSetup(): Promise<{ ok: boolean; message?: string }> {
  const actor = await requireProtectedOwner();

  try {
    await markOwnerSetupComplete(actor.id);
    await recordActivity(actor, {
      action: "owner.setup_complete",
      entityType: "profile",
      entityId: actor.id,
      summary: "Owner setup completed (MFA enrolled, recovery codes issued)",
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
}
