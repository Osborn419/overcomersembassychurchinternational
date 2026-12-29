/**
 * Event and programme media: validation, storage and linking.
 *
 * Design rules this module exists to enforce
 * ------------------------------------------
 * 1. **The browser is never trusted.** The file's type is decided from its magic
 *    bytes, not from the `Content-Type` or the extension the browser sends. A
 *    `.jpg` that is really a PDF, an SVG (which can carry script) or an HTML file
 *    is refused rather than stored.
 * 2. **Size is checked before anything is written.** Both client and server apply
 *    the same limits, and the server re-applies them regardless of what the
 *    client claimed.
 * 3. **Bytes live in the database the church already has.** See the note above
 *    `EVENT_MEDIA` in `src/lib/db/schema.ts`. No new secret or bucket is needed,
 *    so the upload button works in production today instead of failing in a way
 *    the church cannot see from the outside.
 * 4. **Deleting is safe.** An asset is only removed from storage once no event
 *    references it, so replacing a poster cannot blank a page elsewhere.
 */
import { createHash } from "node:crypto";
import { q, queryOne, transaction, type Queryable } from "@/lib/db";
import {
  MEDIA_LIMITS,
  extensionForMime,
  mediaUrl,
  planChunks,
  safeFilename,
  validateUpload,
  type MediaKind,
} from "@/lib/media/limits";

/** The pure rules live in `limits.ts` so the browser can apply them too. */
export * from "@/lib/media/limits";


/**
 * A `bytea` parameter, as bytes.
 *
 * It must be a Buffer/Uint8Array and NOT a JSON string or a hex string: both
 * drivers bind binary parameters directly, and `normaliseParams()` now passes
 * Uint8Array values through instead of JSON-encoding them.
 */
export function toBytes(bytes: Uint8Array): Buffer {
  /* A plain copy, so a subarray view cannot be resized underneath the driver. */
  return Buffer.from(bytes);
}

export type StoredAsset = {
  id: string;
  filename: string;
  mimeType: string;
  kind: MediaKind;
  byteSize: number;
  url: string;
};

export type AssetRow = {
  id: string;
  filename: string;
  mime_type: string;
  kind: MediaKind;
  byte_size: number;
  checksum: string;
  bytes: Uint8Array | Buffer;
  uploaded_by: string | null;
};

function toStoredAsset(row: {
  id: string;
  filename: string;
  mime_type: string;
  kind: MediaKind;
  byte_size: number;
}): StoredAsset {
  return {
    id: row.id,
    filename: row.filename,
    mimeType: row.mime_type,
    kind: row.kind,
    byteSize: Number(row.byte_size),
    url: mediaUrl(row),
  };
}

/** Store validated bytes. Never call this before `validateUpload()` passes. */
export async function saveAsset(input: {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
  kind: MediaKind;
  uploadedBy: string | null;
}): Promise<StoredAsset> {
  const checksum = createHash("sha256").update(input.bytes).digest("hex");
  const extension = extensionForMime(input.mimeType);
  const filename = safeFilename(input.filename, extension);

  const row = await queryOne<{
    id: string;
    filename: string;
    mime_type: string;
    kind: MediaKind;
    byte_size: number;
  }>(
    `INSERT INTO media_assets (filename, mime_type, kind, byte_size, checksum, bytes, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, filename, mime_type, kind, byte_size`,
    [
      filename,
      input.mimeType,
      input.kind,
      input.bytes.length,
      checksum,
      toBytes(input.bytes),
      input.uploadedBy,
    ],
  );
  if (!row) throw new Error("The file could not be stored.");
  return toStoredAsset(row);
}

export async function getAsset(id: string): Promise<AssetRow | null> {
  const row = await queryOne<AssetRow>(
    `SELECT id, filename, mime_type, kind, byte_size, checksum, bytes, uploaded_by FROM media_assets WHERE id = $1`,
    [id],
  );
  return row ?? null;
}

/** True when any event, audio recording or promotion still points at this asset. */
export async function assetInUse(id: string): Promise<boolean> {
  const row = await queryOne<{ n: number }>(
    `SELECT (
       (SELECT COUNT(*)::int FROM event_media WHERE asset_id = $1)
       + (SELECT COUNT(*)::int FROM audio_recordings
           WHERE asset_id = $1 OR cover_asset_id = $1)
       + (SELECT COUNT(*)::int FROM promotion_campaigns WHERE media_asset_id = $1)
     ) AS n`,
    [id],
  );
  return Number(row?.n ?? 0) > 0;
}

/**
 * Delete an asset only when nothing references it. Returns whether it was
 * removed, so the caller can say "still used by another event" honestly.
 */
export async function deleteAssetIfUnused(id: string, db?: Queryable): Promise<boolean> {
  const sql = `DELETE FROM media_assets a
      WHERE a.id = $1
        AND NOT EXISTS (SELECT 1 FROM event_media m WHERE m.asset_id = a.id)
        AND NOT EXISTS (SELECT 1 FROM audio_recordings r
                         WHERE r.asset_id = a.id OR r.cover_asset_id = a.id)
        AND NOT EXISTS (SELECT 1 FROM promotion_campaigns p
                         WHERE p.media_asset_id = a.id)
      RETURNING a.id`;
  const removed = db
    ? await db.query<{ id: string }>(sql, [id])
    : await q<{ id: string }>(sql, [id]);
  return removed.length > 0;
}

/* ------------------------------------------------------------ event links */

export type EventMedia = {
  poster: { assetId: string; url: string; caption: string | null } | null;
  photos: { assetId: string; url: string; caption: string | null }[];
  video: { assetId: string | null; url: string; external: boolean; caption: string | null } | null;
};

export const EMPTY_EVENT_MEDIA: EventMedia = { poster: null, photos: [], video: null };

type LinkRow = {
  event_id: string;
  asset_id: string | null;
  kind: "poster" | "photo" | "video";
  external_url: string | null;
  caption: string | null;
  filename: string | null;
  sort_order: number;
};

const LINK_SELECT = `
  SELECT m.event_id, m.asset_id, m.kind, m.external_url, m.caption,
         a.filename, m.sort_order
    FROM event_media m
    LEFT JOIN media_assets a ON a.id = m.asset_id`;

/** All media for the given events, keyed by event id. One query, no N+1. */
export async function getEventMedia(
  eventIds: string[],
  /** Injectable for tests; production always uses the app's own connection. */
  run: (sql: string, params?: readonly unknown[]) => Promise<LinkRow[]> = (sql, params) =>
    q<LinkRow>(sql, params as readonly never[]),
): Promise<Map<string, EventMedia>> {
  const map = new Map<string, EventMedia>();
  if (eventIds.length === 0) return map;

  for (const id of eventIds) map.set(id, { poster: null, photos: [], video: null });

  const rows = await run(
    `${LINK_SELECT} WHERE m.event_id = ANY($1::uuid[]) ORDER BY m.sort_order ASC, m.created_at ASC`,
    [eventIds],
  );

  for (const row of rows) {
    const entry = map.get(row.event_id);
    if (!entry) continue;
    const url = row.asset_id && row.filename
      ? mediaUrl({ id: row.asset_id, filename: row.filename })
      : row.external_url;

    if (row.kind === "poster" && row.asset_id && url) {
      entry.poster = { assetId: row.asset_id, url, caption: row.caption };
    } else if (row.kind === "photo" && row.asset_id && url) {
      entry.photos.push({ assetId: row.asset_id, url, caption: row.caption });
    } else if (row.kind === "video" && url) {
      entry.video = {
        assetId: row.asset_id,
        url,
        external: !row.asset_id,
        caption: row.caption,
      };
    }
  }
  return map;
}

export type EventMediaInput = {
  posterAssetId: string | null;
  photoAssetIds: string[];
  videoAssetId: string | null;
  videoUrl: string | null;
};

/**
 * Replace an event's media with exactly what the form submitted.
 *
 * Idempotent, and the asset rows this event no longer uses are released only if
 * no other event points at them, so a shared photograph is never lost.
 */
export async function replaceEventMedia(
  eventId: string,
  input: EventMediaInput,
  /** Injectable for tests; production always uses the app's own connection. */
  db?: Queryable,
): Promise<{ released: number }> {
  const work = async (tx: Pick<Queryable, "query">) => {
    const before = await tx.query<{ asset_id: string | null }>(
      `SELECT asset_id FROM event_media WHERE event_id = $1`,
      [eventId],
    );

    await tx.query(`DELETE FROM event_media WHERE event_id = $1`, [eventId]);

    if (input.posterAssetId) {
      await tx.query(
        `INSERT INTO event_media (event_id, asset_id, kind, is_primary, sort_order)
         VALUES ($1, $2, 'poster', true, 0)`,
        [eventId, input.posterAssetId],
      );
    }

    const photos = input.photoAssetIds.slice(0, MEDIA_LIMITS.photosPerEvent);
    for (const [index, assetId] of photos.entries()) {
      await tx.query(
        `INSERT INTO event_media (event_id, asset_id, kind, sort_order) VALUES ($1, $2, 'photo', $3)`,
        [eventId, assetId, index + 1],
      );
    }

    if (input.videoAssetId || input.videoUrl) {
      await tx.query(
        `INSERT INTO event_media (event_id, asset_id, kind, external_url, sort_order)
         VALUES ($1, $2, 'video', $3, 0)`,
        [eventId, input.videoAssetId ?? null, input.videoAssetId ? null : input.videoUrl],
      );
    }

    const candidates = new Set(before.map((row) => row.asset_id).filter(Boolean) as string[]);
    candidates.delete(input.posterAssetId ?? "");
    candidates.delete(input.videoAssetId ?? "");
    for (const photo of photos) candidates.delete(photo);

    let released = 0;
    for (const assetId of candidates) {
      const removed = await tx.query<{ id: string }>(
        `DELETE FROM media_assets a
          WHERE a.id = $1
            AND NOT EXISTS (SELECT 1 FROM event_media m WHERE m.asset_id = a.id)
            AND NOT EXISTS (SELECT 1 FROM audio_recordings r
                             WHERE r.asset_id = a.id OR r.cover_asset_id = a.id)
            AND NOT EXISTS (SELECT 1 FROM promotion_campaigns p
                             WHERE p.media_asset_id = a.id)
          RETURNING a.id`,
        [assetId],
      );
      if (removed.length > 0) released += 1;
    }

    return { released };
  };

  if (!db) return transaction((tx) => work(tx));

  /* Test seam: same statements, same ordering, caller-owned transaction. */
  await db.exec("BEGIN");
  try {
    const result = await work(db);
    await db.exec("COMMIT");
    return result;
  } catch (error) {
    await db.exec("ROLLBACK");
    throw error;
  }
}

/* ---------------------------------------------------- resumable uploads */

export type UploadSession = {
  id: string;
  kind: MediaKind;
  filename: string;
  declaredSize: number;
  chunkSize: number;
  totalChunks: number;
};

type SessionRow = {
  id: string;
  profile_id: string;
  kind: MediaKind;
  filename: string;
  declared_size: number;
  chunk_size: number;
  total_chunks: number;
  expired: boolean;
};

/**
 * Remove sessions that were never completed.
 *
 * Nothing a half-finished upload wrote is visible anywhere: chunks only become a
 * file at completion, and this sweep is what stops abandoned sessions from
 * accumulating. It runs opportunistically on the next upload, which is enough for
 * a church office and needs no cron job.
 */
export async function purgeExpiredUploads(): Promise<number> {
  const removed = await q<{ id: string }>(
    `DELETE FROM media_upload_sessions WHERE expires_at < now() RETURNING id`,
  );
  return removed.length;
}

export async function createUploadSession(input: {
  actorId: string;
  kind: MediaKind;
  filename: string;
  declaredSize: number;
}): Promise<{ ok: true; session: UploadSession } | { ok: false; message: string }> {
  await purgeExpiredUploads().catch(() => undefined);

  const plan = planChunks(input.declaredSize, input.kind);
  if (!plan.ok) return plan;

  const row = await queryOne<SessionRow>(
    `INSERT INTO media_upload_sessions (profile_id, kind, filename, declared_size, chunk_size, total_chunks)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, profile_id, kind, filename, declared_size, chunk_size, total_chunks, false AS expired`,
    [
      input.actorId,
      input.kind,
      input.filename.slice(0, 200) || "file",
      input.declaredSize,
      plan.chunkSize,
      plan.totalChunks,
    ],
  );
  if (!row) return { ok: false, message: "The upload could not be started." };

  return {
    ok: true,
    session: {
      id: row.id,
      kind: row.kind,
      filename: row.filename,
      declaredSize: Number(row.declared_size),
      chunkSize: Number(row.chunk_size),
      totalChunks: Number(row.total_chunks),
    },
  };
}

/** Load a session only if it belongs to this administrator and is still live. */
async function ownedSession(sessionId: string, actorId: string): Promise<SessionRow | null> {
  return queryOne<SessionRow>(
    `SELECT id, profile_id, kind, filename, declared_size, chunk_size, total_chunks,
            (expires_at < now()) AS expired
       FROM media_upload_sessions
      WHERE id = $1 AND profile_id = $2`,
    [sessionId, actorId],
  );
}

export async function putChunk(input: {
  sessionId: string;
  actorId: string;
  index: number;
  bytes: Uint8Array;
}): Promise<{ ok: true; received: number } | { ok: false; status: number; message: string }> {
  const session = await ownedSession(input.sessionId, input.actorId);
  if (!session) {
    return { ok: false, status: 404, message: "That upload was not found, or it belongs to someone else." };
  }
  if (session.expired) {
    return { ok: false, status: 410, message: "That upload expired. Please start it again." };
  }

  const total = Number(session.total_chunks);
  const chunkSize = Number(session.chunk_size);
  const declared = Number(session.declared_size);

  if (!Number.isInteger(input.index) || input.index < 0 || input.index >= total) {
    return { ok: false, status: 400, message: "That part number is not part of this upload." };
  }
  if (input.bytes.length === 0) {
    return { ok: false, status: 400, message: "That part was empty." };
  }
  if (input.bytes.length > chunkSize) {
    return { ok: false, status: 413, message: "That part is larger than this uploader allows." };
  }

  const expected =
    input.index === total - 1 ? declared - chunkSize * (total - 1) : chunkSize;
  if (input.bytes.length !== expected) {
    return {
      ok: false,
      status: 400,
      message: "That part is not the size this upload expects, so it has not been stored.",
    };
  }

  const digest = createHash("sha256").update(input.bytes).digest("hex");
  await q(
    `INSERT INTO media_upload_chunks (session_id, chunk_index, byte_size, digest, bytes)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (session_id, chunk_index)
     DO UPDATE SET bytes = EXCLUDED.bytes, byte_size = EXCLUDED.byte_size,
                   digest = EXCLUDED.digest, received_at = now()`,
    [input.sessionId, input.index, input.bytes.length, digest, toBytes(input.bytes)],
  );

  const received = await queryOne<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM media_upload_chunks WHERE session_id = $1`,
    [input.sessionId],
  );
  return { ok: true, received: Number(received?.n ?? 0) };
}

/**
 * Assemble the parts into one stored asset.
 *
 * The bytes are joined inside PostgreSQL, so a 40 MB video never has to travel to
 * the function and back to be concatenated. Everything is re-checked here: the
 * session owner, that every part is present, that the total equals what was
 * declared, and that the assembled bytes really are the file type claimed.
 */
export async function completeUpload(input: {
  sessionId: string;
  actorId: string;
}): Promise<{ ok: true; asset: StoredAsset } | { ok: false; status: number; message: string }> {
  const session = await ownedSession(input.sessionId, input.actorId);
  if (!session) {
    return { ok: false, status: 404, message: "That upload was not found, or it belongs to someone else." };
  }
  if (session.expired) {
    return { ok: false, status: 410, message: "That upload expired. Please start it again." };
  }

  const stats = await queryOne<{ n: number; total: number }>(
    `SELECT COUNT(*)::int AS n, COALESCE(SUM(byte_size), 0)::int AS total
       FROM media_upload_chunks WHERE session_id = $1`,
    [input.sessionId],
  );
  if (Number(stats?.n ?? 0) !== Number(session.total_chunks)) {
    return {
      ok: false,
      status: 409,
      message: `Only ${Number(stats?.n ?? 0)} of ${Number(session.total_chunks)} parts arrived. Nothing was saved.`,
    };
  }
  if (Number(stats?.total ?? 0) !== Number(session.declared_size)) {
    return {
      ok: false,
      status: 409,
      message: "The parts do not add up to the file size that was declared. Nothing was saved.",
    };
  }

  const assembled = await queryOne<{ bytes: Uint8Array | Buffer }>(
    `SELECT string_agg(bytes, ''::bytea ORDER BY chunk_index) AS bytes
       FROM media_upload_chunks WHERE session_id = $1`,
    [input.sessionId],
  );
  if (!assembled?.bytes) {
    return { ok: false, status: 409, message: "The parts could not be assembled. Nothing was saved." };
  }
  const bytes = Buffer.isBuffer(assembled.bytes) ? assembled.bytes : Buffer.from(assembled.bytes);

  const check = validateUpload({ bytes, declaredKind: session.kind, filename: session.filename });
  if (!check.ok) {
    await abortUpload(input.sessionId, input.actorId).catch(() => undefined);
    return { ok: false, status: 415, message: check.message };
  }

  const asset = await saveAsset({
    bytes,
    filename: session.filename,
    mimeType: check.mime,
    kind: check.kind,
    uploadedBy: input.actorId,
  });

  await q(`DELETE FROM media_upload_sessions WHERE id = $1 AND profile_id = $2`, [
    input.sessionId,
    input.actorId,
  ]);

  return { ok: true, asset };
}

export async function abortUpload(sessionId: string, actorId: string): Promise<boolean> {
  const removed = await q<{ id: string }>(
    `DELETE FROM media_upload_sessions WHERE id = $1 AND profile_id = $2 RETURNING id`,
    [sessionId, actorId],
  );
  return removed.length > 0;
}
