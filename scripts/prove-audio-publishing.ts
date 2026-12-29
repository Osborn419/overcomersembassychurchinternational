/**
 * Audio publishing + 31st Night editability, proved against a real database.
 *
 * Real: PGlite (throwaway dir), the app migrations (incl. 015), the real
 * write paths (`saveAudioRecord`, `setAudioPublished`, `saveProgrammeRecord`),
 * and the real public read models (`getPublishedAudio`,
 * `getAudioForSermonSlug`, `getEvents` → `mergeProgrammes`).
 * Simulated: the browser session — actor records are supplied directly,
 * exactly as `getActor()` would build them. Permission denials are therefore
 * meaningful: they call the same functions a crafted request would.
 *
 * Usage:
 *   node --experimental-strip-types --no-warnings --import ./scripts/register.mjs \
 *     scripts/prove-audio-publishing.ts [--leave-published]
 *
 * --leave-published keeps one published recording linked to the 31st Night
 * Service so the browser screenshots have something real to show.
 * Refuses DATABASE_URL / production drivers, like the programme proof.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

if (process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.DB_DRIVER === "postgres") {
  console.error("Refusing to run against a production/shared database.");
  process.exit(2);
}
const owned = !process.env.PGLITE_DATA_DIR;
if (owned) process.env.PGLITE_DATA_DIR = mkdtempSync(join(tmpdir(), "oeci-audio-proof-"));

const { migrateExplicitly } = await import("@/lib/db/migrate");
const { q, queryOne } = await import("@/lib/db");
const { validateUpload } = await import("@/lib/media/limits");
const { saveAsset, getAsset } = await import("@/lib/media/store");
const { saveAudioRecord, setAudioPublished, getPublishedAudio, getAudioForEventId } = await import("@/lib/audio");
const { saveProgrammeRecord } = await import("@/lib/admin/programmes");
const { getEvents } = await import("@/lib/content");
const { mergeProgrammes, findProgramme } = await import("@/lib/programmes");
const { permissionsForRole, ForbiddenError } = await import("@/lib/rbac");

const leavePublished = process.argv.includes("--leave-published");
let failures = 0;
function check(label: string, ok: boolean, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

await migrateExplicitly();

async function mkActor(email: string, role: string) {
  const rows = await q<{ id: string }>(
    `INSERT INTO profiles (email, password_hash, full_name, role, status, mfa_enabled)
     VALUES ($1, 'unused', $2, $3, 'active', true) RETURNING id`,
    [email, role.replaceAll("_", " "), role],
  );
  const actor = {
    id: rows[0]!.id, email, fullName: role, role, status: "active", branchId: null,
    leaderboardConsent: false, mfaEnabled: true, mustChangePassword: false,
    permissions: permissionsForRole(role),
  };
  return actor as unknown as NonNullable<Parameters<typeof saveAudioRecord>[0]>;
}

const superAdmin = await mkActor("audio-proof-super@test", "super_admin");
const mediaAdmin = await mkActor("audio-proof-media@test", "media_admin");
const eventsAdmin = await mkActor("audio-proof-events@test", "events_admin");
const member = await mkActor("audio-proof-member@test", "member");

const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(4093, 0x2a)]);
const check1 = validateUpload({ bytes: MP3, declaredKind: "audio", filename: "watch-night.mp3" });
check("1. an MP3 recording passes the server upload gate", check1.ok);
if (!check1.ok) process.exit(1);
const asset = await saveAsset({ bytes: MP3, filename: "watch-night.mp3", mimeType: check1.mime, kind: "audio", uploadedBy: mediaAdmin.id });

const night = (await getEvents(true)).find((e) => e.slug === "31st-night-service-2026-12-31");
check("2. the 31st Night exists as an ordinary events row (migration 015)", Boolean(night), night?.startsAt ?? "missing");
if (!night) process.exit(1);

let denied = false;
try { await saveAudioRecord(member, { title: "Member Attempt", description: null, speaker: null, recordedOn: null, category: "sermon", audioAssetId: asset.id, coverAssetId: null, durationSeconds: null }); }
catch (e) { denied = e instanceof ForbiddenError; }
check("3. a member cannot create recordings (server-side permission)", denied);

const draft = await saveAudioRecord(eventsAdmin, {
  title: "31st Night Recording — Proof", description: "Proof recording.", speaker: "Head Pastor",
  recordedOn: "2026-12-31", category: "programme", audioAssetId: asset.id, coverAssetId: null,
  durationSeconds: 3600, association: { eventId: night.id },
});
check("4. an events administrator can prepare (draft) a linked recording", Boolean(draft.id));

let publishDenied = false;
try { await setAudioPublished(eventsAdmin, draft.id, true); } catch (e) { publishDenied = e instanceof ForbiddenError; }
check("5. publishing needs audio.publish — events_admin alone cannot publish", publishDenied);

check("6. the draft is not in the public library", !(await getPublishedAudio()).some((r) => r.id === draft.id));

await setAudioPublished(mediaAdmin, draft.id, true);
const pub = (await getPublishedAudio()).find((r) => r.id === draft.id);
check("7. after publish the recording is public with a programme link", Boolean(pub) && pub?.association?.slug === night.slug, pub?.audioUrl ?? "");
check("8. the programme page read model returns the linked recording", (await getAudioForEventId(night.id)).some((r) => r.id === draft.id));

// Edit the 31st Night through the real admin write path.
await saveProgrammeRecord(superAdmin, {
  id: night.id, title: night.title, summary: night.summary ?? "Watch night.",
  description: night.description, category: night.category, startsAt: night.startsAt, endsAt: night.endsAt,
  venue: "Proof venue — Sakumono", requiresRegistration: false, capacity: null, publish: true,
  isFeatured: true, promotionHeadline: "Close the year with us — proof headline.",
});
const entry = findProgramme(mergeProgrammes({ events: await getEvents(), from: "2026-12-01" }), night.slug);
check("9. editing the 31st Night updates the public read model (venue + headline + featured)",
  Boolean(entry?.venue === "Proof venue — Sakumono" && entry?.promotionHeadline?.includes("proof headline") && entry?.isFeatured === true),
  `venue=${entry?.venue}`);

await setAudioPublished(mediaAdmin, draft.id, false);
check("10. unpublishing withdraws the recording publicly", !(await getPublishedAudio()).some((r) => r.id === draft.id));

if (leavePublished) {
  await setAudioPublished(mediaAdmin, draft.id, true);
  console.log(`\nAUDIO_SLUG=${pub?.slug ?? ""}`);
  console.log(`PROGRAMME_SLUG=${night.slug}`);
  console.log("Leave-published: one recording is public for screenshots.");
} else {
  await q(`DELETE FROM audio_recordings WHERE id = $1`, [draft.id]);
  await deleteIfUnused(asset.id);
  // restore the seeded venue/headline so a re-run against a kept dir stays stable
  await saveProgrammeRecord(superAdmin, {
    id: night.id, title: night.title, summary: night.summary ?? "Watch night.", description: night.description,
    category: night.category, startsAt: night.startsAt, endsAt: night.endsAt,
    venue: "JWPW+398, Sakumono, Greater Accra Region, Ghana", requiresRegistration: false, capacity: null,
    publish: true, isFeatured: true, promotionHeadline: "Close the year with us — 31st Night Service.",
  }).catch(() => undefined);
  console.log("\nSynthetic audio removed; seeded 31st Night details restored.");
}

async function deleteIfUnused(id: string) {
  const { deleteAssetIfUnused } = await import("@/lib/media/store");
  await deleteAssetIfUnused(id).catch(() => undefined);
  const gone = (await getAsset(id)) === null;
  check("11. deleting the recording releases its audio file", gone);
}

console.log(`\n${failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECK(S) FAILED`}`);
if (owned) rmSync(process.env.PGLITE_DATA_DIR!, { recursive: true, force: true });
process.exit(failures === 0 ? 0 : 1);
