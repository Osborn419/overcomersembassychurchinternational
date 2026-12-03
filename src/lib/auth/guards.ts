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

/** For pages: redirect to sign-in (with return path) instead of throwing. */
export async function requireActor(next = "/portal"): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect(`/login?next=${encodeURIComponent(next)}`);
  return actor;
}

export async function requireAdmin(permission?: PermissionKey): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/login?next=%2Fadmin");
  if (!isAdminRole(actor.role)) redirect("/portal?denied=admin");
  if (permission && !can(actor, permission)) redirect("/admin?denied=1");
  return actor;
}

export async function requireSuperAdmin(): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect("/login?next=%2Fadmin");
  if (actor.role !== "super_admin") redirect("/admin?denied=super");
  return actor;
}

/** For server actions: throw instead of redirect so callers can format an error. */
export async function assertPermission(permission: PermissionKey): Promise<Actor> {
  const actor = await getActor();
  if (!actor) throw new AuthRequiredError();
  if (!can(actor, permission)) throw new ForbiddenError();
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
