"use server";

import { revalidatePath } from "next/cache";
import { q, queryOne } from "@/lib/db";
import { getActor } from "@/lib/auth/session";
import { assertSuperAdmin } from "@/lib/auth/guards";
import { actionErrorMessage } from "@/lib/auth/guards";
import { recordActivity } from "@/lib/audit";
import {
  type Actor,
  type PermissionKey,
  type RoleKey,
  ForbiddenError,
  ROLE_MAP,
  isAdminRole,
  requirePermission,
} from "@/lib/rbac";
import { hashPassword } from "@/lib/security/passwords";
import { randomToken } from "@/lib/security/tokens";
import { revokeAllSessions } from "@/lib/auth/session";
import { assertNotProtectedOwner } from "@/lib/governance";

export interface AdminState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
  secret?: string;
}

async function actorFor(permission: PermissionKey): Promise<Actor> {
  const actor = await getActor();
  return requirePermission(actor, permission);
}

/* ---------------------------------------------------------------- members */

export async function setMemberStatus(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await actorFor("members.manage");
    const profileId = String(formData.get("profileId") ?? "");
    const status = String(formData.get("status") ?? "");
    if (!["active", "suspended", "pending"].includes(status)) {
      return { ok: false, message: "Unknown status." };
    }
    const target = await queryOne<{ id: string; email: string; role: string }>(
      "SELECT id, email, role FROM profiles WHERE id = $1",
      [profileId],
    );
    if (!target) return { ok: false, message: "Member not found." };
    if (target.role === "super_admin") {
      return { ok: false, message: "The Head Pastor's account cannot be changed here." };
    }
    await q("UPDATE profiles SET status = $2, updated_at = now() WHERE id = $1", [profileId, status]);
    if (status !== "active") await revokeAllSessions(profileId);
    await recordActivity(actor, {
      action: "member.status_change",
      entityType: "profile",
      entityId: profileId,
      summary: `Set ${target.email} to ${status}`,
    });
    revalidatePath("/admin/members");
    return { ok: true, message: `Member marked ${status}.` };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/* ---------------------------------------------------------- administrators */

/**
 * Roles that administrator-management actions may hand out.
 *
 * `super_admin` is deliberately absent. The protected owner is designated once,
 * by `npm run owner:create`, and cannot be created or granted through the admin
 * interface — otherwise any super_admin could mint a second owner and sidestep
 * the single-owner governance rule.
 */
const ASSIGNABLE_ROLES: RoleKey[] = [
  "content_admin",
  "media_admin",
  "quiz_admin",
  "events_admin",
  "membership_admin",
  "finance_admin",
  "pastoral_team",
  "member",
];

/** Create an administrator. SUPER ADMIN only. */
export async function createAdministrator(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await assertSuperAdmin("Only the Head Pastor may create administrators.");
    const fullName = String(formData.get("fullName") ?? "").trim();
    const email = String(formData.get("email") ?? "").trim().toLowerCase();
    const role = String(formData.get("role") ?? "") as RoleKey;

    const fieldErrors: Record<string, string> = {};
    if (fullName.length < 2) fieldErrors.fullName = "Enter the administrator's full name.";
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) fieldErrors.email = "Enter a valid email address.";
    if (!ASSIGNABLE_ROLES.includes(role)) fieldErrors.role = "Choose a role.";
    if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };

    const existing = await queryOne("SELECT id FROM profiles WHERE email_normalised = lower($1)", [email]);
    if (existing) {
      return { ok: false, fieldErrors: { email: "An account with this email already exists." } };
    }

    // A one-time password shown once to the Head Pastor; the administrator must
    // change it at first sign-in.
    const temporary = `Oeci-${randomToken(6)}`;
    const hash = await hashPassword(temporary);

    const rows = await q<{ id: string }>(
      `INSERT INTO profiles (email, password_hash, full_name, role, status, country, must_change_password)
       VALUES ($1, $2, $3, $4, 'active', 'Ghana', true) RETURNING id`,
      [email, hash, fullName, role],
    );

    await recordActivity(actor, {
      action: "admin.create",
      entityType: "profile",
      entityId: rows[0]?.id,
      summary: `Created ${ROLE_MAP.get(role)?.label ?? role} account for ${email}`,
      metadata: { role },
    });

    revalidatePath("/admin/administrators");
    return {
      ok: true,
      message: `Administrator created. Share this one-time password securely — it is shown only once and must be changed at first sign-in.`,
      secret: temporary,
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Change an administrator's role. SUPER ADMIN only. */
export async function changeAdministratorRole(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await assertSuperAdmin("Only the Head Pastor may change administrator roles.");
    const profileId = String(formData.get("profileId") ?? "");
    const role = String(formData.get("role") ?? "") as RoleKey;
    if (!ASSIGNABLE_ROLES.includes(role)) return { ok: false, message: "Unknown role." };
    if (profileId === actor.id) {
      return { ok: false, message: "You cannot change your own role." };
    }

    const target = await queryOne<{ email: string; role: string }>(
      "SELECT email, role FROM profiles WHERE id = $1",
      [profileId],
    );
    if (!target) return { ok: false, message: "Account not found." };
    await assertNotProtectedOwner(profileId, "demoted or re-roled");

    await q("UPDATE profiles SET role = $2, updated_at = now() WHERE id = $1", [profileId, role]);
    await revokeAllSessions(profileId);
    await recordActivity(actor, {
      action: "admin.role_change",
      entityType: "profile",
      entityId: profileId,
      summary: `Changed ${target.email} from ${target.role} to ${role}`,
      metadata: { from: target.role, to: role },
    });
    revalidatePath("/admin/administrators");
    return { ok: true, message: `Role updated to ${ROLE_MAP.get(role)?.label ?? role}. Their sessions were ended.` };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Remove administrative privileges (reverts the account to member). */
export async function removeAdministrator(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await assertSuperAdmin("Only the Head Pastor may remove administrators.");
    const profileId = String(formData.get("profileId") ?? "");
    if (profileId === actor.id) return { ok: false, message: "You cannot remove your own access." };

    const target = await queryOne<{ email: string; role: string }>(
      "SELECT email, role FROM profiles WHERE id = $1",
      [profileId],
    );
    if (!target) return { ok: false, message: "Account not found." };
    await assertNotProtectedOwner(profileId, "removed");

    await q("UPDATE profiles SET role = 'member', updated_at = now() WHERE id = $1", [profileId]);
    await revokeAllSessions(profileId);
    await recordActivity(actor, {
      action: "admin.remove",
      entityType: "profile",
      entityId: profileId,
      summary: `Removed administrator access from ${target.email} (was ${target.role})`,
    });
    revalidatePath("/admin/administrators");
    return { ok: true, message: "Administrator access removed. The account remains a member." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Reset an administrator's password, returning a one-time temporary password. */
export async function resetAdministratorPassword(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await assertSuperAdmin("Only the Head Pastor may reset administrator credentials.");
    const profileId = String(formData.get("profileId") ?? "");
    if (profileId === actor.id) {
      return { ok: false, message: "Use “Change password” in your own profile instead." };
    }
    const target = await queryOne<{ email: string }>("SELECT email FROM profiles WHERE id = $1", [
      profileId,
    ]);
    if (!target) return { ok: false, message: "Account not found." };
    // Nobody may reset the Head Pastor's password; that would hand over the
    // owner account without a transfer of ownership.
    await assertNotProtectedOwner(profileId, "have its password reset");

    const temporary = `Oeci-${randomToken(6)}`;
    await q(
      "UPDATE profiles SET password_hash = $2, must_change_password = true, updated_at = now() WHERE id = $1",
      [profileId, await hashPassword(temporary)],
    );
    await revokeAllSessions(profileId);
    await recordActivity(actor, {
      action: "admin.password_reset",
      entityType: "profile",
      entityId: profileId,
      summary: `Reset credentials for ${target.email}`,
    });
    return { ok: true, message: "Temporary password issued. Shown once:", secret: temporary };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/* --------------------------------------------------------------- settings */

export async function saveSettings(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await actorFor("settings.manage");
    const timezone = String(formData.get("timezone") ?? "Africa/Accra");
    const participation = Number(formData.get("participationPoints") ?? 10);
    const perfect = Number(formData.get("perfectBonus") ?? 50);
    const firstPass = Number(formData.get("firstAttemptPassBonus") ?? 20);
    const minimumPoints = Number(formData.get("minimumPoints") ?? 10);
    const publicByDefault = formData.get("publicByDefault") === "on";
    const registrations = formData.get("registrationsOpen") === "on";

    const ints = [participation, perfect, firstPass, minimumPoints];
    if (ints.some((value) => !Number.isInteger(value) || value < 0 || value > 1000)) {
      return { ok: false, message: "Point values must be whole numbers between 0 and 1000." };
    }
    try {
      new Intl.DateTimeFormat("en-GB", { timeZone: timezone });
    } catch {
      return { ok: false, message: "That timezone is not recognised." };
    }

    const upsert = async (key: string, value: unknown) => {
      await q(
        `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [key, JSON.stringify(value)],
      );
    };

    await upsert("reporting.timezone", timezone);
    await upsert("scoring.rules", {
      participationPoints: participation,
      perfectBonus: perfect,
      firstAttemptPassBonus: firstPass,
      timezone,
    });
    await upsert("recognition.minimumPoints", minimumPoints);
    await upsert("privacy.publicByDefault", publicByDefault);
    await upsert("registrations.open", registrations);

    await recordActivity(actor, {
      action: "settings.update",
      entityType: "settings",
      summary: "Updated scoring, timezone and registration settings",
      metadata: { timezone, participation, perfect, firstPass, minimumPoints },
    });

    revalidatePath("/admin/settings");
    return { ok: true, message: "Settings saved." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}
