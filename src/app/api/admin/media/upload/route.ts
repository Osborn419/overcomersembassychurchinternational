/**
 * Start a chunked upload.
 *
 * The browser tells the server what it intends to send (kind, filename, size) and
 * receives a session plus the chunk size to use. Nothing is stored as a file at
 * this point — only a session row bound to this administrator, which expires.
 */
import { authoriseMediaActor } from "@/lib/media/guard";
import { createUploadSession } from "@/lib/media/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const gate = await authoriseMediaActor();
  if (!gate.ok) {
    return Response.json({ ok: false, message: gate.message }, { status: gate.status });
  }

  let body: { kind?: unknown; filename?: unknown; size?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ ok: false, message: "The upload request could not be read." }, { status: 400 });
  }

  const kind = body.kind;
  const filename = body.filename;
  const size = body.size;

  if (kind !== "image" && kind !== "video" && kind !== "audio") {
    return Response.json(
      { ok: false, message: "The upload did not say what kind of file it is." },
      { status: 400 },
    );
  }
  if (typeof filename !== "string" || filename.trim().length === 0) {
    return Response.json({ ok: false, message: "The file has no name." }, { status: 400 });
  }
  if (typeof size !== "number") {
    return Response.json({ ok: false, message: "The upload did not say how large the file is." }, { status: 400 });
  }

  const result = await createUploadSession({
    actorId: gate.actor.id,
    kind,
    filename,
    declaredSize: size,
  });

  if (!result.ok) {
    return Response.json({ ok: false, message: result.message }, { status: 413 });
  }

  return Response.json({ ok: true, session: result.session });
}
