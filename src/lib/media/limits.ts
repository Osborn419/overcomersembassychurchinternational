/**
 * Media rules shared by the browser and the server.
 *
 * Nothing in this file imports a database or a Node built-in, because the admin
 * uploader uses exactly the same limits and sniffing code as the server. That is
 * what stops the two drifting apart: the browser refuses an oversized or
 * mistyped file before sending it, and the server repeats the identical check on
 * the bytes it actually received.
 */
export type MediaKind = "image" | "video" | "audio";

/** Applied identically on the client (`event-media.tsx`) and on the server. */
export const MEDIA_LIMITS = {
  image: { bytes: 6 * 1024 * 1024, label: "6 MB" },
  video: { bytes: 40 * 1024 * 1024, label: "40 MB" },
  /** A full recorded message: spoken audio compresses far below video. */
  audio: { bytes: 60 * 1024 * 1024, label: "60 MB" },
  /** A poster/flyer, plus the photographs on the event page. */
  photosPerEvent: 12,
} as const;

/**
 * Chunked transfer.
 *
 * Vercel refuses a Function request body above roughly 4.5 MB before the function
 * is invoked, so a 6 MB poster or a 40 MB video cannot be sent in one request on
 * the production host. Files are therefore split into chunks and posted one at a
 * time; the database assembles them. 3 MB leaves room for headers and multipart
 * overhead inside the platform's ceiling.
 */
export const UPLOAD_CHUNKS = {
  chunkBytes: 3 * 1024 * 1024,
  /** 40 MB / 3 MB = 14; 64 leaves headroom without allowing unbounded sessions. */
  maxChunks: 64,
} as const;

export type ChunkPlan =
  | { ok: true; totalChunks: number; chunkSize: number }
  | { ok: false; message: string };

/** Decide how a file will be transferred, or refuse it before anything moves. */
export function planChunks(size: number, kind: MediaKind): ChunkPlan {
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, message: "That file is empty." };
  }
  const limit = MEDIA_LIMITS[kind];
  if (size > limit.bytes) {
    return {
      ok: false,
      message: `That file is ${formatBytes(size)}. The limit for ${kindLabel(kind)} is ${limit.label}.`,
    };
  }
  const totalChunks = Math.ceil(size / UPLOAD_CHUNKS.chunkBytes);
  if (totalChunks > UPLOAD_CHUNKS.maxChunks) {
    return { ok: false, message: "That file needs more parts than this uploader allows." };
  }
  return { ok: true, totalChunks, chunkSize: UPLOAD_CHUNKS.chunkBytes };
}

export const MEDIA_ACCEPT: Record<MediaKind, string> = {
  image: "image/jpeg,image/png,image/webp",
  video: "video/mp4,video/webm",
  audio: "audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/wave,audio/ogg",
};

/** Human label for a media kind, used in refusal messages. */
function kindArticle(kind: MediaKind): string {
  return kind === "audio" ? "audio" : kind === "video" ? "a video" : "an image";
}

export function kindLabel(kind: MediaKind): string {
  return kind === "image" ? "images" : kind === "video" ? "videos" : "audio recordings";
}

export const EXTENSION_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/wav": "wav",
  "audio/ogg": "ogg",
};

export const SUPPORTED_MIME = Object.keys(EXTENSION_BY_MIME);

/**
 * Identify a file from its own bytes.
 *
 * Only the four formats the site can actually display are recognised. Everything
 * else returns `null` and is refused with a message naming the accepted formats.
 */
export function sniffMediaType(bytes: Uint8Array): { kind: MediaKind; mime: string } | null {
  if (bytes.length < 12) return null;

  // JPEG: SOI marker followed by any segment marker.
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { kind: "image", mime: "image/jpeg" };
  }
  // PNG: the 8-byte signature.
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((byte, index) => bytes[index] === byte)) {
    return { kind: "image", mime: "image/png" };
  }
  // WebP: RIFF container with a WEBP brand.
  const ascii = (start: number, end: number) =>
    String.fromCharCode(...Array.from(bytes.slice(start, end)));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
    return { kind: "image", mime: "image/webp" };
  }
  // MP3: an ID3 tag, or an MPEG audio frame sync (11 bits set).
  if (ascii(0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) {
    return { kind: "audio", mime: "audio/mpeg" };
  }
  // WAV: RIFF container with a WAVE brand (checked after WebP above).
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") {
    return { kind: "audio", mime: "audio/wav" };
  }
  // Ogg container (Vorbis/Opus): the "OggS" capture pattern.
  if (ascii(0, 4) === "OggS") {
    return { kind: "audio", mime: "audio/ogg" };
  }
  // MP4 / M4V / M4A: ISO base media file format — size then 'ftyp' then a brand.
  // Audio brands (M4A/M4B/M4P) are recordings; everything else is video. The
  // generic mp42 brand is treated as video, as before, to avoid reclassifying
  // existing programme videos.
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (brand === "M4A " || brand === "M4B " || brand === "M4P ") {
      return { kind: "audio", mime: "audio/mp4" };
    }
    return { kind: "video", mime: "video/mp4" };
  }
  // WebM: EBML header.
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { kind: "video", mime: "video/webm" };
  }
  return null;
}

export type UploadCheck =
  | { ok: true; kind: MediaKind; mime: string; extension: string }
  | { ok: false; message: string };

/**
 * Full server-side gate for one uploaded file: non-empty, recognised by magic
 * bytes, matching the kind the form said it was, and within the size limit for
 * that kind.
 */
export function validateUpload(input: {
  bytes: Uint8Array;
  declaredKind: MediaKind;
  filename: string;
}): UploadCheck {
  const { bytes, declaredKind, filename } = input;

  if (!filename.trim()) return { ok: false, message: "The file has no name." };
  if (bytes.length === 0) return { ok: false, message: "That file is empty." };

  const sniffed = sniffMediaType(bytes);
  if (!sniffed) {
    return {
      ok: false,
      message:
        "That file type is not accepted. Use a JPEG, PNG or WebP image, an MP4 or WebM video, or an MP3, M4A, WAV or Ogg audio recording.",
    };
  }
  if (sniffed.kind !== declaredKind) {
    return {
      ok: false,
      message:
        sniffed.kind === "image"
          ? `That is an image, not ${kindArticle(declaredKind)}. Choose it as a poster or photograph instead.`
          : sniffed.kind === "video"
            ? `That is a video, not ${kindArticle(declaredKind)}. Add it as the event video instead.`
            : `That is an audio recording, not ${kindArticle(declaredKind)}. Add it in the audio library instead.`,
    };
  }

  const limit = MEDIA_LIMITS[sniffed.kind];
  if (bytes.length > limit.bytes) {
    return {
      ok: false,
      message: `That file is ${formatBytes(bytes.length)}. The limit for ${kindLabel(sniffed.kind)} is ${limit.label}.`,
    };
  }

  return {
    ok: true,
    kind: sniffed.kind,
    mime: sniffed.mime,
    extension: EXTENSION_BY_MIME[sniffed.mime] ?? "bin",
  };
}

/** The file extension used in the stored filename for a sniffed MIME type. */
export function extensionForMime(mime: string): string {
  return EXTENSION_BY_MIME[mime] ?? "bin";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A filename safe for a URL path and for a database row. */
export function safeFilename(filename: string, extension: string): string {
  const base = filename
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "file"}.${extension}`;
}

/** The public URL for a stored asset. Stable: the id decides the bytes. */
export function mediaUrl(asset: { id: string; filename: string }): string {
  return `/media/${asset.id}/${encodeURIComponent(asset.filename)}`;
}

