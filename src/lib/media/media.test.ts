/**
 * Event media: validation rules, and real persistence.
 *
 * The validation tests exist because the upload endpoint is reachable by any
 * signed-in Super Administrator and the browser's claim about a file is not
 * evidence. The persistence tests run against a real PostgreSQL engine (in-memory
 * PGlite) with the real migrations applied, so "the poster survived a refresh"
 * is demonstrated by rows, not by markup.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "@/lib/db/schema";
import type { Queryable, SqlValue } from "@/lib/db";
import {
  MEDIA_LIMITS,
  mediaUrl,
  safeFilename,
  sniffMediaType,
  validateUpload,
} from "@/lib/media/limits";
import { getEventMedia, replaceEventMedia } from "@/lib/media/store";

/* ------------------------------------------------------------- fixtures */

const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(64, 0x11),
]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 0x22),
]);
const WEBP = Buffer.concat([
  Buffer.from("RIFF"),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from("WEBPVP8 "),
  Buffer.alloc(64, 0x33),
]);
const MP4 = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from("ftypisom"),
  Buffer.alloc(64, 0x44),
]);
const WEBM = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
  Buffer.alloc(64, 0x55),
]);

/* --------------------------------------------------------- recognition */

test("a file is identified by its bytes, not its name or claimed type", () => {
  assert.deepEqual(sniffMediaType(JPEG), { kind: "image", mime: "image/jpeg" });
  assert.deepEqual(sniffMediaType(PNG), { kind: "image", mime: "image/png" });
  assert.deepEqual(sniffMediaType(WEBP), { kind: "image", mime: "image/webp" });
  assert.deepEqual(sniffMediaType(MP4), { kind: "video", mime: "video/mp4" });
  assert.deepEqual(sniffMediaType(WEBM), { kind: "video", mime: "video/webm" });
});

test("executable and document formats are refused", () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
  const html = Buffer.from("<!doctype html><script>alert(1)</script>");
  const pdf = Buffer.from("%PDF-1.7\n");
  const gif = Buffer.concat([Buffer.from("GIF89a"), Buffer.alloc(32)]);

  for (const file of [svg, html, pdf, gif]) {
    assert.equal(sniffMediaType(file), null);
  }
});

test("an empty file is refused", () => {
  assert.equal(sniffMediaType(Buffer.alloc(0)), null);
});

/* ------------------------------------------------------------ upload gate */

test("a real JPEG passes as a poster", () => {
  const result = validateUpload({ bytes: JPEG, declaredKind: "image", filename: "Poster.JPG" });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.mime, "image/jpeg");
    assert.equal(result.extension, "jpg");
  }
});

test("an image uploaded as the video is refused with a useful message", () => {
  const result = validateUpload({ bytes: JPEG, declaredKind: "video", filename: "not-a-video.jpg" });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.message, /image, not a video/i);
});

test("a video uploaded as a poster is refused", () => {
  const result = validateUpload({ bytes: MP4, declaredKind: "image", filename: "clip.mp4" });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.message, /video, not an image/i);
});

test("the size limit for each kind is enforced on the bytes received", () => {
  const hugeImage = Buffer.concat([JPEG, Buffer.alloc(MEDIA_LIMITS.image.bytes)]);
  const imageResult = validateUpload({ bytes: hugeImage, declaredKind: "image", filename: "big.jpg" });
  assert.equal(imageResult.ok, false);
  if (!imageResult.ok) assert.match(imageResult.message, /6 MB/);

  const hugeVideo = Buffer.concat([MP4, Buffer.alloc(MEDIA_LIMITS.video.bytes)]);
  const videoResult = validateUpload({ bytes: hugeVideo, declaredKind: "video", filename: "big.mp4" });
  assert.equal(videoResult.ok, false);
  if (!videoResult.ok) assert.match(videoResult.message, /40 MB/);
});

test("an unsupported type is refused and names what is accepted", () => {
  const result = validateUpload({
    bytes: Buffer.from("%PDF-1.7\n more bytes here"),
    declaredKind: "image",
    filename: "flyer.pdf",
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.message, /JPEG, PNG or WebP/);
});

/* ------------------------------------------------------------- filenames */

test("filenames are reduced to something safe for a URL", () => {
  assert.equal(safeFilename("Easter 2026 Poster (final)!.png", "png"), "easter-2026-poster-final.png");
  assert.equal(safeFilename("../../etc/passwd.jpg", "jpg"), "etc-passwd.jpg");
  /* A name that is nothing but traversal still cannot escape: it becomes a
     neutral fallback rather than a path. */
  assert.equal(safeFilename("../../", "jpg"), "file.jpg");
  assert.equal(safeFilename("!!!", "png"), "file.png");
});

test("the media URL is built from the asset id, so it cannot be guessed or swapped", () => {
  const url = mediaUrl({ id: "6f1a1c9e-0d3b-4a6e-9f2c-9b8e7d6c5b4a", filename: "poster.jpg" });
  assert.equal(url, "/media/6f1a1c9e-0d3b-4a6e-9f2c-9b8e7d6c5b4a/poster.jpg");
});

/* ---------------------------------------------- real database persistence */

async function freshDb(): Promise<{ db: Queryable; close: () => Promise<void> }> {
  const pglite = await PGlite.create();
  const db: Queryable = {
    async query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]) {
      const result = await pglite.query<T>(sql, params as unknown[] | undefined);
      return result.rows as T[];
    },
    async exec(sql: string) {
      await pglite.exec(sql);
    },
  };
  for (const migration of MIGRATIONS) await db.exec(migration.sql);
  return { db, close: async () => pglite.close() };
}

async function makeEvent(db: Queryable, slug: string): Promise<string> {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO events (slug, title, summary, is_published, content_status)
     VALUES ($1, $2, $3, true, 'verified') RETURNING id`,
    [slug, `Event ${slug}`, "A summary long enough to be real."],
  );
  return rows[0]!.id;
}

async function makeAsset(
  db: Queryable,
  filename: string,
  kind: "image" | "video",
  bytes: Buffer,
): Promise<string> {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO media_assets (filename, mime_type, kind, byte_size, checksum, bytes)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [
      filename,
      kind === "image" ? "image/jpeg" : "video/mp4",
      kind,
      bytes.length,
      "checksum-" + filename,
      bytes,
    ],
  );
  return rows[0]!.id;
}

test("a poster, photographs and a video survive being saved and read back", async () => {
  const { db, close } = await freshDb();
  try {
    const eventId = await makeEvent(db, "harvest-night");
    const poster = await makeAsset(db, "poster.jpg", "image", JPEG);
    const photo1 = await makeAsset(db, "photo-1.jpg", "image", JPEG);
    const photo2 = await makeAsset(db, "photo-2.jpg", "image", JPEG);
    const video = await makeAsset(db, "promo.mp4", "video", MP4);

    await replaceEventMedia(
      eventId,
      { posterAssetId: poster, photoAssetIds: [photo1, photo2], videoAssetId: video, videoUrl: null },
      db,
    );

    const media = (await getEventMedia([eventId], (sql, params) => db.query(sql, params as readonly SqlValue[]))).get(eventId)!;
    assert.ok(media.poster, "the poster is present after saving");
    assert.equal(media.photos.length, 2, "both photographs are present");
    assert.ok(media.video, "the uploaded video is present");
    assert.equal(media.video?.external, false);
    assert.match(media.poster!.url, new RegExp(`^/media/${poster}/`));
  } finally {
    await close();
  }
});

test("replacing the poster keeps the event's other media and releases the old file", async () => {
  const { db, close } = await freshDb();
  try {
    const eventId = await makeEvent(db, "youth-week");
    const oldPoster = await makeAsset(db, "old.jpg", "image", JPEG);
    const newPoster = await makeAsset(db, "new.jpg", "image", JPEG);
    const photo = await makeAsset(db, "keep.jpg", "image", JPEG);

    await replaceEventMedia(
      eventId,
      { posterAssetId: oldPoster, photoAssetIds: [photo], videoAssetId: null, videoUrl: null },
      db,
    );
    const second = await replaceEventMedia(
      eventId,
      { posterAssetId: newPoster, photoAssetIds: [photo], videoAssetId: null, videoUrl: null },
      db,
    );

    assert.equal(second.released, 1, "the replaced poster is released");
    const remaining = await db.query<{ filename: string }>(
      `SELECT filename FROM media_assets ORDER BY filename`,
    );
    assert.deepEqual(
      remaining.map((row) => row.filename),
      ["keep.jpg", "new.jpg"],
      "the shared photograph and the new poster remain stored",
    );

    const media = (await getEventMedia([eventId], (sql, params) => db.query(sql, params as readonly SqlValue[]))).get(eventId)!;
    assert.match(media.poster!.url, new RegExp(newPoster));
    assert.equal(media.photos.length, 1);
  } finally {
    await close();
  }
});

test("replacing event media never deletes artwork still attached to a campaign", async () => {
  const { db, close } = await freshDb();
  try {
    const eventId = await makeEvent(db, "shared-campaign-artwork");
    const artwork = await makeAsset(db, "campaign.jpg", "image", JPEG);
    await replaceEventMedia(
      eventId,
      { posterAssetId: artwork, photoAssetIds: [], videoAssetId: null, videoUrl: null },
      db,
    );
    await db.query(
      `INSERT INTO promotion_campaigns (slug, title, destination_url, media_asset_id)
       VALUES ('shared-campaign', 'Shared campaign', '/events/shared-campaign', $1)`,
      [artwork],
    );

    const replaced = await replaceEventMedia(
      eventId,
      { posterAssetId: null, photoAssetIds: [], videoAssetId: null, videoUrl: null },
      db,
    );
    assert.equal(replaced.released, 0);
    const remaining = await db.query<{ id: string }>("SELECT id FROM media_assets WHERE id = $1", [artwork]);
    assert.equal(remaining.length, 1, "the campaign's artwork remains stored");
  } finally {
    await close();
  }
});

test("an external video link is stored without a file", async () => {
  const { db, close } = await freshDb();
  try {
    const eventId = await makeEvent(db, "conference");
    await replaceEventMedia(
      eventId,
      {
        posterAssetId: null,
        photoAssetIds: [],
        videoAssetId: null,
        videoUrl: "https://www.youtube.com/watch?v=example",
      },
      db,
    );
    const media = (await getEventMedia([eventId], (sql, params) => db.query(sql, params as readonly SqlValue[]))).get(eventId)!;
    assert.equal(media.video?.external, true);
    assert.equal(media.video?.url, "https://www.youtube.com/watch?v=example");
    assert.equal(media.video?.assetId, null);
    assert.equal(media.poster, null);
  } finally {
    await close();
  }
});

test("an event cannot end up with two posters or two videos", async () => {
  const { db, close } = await freshDb();
  try {
    const eventId = await makeEvent(db, "two-posters");
    const first = await makeAsset(db, "a.jpg", "image", JPEG);
    const second = await makeAsset(db, "b.jpg", "image", JPEG);

    await db.query(
      `INSERT INTO event_media (event_id, asset_id, kind, is_primary) VALUES ($1, $2, 'poster', true)`,
      [eventId, first],
    );
    await assert.rejects(
      db.query(
        `INSERT INTO event_media (event_id, asset_id, kind, is_primary) VALUES ($1, $2, 'poster', true)`,
        [eventId, second],
      ),
      /duplicate key|unique/i,
    );
  } finally {
    await close();
  }
});

test("deleting the event removes its media links but not other events' files", async () => {
  const { db, close } = await freshDb();
  try {
    const eventA = await makeEvent(db, "event-a");
    const eventB = await makeEvent(db, "event-b");
    const shared = await makeAsset(db, "shared.jpg", "image", JPEG);

    await replaceEventMedia(
      eventA,
      { posterAssetId: shared, photoAssetIds: [], videoAssetId: null, videoUrl: null },
      db,
    );
    await replaceEventMedia(
      eventB,
      { posterAssetId: shared, photoAssetIds: [], videoAssetId: null, videoUrl: null },
      db,
    );

    await db.query(`DELETE FROM events WHERE id = $1`, [eventA]);
    const links = await db.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM event_media`);
    assert.equal(Number(links[0]!.n), 1, "only event B's link remains");

    const assets = await db.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM media_assets`);
    assert.equal(Number(assets[0]!.n), 1, "the shared poster file is still stored for event B");
  } finally {
    await close();
  }
});
