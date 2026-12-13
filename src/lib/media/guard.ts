/**
 * One authorisation rule for every media endpoint.
 *
 * The rule is deliberately in one place: upload, chunk, complete, abort and
 * delete must all agree on who may act, and a second implementation is how a gap
 * creeps in. It is checked against the database-backed session on the server, so
 * neither a hidden field nor a header can stand in for it.
 */
import { getActor } from "@/lib/auth/session";
import type { Actor } from "@/lib/rbac";

export type MediaAuthorisation =
  | { ok: true; actor: Actor }
  | { ok: false; status: number; message: string };

export async function authoriseMediaActor(): Promise<MediaAuthorisation> {
  const actor = await getActor();

  if (!actor) {
    return { ok: false, status: 401, message: "Sign in to upload media." };
  }
  if (actor.role !== "super_admin") {
    return {
      ok: false,
      status: 403,
      message: "Only a Super Administrator can upload or remove event media.",
    };
  }
  if (!actor.mfaEnabled) {
    return {
      ok: false,
      status: 403,
      message: "Two-step verification must be enabled before media can be uploaded.",
    };
  }
  if (actor.mustChangePassword) {
    return {
      ok: false,
      status: 403,
      message: "Set your own password before uploading media.",
    };
  }
  return { ok: true, actor };
}
