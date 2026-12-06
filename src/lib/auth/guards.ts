import { redirect } from "next/navigation";
import { getActor } from "./session";
import {
  type Actor,
  type PermissionKey,
  AuthRequiredError,
  ForbiddenError,
  can,
  isAdminRole,
} from "@/lib/rbac";
import { MFA_SETUP_ROUTE, requiresMfaEnrolment } from "@/lib/governance";

/**
 * Authoritative password-change gate.
 *
 * A temporary credential issued by an administrator (`must_change_password`)
 * must not grant access to anything except the screen that replaces it. This
 * runs in the page guards because middleware cannot reach the database.
 */
export const PASSWORD_CHANGE_ROUTE = "/account/password";

function enforcePasswordChange(actor: Actor): void {
  if (actor.mustChangePassword) redirect(`${PASSWORD_CHANGE_ROUTE}?first=1`);
}

/**
 * Phase 1 addendum: a super admin without MFA cannot use administrative
 * surfaces. Enforced here — server-side, on the database-backed actor — so a
 * direct URL cannot bypass it.
 */
function enforceAdminMfa(actor: Actor): void {
  if (requiresMfaEnrolment(actor)) redirect(`${MFA_SETUP_ROUTE}?required=1`);
}

/** For pages: redirect to sign-in (with return path) instead of throwing. */
export async function requireActor(next = "/portal"): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect(`/login?next=${encodeURIComponent(next)}`);
  enforcePasswordChange(actor);
  return actor;
}

export async function requireAdmin(permission?: PermissionKey): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/login?next=%2Fadmin");
  enforcePasswordChange(actor);
  if (!isAdminRole(actor.role)) redirect("/portal?denied=admin");
  enforceAdminMfa(actor);
  if (permission && !can(actor, permission)) redirect("/admin?denied=1");
  return actor;
}

export async function requireSuperAdmin(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/login?next=%2Fadmin");
  enforcePasswordChange(actor);
  enforceAdminMfa(actor);
  if (actor.role !== "super_admin") redirect("/admin?denied=super");
  return actor;
}

/** For server actions: throw instead of redirect so callers can format an error. */
export async function assertPermission(permission: PermissionKey): Promise<Actor> {
  const actor = await getActor();
  if (!actor) throw new AuthRequiredError();
  if (actor.mustChangePassword) {
    throw new ForbiddenError("Please set your own password before continuing.");
  }
  if (can(actor, permission) && requiresMfaEnrolment(actor)) {
    // Only refused when the permission would actually have been granted, so an
    // unprivileged member sees the ordinary message and learns nothing.
    throw new ForbiddenError(
      "Two-step verification must be enabled before administrative actions can be used.",
    );
  }
  if (!can(actor, permission)) throw new ForbiddenError();
  return actor;
}

/**
 * For server actions that require the protected role itself (creating or
 * removing administrators, settings). Includes the MFA gate, because these
 * actions check the role directly rather than through a permission.
 */
export async function assertSuperAdmin(message = "Only the Head Pastor may do this."): Promise<Actor> {
  const actor = await getActor();
  if (!actor) throw new AuthRequiredError();
  if (actor.mustChangePassword) {
    throw new ForbiddenError("Please set your own password before continuing.");
  }
  if (actor.role !== "super_admin") throw new ForbiddenError(message);
  if (requiresMfaEnrolment(actor)) {
    throw new ForbiddenError(
      "Two-step verification must be enabled before administrative actions can be used.",
    );
  }
  return actor;
}

export async function assertActor(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) throw new AuthRequiredError();
  return actor;
}

export function actionErrorMessage(error: unknown): string {
  if (error instanceof AuthRequiredError) return "Your session has ended. Please sign in again.";
  if (error instanceof ForbiddenError) return error.message;
  if (error instanceof Error) {
    // Never leak database internals to the browser.
    if (/duplicate key|violates|syntax error|relation|column/i.test(error.message)) {
      return "That action could not be completed. Please try again.";
    }
    return error.message;
  }
  return "Something went wrong. Please try again.";
}
