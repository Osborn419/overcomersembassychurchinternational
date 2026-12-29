/**
 * Serves stored event media.
 *
 * The row id decides which bytes come back; the filename segment is cosmetic and
 * is ignored, so renaming a file can never serve a different file. Responses are
 * immutable for video because an asset id is never reused — replacing a poster
 * creates a new id. Audio and artwork revalidate (or stay private) because
 * their publication state can change, including when a legacy asset gains a link.
 *
 * Range requests are supported because `<video>` needs them: without 206
 * responses the player can download the whole file before it allows seeking.
 */
import { getAsset } from "@/lib/media/store";
import { q } from "@/lib/db";
import { getActor } from "@/lib/auth/session";
import { can } from "@/lib/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; name: string }> },
) {
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });

  const asset = await getAsset(id);
  if (!asset) return new Response("Not found", { status: 404 });

  /*
   * Unpublished audio, unapproved campaign artwork and draft event media are
   * private. An asset can have more than one owner: any genuinely public link
   * makes the bytes public, otherwise every private kind of link needs its own
   * administrator preview permission. Newly uploaded but still-unlinked assets
   * also require a media-manager preview; legacy unlinked rows retain the
   * existing unguessable-UUID behaviour.
   *
   * Audio and artwork cannot use a year-long public cache entry: a campaign can
   * move from scheduled to live to archived without changing the asset id.
   * Public responses revalidate; private previews are never stored publicly.
   */
  let cacheControl = asset.kind === "audio" || asset.kind === "image"
    ? "public, no-cache"
    : "public, max-age=31536000, immutable";
  let hasLinks = false;
  let hasPrivateLink = false;
  let isPublic = false;
  let requiredLinkPermissions: ("audio.manage" | "promotions.manage" | "event.media.manage")[] = [];
  if (asset.kind === "audio" || asset.kind === "image") {
    const audioLinks = await q<{ is_published: boolean }>(
      `SELECT is_published FROM audio_recordings
        WHERE asset_id = $1 OR cover_asset_id = $1`,
      [id],
    ).catch(() => null);
    /* A missing/out-of-date audio schema must not turn private media back into
       a public UUID endpoint. */
    if (audioLinks === null) return new Response("Not found", { status: 404 });

    let promotionLinks: { is_public: boolean }[] = [];
    let eventLinks: { is_public: boolean }[] = [];
    if (asset.kind === "image") {
      const promotions = await q<{ is_public: boolean }>(
        `SELECT (
           approval_status = 'approved' AND archived_at IS NULL
           AND (starts_at IS NULL OR starts_at <= now())
           AND (ends_at IS NULL OR ends_at > now())
         ) AS is_public
         FROM promotion_campaigns WHERE media_asset_id = $1`,
        [id],
      ).catch(() => null);
      const events = await q<{ is_public: boolean }>(
        `SELECT (
           e.is_published AND e.content_status = 'verified'
           AND e.approval_status = 'approved' AND e.starts_at IS NOT NULL
         ) AS is_public
         FROM event_media m JOIN events e ON e.id = m.event_id
         WHERE m.asset_id = $1`,
        [id],
      ).catch(() => null);
      /* A missing/out-of-date link schema must fail closed. */
      if (promotions === null || events === null) {
        return new Response("Not found", { status: 404 });
      }
      promotionLinks = promotions;
      eventLinks = events;
    }

    const publicAudio = audioLinks.some((link) => link.is_published);
    const publicPromotion = promotionLinks.some((link) => link.is_public);
    const publicEvent = eventLinks.some((link) => link.is_public);
    const privateAudio = audioLinks.length > 0 && !publicAudio;
    const privatePromotion = promotionLinks.length > 0 && !publicPromotion;
    const privateEvent = eventLinks.length > 0 && !publicEvent;
    hasLinks = audioLinks.length + promotionLinks.length + eventLinks.length > 0;
    hasPrivateLink = privateAudio || privatePromotion || privateEvent;
    isPublic = publicAudio || publicPromotion || publicEvent;
    requiredLinkPermissions = [
      ...(privateAudio ? ["audio.manage" as const] : []),
      ...(privatePromotion ? ["promotions.manage" as const] : []),
      ...(privateEvent ? ["event.media.manage" as const] : []),
    ];
  }

  /*
   * Apply the same rule to every media kind. In particular, completing an
   * unlinked upload must not make its owned bytes public merely because there
   * is no link row to inspect. Legacy unlinked rows keep their old UUID behavior.
   */
  const privateUpload = !hasLinks && asset.uploaded_by !== null;
  if ((hasPrivateLink || privateUpload) && !isPublic) {
    const actor = await getActor().catch(() => null);
    const mayPreview = (permission: "audio.manage" | "promotions.manage" | "event.media.manage") =>
      actor !== null && !actor.mustChangePassword &&
      (actor.role !== "super_admin" || actor.mfaEnabled) && can(actor, permission);
    /* Every private link needs its own permission; an owned unlinked upload
       needs any media-manager role. */
    const mayUseLinks = requiredLinkPermissions.every((permission) => mayPreview(permission));
    const mayUseUpload = !privateUpload ||
      mayPreview("audio.manage") || mayPreview("event.media.manage") || mayPreview("promotions.manage");
    if (!actor || !mayUseLinks || !mayUseUpload) {
      return new Response("Not found", { status: 404 });
    }
    cacheControl = "private, no-store";
  } else if (hasLinks) {
    cacheControl = "public, no-cache";
  }

  const bytes = Buffer.isBuffer(asset.bytes) ? asset.bytes : Buffer.from(asset.bytes);
  const total = bytes.length;
  const etag = `"${asset.checksum}"`;

  const headers = new Headers({
    "Content-Type": asset.mime_type,
    "Cache-Control": cacheControl,
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `inline; filename="${asset.filename.replace(/"/g, "")}"`,
    /* Uploaded files are never allowed to run as a page. */
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'; sandbox",
  });

  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }

  const range = request.headers.get("range");
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (match) {
      const hasStart = match[1] !== "";
      const hasEnd = match[2] !== "";
      let start = hasStart ? Number(match[1]) : 0;
      let end = hasEnd ? Number(match[2]) : total - 1;
      if (!hasStart && hasEnd) {
        // Suffix form: the last N bytes.
        start = Math.max(0, total - Number(match[2]));
        end = total - 1;
      }
      if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < total) {
        end = Math.min(end, total - 1);
        const chunk = bytes.subarray(start, end + 1);
        headers.set("Accept-Ranges", "bytes");
        headers.set("Content-Range", `bytes ${start}-${end}/${total}`);
        headers.set("Content-Length", String(chunk.length));
        return new Response(toArrayBuffer(chunk), { status: 206, headers });
      }
      headers.set("Content-Range", `bytes */${total}`);
      return new Response(null, { status: 416, headers });
    }
  }

  headers.set("Accept-Ranges", "bytes");
  headers.set("Content-Length", String(total));
  return new Response(toArrayBuffer(bytes), { status: 200, headers });
}

/** A plain ArrayBuffer copy, which every runtime accepts as a response body. */
function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.length);
  copy.set(view);
  return copy.buffer;
}
