/**
 * Audio library: read model + administrator writes.
 *
 * One table (`audio_recordings`, migration 015) holds the metadata; the
 * bytes live in the existing `media_assets` store as `audio` assets, uploaded
 * through the same chunked pipeline as programme posters and videos. A
 * recording may link to at most one sermon, teaching or programme (enforced
 * by a CHECK constraint and re-validated here).
 *
 * Publication is permission-checked on the server:
 *   • `audio.manage`  — create, edit, upload, replace, organise, preview.
 *   • `audio.publish` — publish / unpublish (and delete).
 * A recording can only be published once it actually has audio attached.
 * Unpublished recordings never appear in the public read model, and their
 * bytes are refused by the media route (see src/app/media/[id]/[name]).
 */
import { q, queryOne } from "@/lib/db";
import { ensureMigrated } from "@/lib/db/migrate";
import { readRows } from "@/lib/db/normalise";
import { previewContentMode } from "@/lib/preview-mode";
import { recordActivity } from "@/lib/audit";
import { ForbiddenError, requirePermission, type Actor } from "@/lib/rbac";
import { deleteAssetIfUnused, getAsset, mediaUrl } from "@/lib/media/store";

export type AudioAssociationType = "sermon" | "teaching" | "programme";

export type AudioAssociation = {
  type: AudioAssociationType;
  /** Target record id, as stored. */
  id: string;
  slug: string;
  title: string;
  href: string;
};

export type AudioRecording = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  speaker: string | null;
  /** Civil date `YYYY-MM-DD`, or null when not supplied. */
  recordedOn: string | null;
  category: string;
  audioUrl: string | null;
  audioAssetId: string | null;
  coverUrl: string | null;
  coverAssetId: string | null;
  durationSeconds: number | null;
  isPublished: boolean;
  sortOrder: number;
  association: AudioAssociation | null;
};

export type AudioAssociationInput = {
  sermonId?: string | null;
  teachingId?: string | null;
  eventId?: string | null;
};

export type AudioRecordInput = {
  id?: string | null;
  title: string;
  description: string | null;
  speaker: string | null;
  recordedOn: string | null;
  category: string;
  audioAssetId: string | null;
  coverAssetId: string | null;
  durationSeconds: number | null;
  sortOrder?: number;
  association?: AudioAssociationInput;
};

type AudioRow = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  speaker: string | null;
  recorded_on: string | null;
  category: string;
  asset_id: string | null;
  cover_asset_id: string | null;
  duration_seconds: number | null;
  is_published: boolean;
  sort_order: number;
  audio_filename: string | null;
  cover_filename: string | null;
  sermon_id: string | null;
  teaching_id: string | null;
  event_id: string | null;
  sermon_slug: string | null;
  sermon_title: string | null;
  sermon_published: boolean | null;
  teaching_slug: string | null;
  teaching_title: string | null;
  teaching_published: boolean | null;
  event_slug: string | null;
  event_title: string | null;
  event_published: boolean | null;
};

const AUDIO_SELECT = `
  SELECT r.id, r.slug, r.title, r.description, r.speaker, r.recorded_on, r.category,
         r.asset_id, r.cover_asset_id, r.duration_seconds, r.is_published, r.sort_order,
         r.sermon_id, r.teaching_id, r.event_id,
         a.filename AS audio_filename, c.filename AS cover_filename,
         s.slug AS sermon_slug, s.title AS sermon_title, s.is_published AS sermon_published,
         t.slug AS teaching_slug, t.title AS teaching_title, t.is_published AS teaching_published,
         e.slug AS event_slug, e.title AS event_title,
         (e.is_published AND e.content_status = 'verified' AND e.approval_status = 'approved')
           AS event_published
    FROM audio_recordings r
    LEFT JOIN media_assets a ON a.id = r.asset_id
    LEFT JOIN media_assets c ON c.id = r.cover_asset_id
    LEFT JOIN sermons s ON s.id = r.sermon_id
    LEFT JOIN teachings t ON t.id = r.teaching_id
    LEFT JOIN events e ON e.id = r.event_id`;

function toRecording(row: AudioRow, includeDraftLink: boolean): AudioRecording {
  let association: AudioAssociation | null = null;
  // Public links only point at targets that are themselves public. Admin
  // reads (includeDraftLink) keep the link so drafts can be organised.
  if (row.sermon_id && row.sermon_slug && (includeDraftLink || row.sermon_published)) {
    association = { type: "sermon", id: row.sermon_id, slug: row.sermon_slug, title: row.sermon_title ?? "", href: `/sermons/${row.sermon_slug}` };
  } else if (row.teaching_id && row.teaching_slug && (includeDraftLink || row.teaching_published)) {
    association = { type: "teaching", id: row.teaching_id, slug: row.teaching_slug, title: row.teaching_title ?? "", href: `/academy/${row.teaching_slug}` };
  } else if (row.event_id && row.event_slug && (includeDraftLink || row.event_published)) {
    association = { type: "programme", id: row.event_id, slug: row.event_slug, title: row.event_title ?? "", href: `/events/${row.event_slug}` };
  }
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    speaker: row.speaker,
    recordedOn: row.recorded_on ? String(row.recorded_on).slice(0, 10) : null,
    category: row.category,
    audioAssetId: row.asset_id,
    audioUrl: row.asset_id && row.audio_filename ? mediaUrl({ id: row.asset_id, filename: row.audio_filename }) : null,
    coverAssetId: row.cover_asset_id,
    coverUrl: row.cover_asset_id && row.cover_filename ? mediaUrl({ id: row.cover_asset_id, filename: row.cover_filename }) : null,
    durationSeconds: row.duration_seconds,
    isPublished: row.is_published,
    sortOrder: Number(row.sort_order) || 100,
    association,
  };
}

async function loadAudio(where: string, params: readonly unknown[], includeDraftLink: boolean): Promise<AudioRecording[]> {
  const rows = readRows<AudioRow>(await q(`${AUDIO_SELECT} ${where}`, params as readonly never[]));
  return rows.map((row) => toRecording(row, includeDraftLink));
}

/** Published recordings for the public library, newest recording first. */
export async function getPublishedAudio(): Promise<AudioRecording[]> {
  if (previewContentMode()) return [];
  await ensureMigrated();
  return loadAudio(
    `WHERE r.is_published = true AND r.asset_id IS NOT NULL
     ORDER BY r.sort_order ASC, r.recorded_on DESC NULLS LAST, r.title ASC`,
    [],
    false,
  );
}

/** Every recording including drafts — administrator surfaces only. */
export async function getAllAudioForAdmin(): Promise<AudioRecording[]> {
  await ensureMigrated();
  return loadAudio(
    `ORDER BY r.is_published DESC, r.sort_order ASC, r.recorded_on DESC NULLS LAST, r.title ASC`,
    [],
    true,
  );
}

export async function getAudioByIdForAdmin(id: string): Promise<AudioRecording | null> {
  await ensureMigrated();
  const rows = await loadAudio(`WHERE r.id = $1`, [id], true);
  return rows[0] ?? null;
}

/** Published recordings linked to one sermon (by sermon slug). */
export async function getAudioForSermonSlug(slug: string): Promise<AudioRecording[]> {
  if (previewContentMode()) return [];
  await ensureMigrated();
  return loadAudio(
    `WHERE r.is_published = true AND r.asset_id IS NOT NULL AND s.slug = $1
     ORDER BY r.sort_order ASC, r.recorded_on DESC NULLS LAST`,
    [slug],
    false,
  );
}

/** Published recordings linked to one teaching (by teaching slug). */
export async function getAudioForTeachingSlug(slug: string): Promise<AudioRecording[]> {
  if (previewContentMode()) return [];
  await ensureMigrated();
  return loadAudio(
    `WHERE r.is_published = true AND r.asset_id IS NOT NULL AND t.slug = $1
     ORDER BY r.sort_order ASC, r.recorded_on DESC NULLS LAST`,
    [slug],
    false,
  );
}

/** Published recordings linked to one programme/event (by event id). */
export async function getAudioForEventId(eventId: string): Promise<AudioRecording[]> {
  if (previewContentMode()) return [];
  await ensureMigrated();
  return loadAudio(
    `WHERE r.is_published = true AND r.asset_id IS NOT NULL AND r.event_id = $1
     ORDER BY r.sort_order ASC, r.recorded_on DESC NULLS LAST`,
    [eventId],
    false,
  );
}

/* ------------------------------------------------------------ admin writes */

function audioSlug(title: string): string {
  return `${title.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 50)}-${Math.random().toString(36).slice(2, 5)}`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function assertAssociationExists(association: AudioAssociationInput): Promise<void> {
  const chosen = [
    ["sermons", association.sermonId, "sermon"],
    ["teachings", association.teachingId, "teaching"],
    ["events", association.eventId, "programme"],
  ] as const;
  let count = 0;
  for (const [table, id, label] of chosen) {
    if (!id) continue;
    count += 1;
    if (!UUID_RE.test(id)) throw new Error(`That ${label} link is not valid.`);
    const row = await queryOne<{ id: string }>(`SELECT id FROM ${table} WHERE id = $1`, [id]);
    if (!row) throw new Error(`The linked ${label} no longer exists. Please choose it again.`);
  }
  if (count > 1) throw new Error("An audio recording can link to only one sermon, teaching or programme.");
}

/**
 * Create or update one recording's metadata and file references.
 *
 * Publishing is NOT done here: it needs `audio.publish` and is a separate,
 * explicit step (`setAudioPublished`), mirroring the programme rule that a
 * crafted save cannot smuggle a recording onto the public site.
 */
export async function saveAudioRecord(
  actor: Actor | null,
  input: AudioRecordInput,
): Promise<{ id: string; isPublished: boolean }> {
  requirePermission(actor, "audio.manage");
  const association = input.association ?? {};
  await assertAssociationExists(association);

  if (input.audioAssetId) {
    const asset = await getAsset(input.audioAssetId);
    if (!asset) throw new Error("The audio file is no longer stored. Please upload it again.");
    if (asset.kind !== "audio") throw new Error("That file cannot be used as the audio recording.");
  }
  if (input.coverAssetId) {
    const asset = await getAsset(input.coverAssetId);
    if (!asset) throw new Error("The cover image is no longer stored. Please upload it again.");
    if (asset.kind !== "image") throw new Error("The cover must be an image.");
  }

  const sermonId = association.sermonId || null;
  const teachingId = association.teachingId || null;
  const eventId = association.eventId || null;
  const sortOrder = Number.isInteger(input.sortOrder) ? (input.sortOrder as number) : 100;

  let id: string;
  let previousAssetId: string | null = null;
  let previousCoverId: string | null = null;
  let isPublished = false;

  if (input.id) {
    const existing = await queryOne<{ asset_id: string | null; cover_asset_id: string | null; is_published: boolean }>(
      `SELECT asset_id, cover_asset_id, is_published FROM audio_recordings WHERE id = $1`,
      [input.id],
    );
    if (!existing) throw new Error("That recording no longer exists.");
    previousAssetId = existing.asset_id;
    previousCoverId = existing.cover_asset_id;
    isPublished = existing.is_published;
    await q(
      `UPDATE audio_recordings
          SET title = $2, description = $3, speaker = $4, recorded_on = $5, category = $6,
              asset_id = $7, cover_asset_id = $8, sermon_id = $9, teaching_id = $10,
              event_id = $11, duration_seconds = $12, sort_order = $13, updated_at = now()
        WHERE id = $1`,
      [
        input.id, input.title, input.description, input.speaker, input.recordedOn,
        input.category, input.audioAssetId, input.coverAssetId, sermonId, teachingId,
        eventId, input.durationSeconds, sortOrder,
      ],
    );
    id = input.id;
    await recordActivity(actor, {
      action: "audio.update", entityType: "audio_recording", entityId: id,
      summary: `Updated audio recording “${input.title}”`,
    });
  } else {
    const rows = await q<{ id: string }>(
      `INSERT INTO audio_recordings (slug, title, description, speaker, recorded_on, category,
          asset_id, cover_asset_id, sermon_id, teaching_id, event_id, duration_seconds,
          sort_order, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING id`,
      [
        audioSlug(input.title), input.title, input.description, input.speaker,
        input.recordedOn, input.category, input.audioAssetId, input.coverAssetId,
        sermonId, teachingId, eventId, input.durationSeconds, sortOrder, actor?.id ?? null,
      ],
    );
    id = rows[0]?.id ?? "";
    if (!id) throw new Error("The recording could not be saved.");
    await recordActivity(actor, {
      action: "audio.create", entityType: "audio_recording", entityId: id,
      summary: `Created audio recording “${input.title}”`,
    });
  }

  // Replacing a file releases the previous asset only when nothing else uses it.
  for (const oldId of [previousAssetId, previousCoverId]) {
    if (oldId && oldId !== input.audioAssetId && oldId !== input.coverAssetId) {
      await deleteAssetIfUnused(oldId).catch(() => undefined);
    }
  }
  return { id, isPublished };
}

/** Publish or unpublish one recording. Requires `audio.publish`. */
export async function setAudioPublished(
  actor: Actor | null,
  id: string,
  published: boolean,
): Promise<void> {
  requirePermission(actor, "audio.publish");
  const row = await queryOne<{ title: string; asset_id: string | null }>(
    `SELECT title, asset_id FROM audio_recordings WHERE id = $1`,
    [id],
  );
  if (!row) throw new Error("That recording no longer exists.");
  if (published && !row.asset_id) {
    throw new ForbiddenError("Add the audio file before publishing this recording.");
  }
  await q(`UPDATE audio_recordings SET is_published = $2, updated_at = now() WHERE id = $1`, [id, published]);
  await recordActivity(actor, {
    action: published ? "audio.publish" : "audio.unpublish",
    entityType: "audio_recording", entityId: id,
    summary: `${published ? "Published" : "Unpublished"} audio recording “${row.title}”`,
  });
}

/**
 * Delete one recording and release its files when nothing else uses them.
 * Requires `audio.publish`: removing a public recording is a publication act.
 */
export async function deleteAudioRecord(actor: Actor | null, id: string): Promise<void> {
  requirePermission(actor, "audio.publish");
  const row = await queryOne<{ title: string; asset_id: string | null; cover_asset_id: string | null }>(
    `SELECT title, asset_id, cover_asset_id FROM audio_recordings WHERE id = $1`,
    [id],
  );
  if (!row) throw new Error("That recording no longer exists.");
  await q(`DELETE FROM audio_recordings WHERE id = $1`, [id]);
  await recordActivity(actor, {
    action: "audio.delete", entityType: "audio_recording", entityId: id,
    summary: `Deleted audio recording “${row.title}”`,
  });
  for (const assetId of [row.asset_id, row.cover_asset_id]) {
    if (assetId) await deleteAssetIfUnused(assetId).catch(() => undefined);
  }
}

/** Organisation helpers for the admin form's association dropdowns. */
export async function audioAssociationOptions(): Promise<{
  sermons: { id: string; title: string }[];
  teachings: { id: string; title: string }[];
  events: { id: string; title: string }[];
}> {
  await ensureMigrated();
  const [sermons, teachings, events] = await Promise.all([
    q<{ id: string; title: string }>(`SELECT id, title FROM sermons ORDER BY preached_on DESC NULLS LAST, title ASC`),
    q<{ id: string; title: string }>(`SELECT id, title FROM teachings ORDER BY published_at DESC NULLS LAST, title ASC`),
    q<{ id: string; title: string }>(`SELECT id, title FROM events ORDER BY starts_at ASC NULLS LAST, title ASC`),
  ]);
  return { sermons, teachings, events };
}
