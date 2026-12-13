/**
 * Super Administrator media upload endpoint.
 *
 * Why a route handler rather than a server action
 * ----------------------------------------------
 * • Server actions have a configured body-size ceiling and give the browser no
 *   progress events. A route handler accepts the multipart body directly, and the
 *   client posts it with `XMLHttpRequest` so a large video shows real progress
 *   instead of an indeterminate spinner.
 * • It keeps file handling in one place, separate from the event-saving action,
 *   so an upload that fails never leaves a half-saved event behind.
 *
 * Authorisation
 * -------------
 * Every request is re-checked on the server against the database-backed session:
 * only `super_admin` may upload or delete, and only with two-step verification
 * enrolled. Nothing here trusts a hidden form field, a header or the client's
 * claim about the file's type.
 */
import { getActor } from "@/lib/auth/session";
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

async function authorised() {
  const actor = await getActor();
  if (!actor) return { error: json({ ok: false, message: "Sign in to upload media." }, 401) };
  if (actor.role !== "super_admin") {
    return {
      error: json(
        { ok: false, message: "Only a Super Administrator can upload or remove event media." },
        403,
      ),
    };
  }
  if (!actor.mfaEnabled) {
    return {
      error: json(
        {
          ok: false,
          message: "Two-step verification must be enabled before media can be uploaded.",
        },
        403,
      ),
    };
  }
  if (actor.mustChangePassword) {
    return {
      error: json({ ok: false, message: "Set your own password before uploading media." }, 403),
    };
  }
  return { actor };
}

export async function POST(request: Request) {
  const gate = await authorised();
  if (gate.error) return gate.error;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, message: "The upload could not be read. Please try again." }, 400);
  }

  const file = form.get("file");
  const declaredKind = String(form.get("kind") ?? "") as MediaKind;
  if (!(file instanceof File)) return json({ ok: false, message: "No file was received." }, 400);
  if (declaredKind !== "image" && declaredKind !== "video") {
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
        message: `That file is ${formatBytes(file.size)}. The limit for ${
          declaredKind === "image" ? "images" : "videos"
        } is ${limit.label}.`,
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
  const gate = await authorised();
  if (gate.error) return gate.error;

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
