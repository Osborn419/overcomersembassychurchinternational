/**
 * Chunked upload from the browser.
 *
 * Why not one request: production runs on Vercel, whose Functions refuse a
 * request body above roughly 4.5 MB before the function is even invoked. A 6 MB
 * poster or a 40 MB video therefore cannot be sent in a single request, however
 * well that works against a local server. This sends the file as parts of at most
 * 3 MB, each its own request, and reports real byte progress within the part being
 * sent rather than a spinner that means nothing.
 *
 * Failure is honest: if any part fails, the client cancels the session so the
 * server keeps no half-upload, and the caller is given a message a person can act
 * on. Nothing here decides whether the file is acceptable — the server validates
 * the assembled bytes again.
 */
import { MEDIA_ACCEPT, MEDIA_LIMITS, formatBytes, kindLabel, type MediaKind } from "@/lib/media/limits";

export type UploadedAsset = { id: string; url: string };

type Progress = (percent: number) => void;

type StartResponse = {
  ok: boolean;
  message?: string;
  session?: { id: string; chunkSize: number; totalChunks: number; declaredSize: number };
};

async function readJson<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function putPart(
  url: string,
  part: Blob,
  onBytes: (loaded: number) => void,
): Promise<{ ok: boolean; message?: string; status: number }> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.responseType = "json";
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onBytes(event.loaded);
    };
    request.onload = () => {
      const body = request.response as { ok?: boolean; message?: string } | null;
      resolve({
        ok: request.status >= 200 && request.status < 300 && body?.ok === true,
        message: body?.message,
        status: request.status,
      });
    };
    request.onerror = () =>
      resolve({
        ok: false,
        status: 0,
        message: "The connection dropped while sending a part of the file.",
      });
    request.send(part);
  });
}

export async function uploadInParts(
  file: File,
  kind: MediaKind,
  onProgress: Progress,
): Promise<{ ok: true; asset: UploadedAsset } | { ok: false; message: string }> {
  /* The same refusals the server will make, made early so nobody waits to be told. */
  if (file.size > MEDIA_LIMITS[kind].bytes) {
    return {
      ok: false,
      message: `“${file.name}” is ${formatBytes(file.size)}. The limit for ${kindLabel(kind)} is ${MEDIA_LIMITS[kind].label}.`,
    };
  }
  if (!MEDIA_ACCEPT[kind].split(",").includes(file.type)) {
    return {
      ok: false,
      message:
        kind === "image"
          ? "Use a JPEG, PNG or WebP image."
          : kind === "audio"
            ? "Use an MP3, M4A, WAV or Ogg audio recording."
            : "Use an MP4 or WebM video.",
    };
  }

  const startResponse = await fetch("/api/admin/media/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, filename: file.name, size: file.size }),
  });
  const started = await readJson<StartResponse>(startResponse);
  if (!startResponse.ok || !started?.ok || !started.session) {
    return {
      ok: false,
      message:
        started?.message ??
        (startResponse.status === 401
          ? "Sign in to upload media."
          : "The upload could not be started. Please try again."),
    };
  }

  const { id, chunkSize, totalChunks } = started.session;
  let cancelled = false;

  onProgress(0);
  for (let index = 0; index < totalChunks; index += 1) {
    const from = index * chunkSize;
    const to = Math.min(file.size, from + chunkSize);
    const part = file.slice(from, to);
    const result = await putPart(
      `/api/admin/media/upload/${id}?index=${index}`,
      part,
      (loaded) => onProgress(Math.min(99, Math.round(((from + loaded) / file.size) * 100))),
    );

    if (!result.ok) {
      cancelled = true;
      await fetch(`/api/admin/media/upload/${id}`, { method: "DELETE" }).catch(() => undefined);
      return {
        ok: false,
        message: result.message ?? "A part of the file failed to upload, so nothing was saved.",
      };
    }
  }
  if (cancelled) return { ok: false, message: "The upload was cancelled." };

  const doneResponse = await fetch(`/api/admin/media/upload/${id}`, { method: "POST" });
  const done = await readJson<{ ok: boolean; message?: string; asset?: UploadedAsset }>(
    doneResponse,
  );
  if (!doneResponse.ok || !done?.ok || !done.asset) {
    await fetch(`/api/admin/media/upload/${id}`, { method: "DELETE" }).catch(() => undefined);
    return { ok: false, message: done?.message ?? "The file could not be stored." };
  }

  onProgress(100);
  return { ok: true, asset: done.asset };
}
