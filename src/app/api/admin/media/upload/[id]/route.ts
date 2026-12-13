/**
 * One part of a chunked upload, its completion, and its cancellation.
 *
 * PUT    /api/admin/media/upload/<session>?index=N  — store one part
 * POST   /api/admin/media/upload/<session>         — assemble and store the file
 * DELETE /api/admin/media/upload/<session>         — abandon the upload
 *
 * Each request carries at most CHUNK_SIZE bytes, which is what keeps every call
 * inside Vercel's request-body ceiling. Ownership is re-checked per request, so a
 * session id is useless to anyone but the administrator it was issued to.
 */
import { authoriseMediaActor } from "@/lib/media/guard";
import { UPLOAD_CHUNKS } from "@/lib/media/limits";
import { abortUpload, completeUpload, putChunk } from "@/lib/media/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const gate = await authoriseMediaActor();
  if (!gate.ok) {
    return Response.json({ ok: false, message: gate.message }, { status: gate.status });
  }

  const { id } = await params;
  if (!UUID.test(id)) {
    return Response.json({ ok: false, message: "Unknown upload." }, { status: 400 });
  }

  const index = Number(new URL(request.url).searchParams.get("index"));
  if (!Number.isInteger(index)) {
    return Response.json({ ok: false, message: "That part number is not valid." }, { status: 400 });
  }

  /* Refuse an over-sized body before reading it, when the length is declared. */
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > UPLOAD_CHUNKS.chunkBytes) {
    return Response.json(
      { ok: false, message: "That part is larger than this uploader allows." },
      { status: 413 },
    );
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await request.arrayBuffer());
  } catch {
    return Response.json({ ok: false, message: "That part could not be read." }, { status: 400 });
  }

  const result = await putChunk({ sessionId: id, actorId: gate.actor.id, index, bytes });
  if (!result.ok) {
    return Response.json({ ok: false, message: result.message }, { status: result.status });
  }
  return Response.json({ ok: true, received: result.received });
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const gate = await authoriseMediaActor();
  if (!gate.ok) {
    return Response.json({ ok: false, message: gate.message }, { status: gate.status });
  }

  const { id } = await params;
  if (!UUID.test(id)) {
    return Response.json({ ok: false, message: "Unknown upload." }, { status: 400 });
  }

  const result = await completeUpload({ sessionId: id, actorId: gate.actor.id });
  if (!result.ok) {
    return Response.json({ ok: false, message: result.message }, { status: result.status });
  }
  return Response.json({ ok: true, asset: result.asset });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const gate = await authoriseMediaActor();
  if (!gate.ok) {
    return Response.json({ ok: false, message: gate.message }, { status: gate.status });
  }

  const { id } = await params;
  if (!UUID.test(id)) {
    return Response.json({ ok: false, message: "Unknown upload." }, { status: 400 });
  }

  const removed = await abortUpload(id, gate.actor.id);
  if (!removed) {
    return Response.json(
      { ok: false, message: "That upload was not found, or it belongs to someone else." },
      { status: 404 },
    );
  }
  return Response.json({ ok: true });
}
