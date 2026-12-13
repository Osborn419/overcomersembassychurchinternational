/**
 * Serves stored event media.
 *
 * The row id decides which bytes come back; the filename segment is cosmetic and
 * is ignored, so renaming a file can never serve a different file. Responses are
 * immutable because an asset id is never reused — replacing a poster creates a
 * new id, which is also what stops a browser showing a stale image after a
 * replacement.
 *
 * Range requests are supported because `<video>` needs them: without 206
 * responses the player can download the whole file before it allows seeking.
 */
import { getAsset } from "@/lib/media/store";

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

  const bytes = Buffer.isBuffer(asset.bytes) ? asset.bytes : Buffer.from(asset.bytes);
  const total = bytes.length;
  const etag = `"${asset.checksum}"`;

  const headers = new Headers({
    "Content-Type": asset.mime_type,
    "Cache-Control": "public, max-age=31536000, immutable",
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
