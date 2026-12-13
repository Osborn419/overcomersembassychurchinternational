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
  safeFilename,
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
    `SELECT id, filename, mime_type, kind, byte_size, checksum, bytes FROM media_assets WHERE id = $1`,
    [id],
  );
  return row ?? null;
}

/** True when any event still points at this asset. */
export async function assetInUse(id: string): Promise<boolean> {
  const row = await queryOne<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM event_media WHERE asset_id = $1`,
    [id],
  );
  return Number(row?.n ?? 0) > 0;
}

/**
 * Delete an asset only when nothing references it. Returns whether it was
 * removed, so the caller can say "still used by another event" honestly.
 */
export async function deleteAssetIfUnused(id: string): Promise<boolean> {
  const removed = await q(
    `DELETE FROM media_assets a
      WHERE a.id = $1
        AND NOT EXISTS (SELECT 1 FROM event_media m WHERE m.asset_id = a.id)
      RETURNING a.id`,
    [id],
  );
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
