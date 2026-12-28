/**
 * Chunked uploads: the path production actually uses.
 *
 * Production runs on Vercel, whose Functions refuse a request body above roughly
 * 4.5 MB. A 6 MB poster and a 40 MB video therefore cannot be sent in one request
 * there, so the browser sends parts. These tests drive the real store functions
 * against a real PostgreSQL engine, and prove the properties that matter:
 *
 *   • a file larger than any single request limit still arrives intact;
 *   • parts may arrive in any order and are assembled exactly once;
 *   • a session belongs to one administrator and nobody else can use it;
 *   • an incomplete upload saves nothing;
 *   • abandoned and expired uploads leave no file behind.
 */
import { testDatabases } from "./test-pglite";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { getDriver, q, queryOne } from "@/lib/db";
import { migrateExplicitly } from "@/lib/db/migrate";
import { UPLOAD_CHUNKS, planChunks } from "@/lib/media/limits";
import {
  abortUpload,
  completeUpload,
  createUploadSession,
  getAsset,
  purgeExpiredUploads,
  putChunk,
} from "@/lib/media/store";

const MB = 1024 * 1024;

/* ---------------------------------------------------------------- planning */

test("a 6 MB poster and a 40 MB video are planned in parts that fit a 4.5 MB request", () => {
  const poster = planChunks(6 * MB, "image");
  assert.equal(poster.ok, true);
  if (poster.ok) {
    assert.equal(poster.totalChunks, 2);
    assert.ok(poster.chunkSize <= 4.5 * MB);
  }

  const video = planChunks(40 * MB, "video");
  assert.equal(video.ok, true);
  if (video.ok) {
    assert.equal(video.totalChunks, Math.ceil((40 * MB) / (3 * MB)));
    assert.ok(video.totalChunks <= UPLOAD_CHUNKS.maxChunks);
    assert.ok(video.chunkSize * video.totalChunks >= 40 * MB);
  }
});

test("files above the published limits are refused before any part is sent", () => {
  const tooBigImage = planChunks(7 * MB, "image");
  assert.equal(tooBigImage.ok, false);
  if (!tooBigImage.ok) assert.match(tooBigImage.message, /6 MB/);

  const tooBigVideo = planChunks(41 * MB, "video");
  assert.equal(tooBigVideo.ok, false);
  if (!tooBigVideo.ok) assert.match(tooBigVideo.message, /40 MB/);

  assert.equal(planChunks(0, "image").ok, false);
});

/* ------------------------------------------------------------ real database */

const ready = testDatabases.using("uploads", async () => {
  await migrateExplicitly();
  const rows = await q<{ id: string }>(
    `INSERT INTO profiles (email, password_hash, full_name, role, status, mfa_enabled)
     VALUES ('media-test-owner@local.test', 'unused', 'Media Test Owner', 'super_admin', 'active', true)
     RETURNING id`,
  );
  const other = await q<{ id: string }>(
    `INSERT INTO profiles (email, password_hash, full_name, role, status, mfa_enabled)
     VALUES ('media-test-other@local.test', 'unused', 'Another Owner', 'super_admin', 'active', true)
     RETURNING id`,
  );
  return { owner: rows[0]!.id, other: other[0]!.id };
});

after(async () => {
  await ready;
  await (await getDriver()).close();
  testDatabases.close();
});

function jpegOf(size: number): Buffer {
  const bytes = randomBytes(size);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xe0;
  return bytes;
}

async function sendAll(
  sessionId: string,
  actorId: string,
  bytes: Buffer,
  chunkSize: number,
  order?: number[],
): Promise<void> {
  const total = Math.ceil(bytes.length / chunkSize);
  const indices = order ?? Array.from({ length: total }, (_, index) => index);
  for (const index of indices) {
    const part = bytes.subarray(index * chunkSize, Math.min(bytes.length, (index + 1) * chunkSize));
    const result = await putChunk({ sessionId, actorId, index, bytes: part });
    assert.equal(result.ok, true, `part ${index} should store`);
  }
}

test("a file larger than one request can carry arrives byte-for-byte", async () => {
  const { owner } = await ready;
  /* 5.9 MB: under the 6 MB image limit, but well over the platform's ~4.5 MB
     per-request ceiling, so it can only arrive in parts. */
  const bytes = jpegOf(Math.round(5.9 * MB));

  const started = await createUploadSession({
    actorId: owner,
    kind: "image",
    filename: "Easter 2026 Poster.jpg",
    declaredSize: bytes.length,
  });
  assert.equal(started.ok, true);
  if (!started.ok) return;

  await sendAll(started.session.id, owner, bytes, started.session.chunkSize);
  const done = await completeUpload({ sessionId: started.session.id, actorId: owner });
  assert.equal(done.ok, true);
  if (!done.ok) return;

  const stored = await getAsset(done.asset.id);
  assert.ok(stored);
  assert.equal(stored.byte_size, bytes.length);
  assert.equal(stored.mime_type, "image/jpeg");
  assert.deepEqual(Buffer.from(stored.bytes), bytes, "the assembled bytes are identical");

  const session = await queryOne<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM media_upload_sessions WHERE id = $1`,
    [started.session.id],
  );
  assert.equal(Number(session?.n), 0, "a completed session is removed");
});

test("parts may arrive in any order", async () => {
  const { owner } = await ready;
  const bytes = jpegOf(5 * MB);

  const started = await createUploadSession({
    actorId: owner,
    kind: "image",
    filename: "out-of-order.jpg",
    declaredSize: bytes.length,
  });
  assert.equal(started.ok, true);
  if (!started.ok) return;

  const total = started.session.totalChunks;
  const order = Array.from({ length: total }, (_, index) => index).reverse();
  await sendAll(started.session.id, owner, bytes, started.session.chunkSize, order);

  const done = await completeUpload({ sessionId: started.session.id, actorId: owner });
  assert.equal(done.ok, true);
  if (!done.ok) return;
  const stored = await getAsset(done.asset.id);
  assert.deepEqual(Buffer.from(stored!.bytes), bytes);
});

test("an upload session is useless to any other administrator", async () => {
  const { owner, other } = await ready;
  const bytes = jpegOf(4 * MB);
  const started = await createUploadSession({
    actorId: owner,
    kind: "image",
    filename: "owner-only.jpg",
    declaredSize: bytes.length,
  });
  assert.equal(started.ok, true);
  if (!started.ok) return;

  const part = bytes.subarray(0, started.session.chunkSize);
  const stolen = await putChunk({ sessionId: started.session.id, actorId: other, index: 0, bytes: part });
  assert.equal(stolen.ok, false);
  if (!stolen.ok) assert.equal(stolen.status, 404);

  const stolenComplete = await completeUpload({ sessionId: started.session.id, actorId: other });
  assert.equal(stolenComplete.ok, false);
  if (!stolenComplete.ok) assert.equal(stolenComplete.status, 404);

  const stolenAbort = await abortUpload(started.session.id, other);
  assert.equal(stolenAbort, false, "another administrator cannot cancel the upload either");
});

test("an incomplete upload saves nothing at all", async () => {
  const { owner } = await ready;
  const bytes = jpegOf(6 * MB);
  const started = await createUploadSession({
    actorId: owner,
    kind: "image",
    filename: "half-sent.jpg",
    declaredSize: bytes.length,
  });
  assert.equal(started.ok, true);
  if (!started.ok) return;

  const first = bytes.subarray(0, started.session.chunkSize);
  await putChunk({ sessionId: started.session.id, actorId: owner, index: 0, bytes: first });

  const done = await completeUpload({ sessionId: started.session.id, actorId: owner });
  assert.equal(done.ok, false);
  if (!done.ok) {
    assert.equal(done.status, 409);
    assert.match(done.message, /Nothing was saved/);
  }

  const assets = await queryOne<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM media_assets WHERE filename LIKE 'half-sent%'`,
  );
  assert.equal(Number(assets?.n), 0, "no asset row was created");
});

test("a part of the wrong size is refused", async () => {
  const { owner } = await ready;
  const bytes = jpegOf(6 * MB);
  const started = await createUploadSession({
    actorId: owner,
    kind: "image",
    filename: "wrong-part.jpg",
    declaredSize: bytes.length,
  });
  assert.equal(started.ok, true);
  if (!started.ok) return;

  const short = bytes.subarray(0, 1024);
  const result = await putChunk({ sessionId: started.session.id, actorId: owner, index: 0, bytes: short });
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.message, /not the size/);

  const beyond = await putChunk({
    sessionId: started.session.id,
    actorId: owner,
    index: started.session.totalChunks,
    bytes: short,
  });
  assert.equal(beyond.ok, false);
});

test("abandoning an upload removes its parts", async () => {
  const { owner } = await ready;
  const bytes = jpegOf(6 * MB);
  const started = await createUploadSession({
    actorId: owner,
    kind: "image",
    filename: "abandoned.jpg",
    declaredSize: bytes.length,
  });
  assert.equal(started.ok, true);
  if (!started.ok) return;

  await putChunk({
    sessionId: started.session.id,
    actorId: owner,
    index: 0,
    bytes: bytes.subarray(0, started.session.chunkSize),
  });
  assert.equal(await abortUpload(started.session.id, owner), true);

  const chunks = await queryOne<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM media_upload_chunks WHERE session_id = $1`,
    [started.session.id],
  );
  assert.equal(Number(chunks?.n), 0);
});

test("an expired session is refused and swept away", async () => {
  const { owner } = await ready;
  const bytes = jpegOf(4 * MB);

  const started = await createUploadSession({
    actorId: owner,
    kind: "image",
    filename: "expired.jpg",
    declaredSize: bytes.length,
  });
  assert.equal(started.ok, true);
  if (!started.ok) return;

  await q(`UPDATE media_upload_sessions SET expires_at = now() - interval '1 minute' WHERE id = $1`, [
    started.session.id,
  ]);

  const result = await putChunk({
    sessionId: started.session.id,
    actorId: owner,
    index: 0,
    bytes: bytes.subarray(0, started.session.chunkSize),
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.status, 410);

  await purgeExpiredUploads();
  const remaining = await queryOne<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM media_upload_sessions WHERE id = $1`,
    [started.session.id],
  );
  assert.equal(Number(remaining?.n), 0);
});

test("the assembled bytes are still validated as a real file type", async () => {
  const { owner } = await ready;
  /* A file that claims to be an image but is not: parts arrive, assembly refuses. */
  const notAnImage = randomBytes(4 * MB);
  notAnImage.write("%PDF-1.7", 0, "ascii");

  const started = await createUploadSession({
    actorId: owner,
    kind: "image",
    filename: "disguised.jpg",
    declaredSize: notAnImage.length,
  });
  assert.equal(started.ok, true);
  if (!started.ok) return;

  await sendAll(started.session.id, owner, notAnImage, started.session.chunkSize);
  const done = await completeUpload({ sessionId: started.session.id, actorId: owner });
  assert.equal(done.ok, false);
  if (!done.ok) assert.equal(done.status, 415);
});

test("the database driver is the embedded one, not a real deployment", async () => {
  const driver = await getDriver();
  assert.equal(driver.label, "pglite");
});
