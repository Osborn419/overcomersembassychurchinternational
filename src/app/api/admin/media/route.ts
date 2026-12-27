/**
 * Super Administrator media endpoints: small single-request upload, and delete.
 *
 * Why a route handler rather than a server action
 * -----------------------------------------------
 * • Server actions have a configured body-size ceiling and give the browser no
 *   progress events. A route handler accepts the body directly.
 * • It keeps file handling in one place, separate from the event-saving action,
 *   so an upload that fails never leaves a half-saved event behind.
 *
 * Size, honestly
 * --------------
 * The platform, not this code, caps a Function request at roughly 4.5 MB. That is
 * why the browser transfers posters and videos as parts to
 * `/api/admin/media/upload/...` and never relies on this route for a large file.
 * This route still serves small files and the single-request path the tests use.
 *
 * Authorisation
 * -------------
 * Every request is re-checked on the server against the database-backed session:
 * only `super_admin` may upload or delete, and only with two-step verification
 * enrolled. Nothing here trusts a hidden form field, a header or the client's
 * claim about the file's type.
 */
import { authoriseMediaActor } from "@/lib/media/guard";
import {
  deleteAssetIfUnused,
  formatBytes,
  MEDIA_LIMITS,
  saveAsset,
  validateUpload,
  type MediaKind,
} from "@/lib/media/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/* Large files do not come through this route: a Vercel Function cannot accept a
   body above roughly 4.5 MB. The browser sends those as parts to
   /api/admin/media/upload/... instead. This route stays for small files and for
   the direct, single-request upload that the tests exercise. */

export async function POST(request: Request) {
  const gate = await authoriseMediaActor();
  if (!gate.ok) return json({ ok: false, message: gate.message }, gate.status);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, message: "The upload could not be read. Please try again." }, 400);
  }

  const file = form.get("file");
  const declaredKind = String(form.get("kind") ?? "") as MediaKind;
  if (!(file instanceof File)) return json({ ok: false, message: "No file was received." }, 400);
  if (declaredKind !== "image" && declaredKind !== "video" && declaredKind !== "audio") {
    return json({ ok: false, message: "The upload did not say what kind of file it is." }, 400);
  }

  /*
   * A cheap, early refusal so an obviously oversized body is rejected before the
   * bytes are buffered where possible. The authoritative check is on the real
   * decoded length below.
   */
  const limit = MEDIA_LIMITS[declaredKind];
  if (file.size > limit.bytes) {
    return json(
      {
        ok: false,
        message: `That file is ${formatBytes(file.size)}. The limit for ${declaredKind === "image" ? "images" : declaredKind === "audio" ? "audio recordings" : "videos"} is ${limit.label}.`,
      },
      413,
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const check = validateUpload({ bytes, declaredKind, filename: file.name });
  if (!check.ok) return json({ ok: false, message: check.message }, 415);

  try {
    const asset = await saveAsset({
      bytes,
      filename: file.name,
      mimeType: check.mime,
      kind: check.kind,
      uploadedBy: gate.actor.id,
    });
    return json({ ok: true, asset });
  } catch (error) {
    console.error("[media] upload failed", error);
    return json(
      { ok: false, message: "The file could not be stored. Nothing was saved — please try again." },
      500,
    );
  }
}

export async function DELETE(request: Request) {
  const gate = await authoriseMediaActor();
  if (!gate.ok) return json({ ok: false, message: gate.message }, gate.status);

  const id = new URL(request.url).searchParams.get("id") ?? "";
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!UUID.test(id)) return json({ ok: false, message: "Unknown file." }, 400);

  const removed = await deleteAssetIfUnused(id);
  if (!removed) {
    return json(
      {
        ok: false,
        message: "That file is still used by a saved event, so it has been kept.",
      },
      409,
    );
  }
  return json({ ok: true });
}
