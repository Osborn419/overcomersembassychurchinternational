/**
 * One authorisation rule for every media endpoint.
 *
 * The rule is deliberately in one place: upload, chunk, complete, abort and
 * delete must all agree on who may act, and a second implementation is how a gap
 * creeps in. It is checked against the database-backed session on the server, so
 * neither a hidden field nor a header can stand in for it.
 *
 * The permission is `event.media.manage` rather than "is the Super Admin". An
 * events administrator and a media administrator hold it, because preparing a
 * programme's banner, photographs and video is their work. Holding it does not
 * publish anything: a programme still needs the Super Admin's confirmation
 * (`events.approve`) before a visitor can see it, or the media attached to it.
 */
import { getActor } from "@/lib/auth/session";
import { can, type Actor } from "@/lib/rbac";

export type MediaAuthorisation =
  | { ok: true; actor: Actor }
  | { ok: false; status: number; message: string };

export async function authoriseMediaActor(): Promise<MediaAuthorisation> {
  const actor = await getActor();

  if (!actor) {
    return { ok: false, status: 401, message: "Sign in to manage programme media." };
  }
  /*
   * Uploading bytes is shared by programme media (`event.media.manage`), the
   * audio library (`audio.manage`) and promotions (`promotions.manage`). Holding
   * one lets an administrator
   * create stored assets; *attaching* them is still checked where it happens
   * (`saveEvent` re-checks `event.media.manage`, the audio actions re-check
   * `audio.manage`), so this broader upload gate cannot publish anything.
   */
  if (
    !can(actor, "event.media.manage") &&
    !can(actor, "audio.manage") &&
    !can(actor, "promotions.manage")
  ) {
    return {
      ok: false,
      status: 403,
      message: "You do not have permission to manage programme media.",
    };
  }
  /*
   * Two-step verification is required of the Super Admin for everything, and
   * `requirePermission()` enforces the same rule, so media follows it too.
   */
  if (actor.role === "super_admin" && !actor.mfaEnabled) {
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

/**
 * The same rule for the server action that saves a programme, where there is no
 * HTTP response to shape. Returns whether this actor may write event media; the
 * caller must leave the stored media alone when it returns false, rather than
 * treating silence as "remove everything".
 */
export function canManageEventMedia(actor: Actor | null): boolean {
  if (!actor) return false;
  if (actor.mustChangePassword) return false;
  if (actor.role === "super_admin" && !actor.mfaEnabled) return false;
  return can(actor, "event.media.manage");
}
