/**
 * Audio library: file validation, server-side permissions, and the
 * publish/unpublish lifecycle against a real PostgreSQL engine (PGlite)
 * migrated with the application's own schema — migration 015 included.
 *
 * Also proved here: the 31st Night Service arrives (via migration 015) as an
 * ordinary published events row, and editing it through the real programme
 * write path changes what the public read model returns.
 */
import "./media/test-pglite";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { q, queryOne, getDriver } from "@/lib/db";
import { testDatabases } from "./media/test-pglite";
import { migrateExplicitly } from "@/lib/db/migrate";
import { MEDIA_LIMITS, sniffMediaType, validateUpload } from "@/lib/media/limits";
import { saveAsset, getAsset } from "@/lib/media/store";
import {
  deleteAudioRecord,
  getAllAudioForAdmin,
  getAudioForSermonSlug,
  getPublishedAudio,
  saveAudioRecord,
  setAudioPublished,
} from "@/lib/audio";
import { saveProgrammeRecord } from "@/lib/admin/programmes";
import { getEvents } from "@/lib/content";
import { mergeProgrammes } from "@/lib/programmes";
import { ForbiddenError, permissionsForRole, type Actor, type RoleKey } from "@/lib/rbac";

const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(97, 0x11)]);
const MP3_FRAME = Buffer.concat([Buffer.from([0xff, 0xfb]), Buffer.alloc(98, 0x22)]);
const WAV = Buffer.concat([
  Buffer.from("RIFF"), Buffer.from([0x24, 0, 0, 0]), Buffer.from("WAVE"), Buffer.alloc(88, 0x33),
]);
const M4A = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftyp"), Buffer.from("M4A "), Buffer.alloc(88, 0x44),
]);
const MP4_VIDEO = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftyp"), Buffer.from("isom"), Buffer.alloc(88, 0x55),
]);

function actorFor(role: RoleKey, id: string): Actor {
  return {
    id,
    email: `${role}@audio.test`,
    fullName: role,
    role,
    status: "active",
    branchId: null,
    leaderboardConsent: false,
    mfaEnabled: true,
    mustChangePassword: false,
    permissions: permissionsForRole(role),
  } as Actor;
}

/* --------------------------------------------------------- file validation */

test("MP3, WAV and M4A recordings are recognised by their bytes", () => {
  assert.deepEqual(sniffMediaType(MP3), { kind: "audio", mime: "audio/mpeg" });
  assert.deepEqual(sniffMediaType(MP3_FRAME), { kind: "audio", mime: "audio/mpeg" });
  assert.deepEqual(sniffMediaType(WAV), { kind: "audio", mime: "audio/wav" });
  assert.deepEqual(sniffMediaType(M4A), { kind: "audio", mime: "audio/mp4" });
});

test("an MP4 video is still a video, never reclassified as audio", () => {
  assert.deepEqual(sniffMediaType(MP4_VIDEO), { kind: "video", mime: "video/mp4" });
  const asAudio = validateUpload({ bytes: MP4_VIDEO, declaredKind: "audio", filename: "clip.mp4" });
  assert.equal(asAudio.ok, false);
});

test("audio limits and the audio upload gate", () => {
  const ok = validateUpload({ bytes: MP3, declaredKind: "audio", filename: "sermon.mp3" });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.extension, "mp3");

  const huge = Buffer.concat([MP3, Buffer.alloc(MEDIA_LIMITS.audio.bytes)]);
  const refused = validateUpload({ bytes: huge, declaredKind: "audio", filename: "huge.mp3" });
  assert.equal(refused.ok, false);
  if (!refused.ok) assert.match(refused.message, /60 MB/);

  const wrongKind = validateUpload({ bytes: MP3, declaredKind: "image", filename: "song.mp3" });
  assert.equal(wrongKind.ok, false);
  if (!wrongKind.ok) assert.match(wrongKind.message, /audio recording, not an image/i);
});

/* --------------------------------------------------------- real database */

const ready = testDatabases.using("audio", async () => {
  await migrateExplicitly();
  const mk = async (email: string, role: RoleKey) => {
    const rows = await q<{ id: string }>(
      `INSERT INTO profiles (email, password_hash, full_name, role, status, mfa_enabled)
       VALUES ($1, 'unused', $2, $3, 'active', true) RETURNING id`,
      [email, role, role],
    );
    return actorFor(role, rows[0]!.id);
  };
  const superAdmin = await mk("audio-super@test", "super_admin");
  const mediaAdmin = await mk("audio-media@test", "media_admin");
  const eventsAdmin = await mk("audio-events@test", "events_admin");
  const member = await mk("audio-member@test", "member");

  const sermonRows = await q<{ id: string }>(
    `INSERT INTO sermons (slug, title, preacher, preached_on, summary, is_published)
     VALUES ('audio-test-sermon', 'Audio Test Sermon', 'Test Preacher', '2026-12-20', 'A summary.', true)
     RETURNING id`,
  );
  const draftSermonRows = await q<{ id: string }>(
    `INSERT INTO sermons (slug, title, is_published)
     VALUES ('audio-test-draft-sermon', 'Draft Sermon', false) RETURNING id`,
  );
  return {
    superAdmin, mediaAdmin, eventsAdmin, member,
    sermonId: sermonRows[0]!.id,
    draftSermonId: draftSermonRows[0]!.id,
  };
});

after(async () => {
  await ready;
  await (await getDriver()).close();
  testDatabases.close();
});

const baseInput = {
  title: "Sunday Message Recording",
  description: "A recorded message.",
  speaker: "Test Preacher",
  recordedOn: "2026-12-20",
  category: "sermon",
  audioAssetId: null as string | null,
  coverAssetId: null as string | null,
  durationSeconds: 2400,
};

test("migration 015 seeds the 31st Night as an editable published programme", async () => {
  await ready;
  const row = await queryOne<{
    title: string; starts_at: string; ends_at: string; timezone: string;
    is_featured: boolean; is_published: boolean; approval_status: string;
  }>(
    `SELECT title, starts_at, ends_at, timezone, is_featured, is_published, approval_status
       FROM events WHERE slug = '31st-night-service-2026-12-31'`,
  );
  assert.ok(row, "the 31st Night row exists");
  assert.equal(row.title, "31st Night Service");
  assert.equal(new Date(row.starts_at).toISOString(), "2026-12-31T19:20:00.000Z");
  assert.equal(new Date(row.ends_at).toISOString(), "2027-01-01T00:00:00.000Z");
  assert.equal(row.timezone, "Africa/Accra");
  assert.equal(row.is_featured, true);
  assert.equal(row.is_published, true);
  assert.equal(row.approval_status, "approved");
});

test("editing the 31st Night in the admin write path changes the public read model", async () => {
  const { superAdmin } = await ready;
  const events = await getEvents(true);
  const night = events.find((e) => e.slug === "31st-night-service-2026-12-31")!;
  await saveProgrammeRecord(superAdmin, {
    id: night.id,
    title: night.title,
    summary: night.summary ?? "The church's watch-night service to close the year.",
    description: "Edited description from the admin.",
    category: night.category,
    startsAt: night.startsAt,
    endsAt: night.endsAt,
    venue: "Edited venue for the test",
    requiresRegistration: false,
    capacity: null,
    publish: true,
    isFeatured: true,
    promotionHeadline: "Close the year with us — edited.",
  });
  const list = mergeProgrammes({
    events: await getEvents(),
    from: "2026-12-01",
    confirmed: [],
  });
  const entry = list.find((p) => p.slug === "31st-night-service-2026-12-31");
  assert.ok(entry, "the edited programme is public");
  assert.equal(entry.venue, "Edited venue for the test");
  assert.equal(entry.promotionHeadline, "Close the year with us — edited.");
  assert.equal(entry.startsAt, night.startsAt);
});

test("only audio managers may create recordings; members and guests may not", async () => {
  const { member } = await ready;
  await assert.rejects(
    () => saveAudioRecord(member, { ...baseInput }),
    (error: unknown) => error instanceof ForbiddenError,
  );
  await assert.rejects(
    () => saveAudioRecord(null, { ...baseInput }),
    (error: unknown) =>
      error instanceof ForbiddenError || (error as Error)?.name === "AuthRequiredError",
  );
});

test("a recording cannot publish without audio, and publishing needs audio.publish", async () => {
  const { eventsAdmin, mediaAdmin } = await ready;
  // events_admin holds audio.manage but not audio.publish.
  const draft = await saveAudioRecord(eventsAdmin, { ...baseInput, title: "Events Desk Draft" });
  await assert.rejects(
    () => setAudioPublished(eventsAdmin, draft.id, true),
    (error: unknown) => error instanceof ForbiddenError,
  );
  // Even a publisher cannot publish a file-less recording.
  await assert.rejects(
    () => setAudioPublished(mediaAdmin, draft.id, true),
    /audio file before publishing/i,
  );
  const deleted = await deleteAudioRecord(mediaAdmin, draft.id).then(() => true).catch(() => false);
  assert.equal(deleted, true, "media_admin (audio.publish) may delete the draft");
});

test("upload → save draft → publish → public library → unpublish lifecycle", async () => {
  const { mediaAdmin, sermonId, draftSermonId } = await ready;
  const check = validateUpload({ bytes: MP3, declaredKind: "audio", filename: "message.mp3" });
  assert.equal(check.ok, true);
  if (!check.ok) return;
  const asset = await saveAsset({
    bytes: MP3, filename: "message.mp3", mimeType: check.mime, kind: "audio",
    uploadedBy: mediaAdmin.id,
  });

  const saved = await saveAudioRecord(mediaAdmin, {
    ...baseInput,
    audioAssetId: asset.id,
    association: { sermonId },
  });
  assert.equal(saved.isPublished, false);

  // Drafts are invisible publicly and on the sermon page.
  assert.equal((await getPublishedAudio()).some((r) => r.id === saved.id), false);
  assert.deepEqual(await getAudioForSermonSlug("audio-test-sermon"), []);

  await setAudioPublished(mediaAdmin, saved.id, true);
  const published = await getPublishedAudio();
  const entry = published.find((r) => r.id === saved.id);
  assert.ok(entry, "the published recording is in the public library");
  assert.equal(entry.audioUrl, asset.url);
  assert.equal(entry.association?.type, "sermon");
  assert.equal(entry.association?.href, "/sermons/audio-test-sermon");
  assert.equal((await getAudioForSermonSlug("audio-test-sermon")).length, 1);

  // Unpublishing withdraws it everywhere again.
  await setAudioPublished(mediaAdmin, saved.id, false);
  assert.equal((await getPublishedAudio()).some((r) => r.id === saved.id), false);

  // Replacing the file releases the old asset.
  const replacement = await saveAsset({
    bytes: MP3_FRAME, filename: "message-v2.mp3", mimeType: "audio/mpeg", kind: "audio",
    uploadedBy: mediaAdmin.id,
  });
  await saveAudioRecord(mediaAdmin, { ...baseInput, id: saved.id, audioAssetId: replacement.id, association: { sermonId } });
  assert.equal(await getAsset(asset.id), null, "the replaced file was released");

  // A link to an unpublished sermon is kept in admin reads but never linked publicly.
  await saveAudioRecord(mediaAdmin, { ...baseInput, id: saved.id, audioAssetId: replacement.id, association: { sermonId: draftSermonId } });
  await setAudioPublished(mediaAdmin, saved.id, true);
  const publicEntry = (await getPublishedAudio()).find((r) => r.id === saved.id);
  assert.equal(publicEntry?.association, null, "no public link to a draft sermon");

  const adminEntry = (await getAllAudioForAdmin()).find((r) => r.id === saved.id);
  assert.equal(adminEntry?.association?.slug, "audio-test-draft-sermon");

  await deleteAudioRecord(mediaAdmin, saved.id);
  assert.equal((await getAllAudioForAdmin()).some((r) => r.id === saved.id), false);
  assert.equal(await getAsset(replacement.id), null, "deleting the recording releases its file");
});

test("a recording can link to at most one sermon, teaching or programme", async () => {
  const { mediaAdmin, sermonId } = await ready;
  const events = await getEvents(true);
  const night = events.find((e) => e.slug === "31st-night-service-2026-12-31")!;
  await assert.rejects(
    () => saveAudioRecord(mediaAdmin, {
      ...baseInput,
      association: { sermonId, eventId: night.id },
    }),
    /only one/i,
  );
});
