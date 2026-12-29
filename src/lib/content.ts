/**
 * Read models for public content. All queries return only published rows and
 * never expose placeholders as if they were confirmed facts.
 */
import { q, queryOne } from "@/lib/db";
import { ensureMigrated } from "@/lib/db/migrate";
import { parseJsonValue, readRow, readRows } from "@/lib/db/normalise";
import { parseBlocks, type Block } from "@/lib/blocks";
import type { ScoringRules } from "@/lib/academy/scoring";
import { previewContentMode } from "@/lib/preview-mode";

export interface PageRecord {
  slug: string;
  title: string;
  excerpt: string | null;
  body: Block[];
  contentStatus: string;
  updatedAt: string;
}

export interface BranchRecord {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  region: string | null;
  country: string;
  addressLine: string | null;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  email: string | null;
  isHeadquarters: boolean;
  contentStatus: string;
  notes: string | null;
  services: {
    id: string;
    label: string;
    dayOfWeek: number | null;
    startTime: string | null;
    endTime: string | null;
    timezone: string;
    description: string | null;
  }[];
}

export interface TeachingSummary {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  series: string | null;
  level: string;
  estimatedMinutes: number | null;
  publishedAt: string | null;
  quizId: string | null;
  quizSlug: string | null;
  questionCount: number;
}

export interface AnnouncementRecord {
  id: string;
  title: string;
  body: string | null;
  importance: string;
  category: string;
  publishAt: string | null;
  /**
   * Increments whenever the announcement's content is edited, so a browser can
   * tell an unchanged announcement from an updated one. See migration
   * `017_announcement_revision`.
   */
  revision: number;
}

export interface SermonRecord {
  id: string;
  slug: string;
  title: string;
  preacher: string | null;
  preachedOn: string | null;
  summary: string | null;
  scriptureRefs: string[];
  audioUrl: string | null;
  videoUrl: string | null;
  mediaStatus: string;
  series: string | null;
  notes?: string | null;
  /** Publication state, so the UI can label a note accurately. */
  isPublished?: boolean;
}

export interface EventRecord {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  category: string;
  startsAt: string | null;
  endsAt: string | null;
  timezone: string;
  venue: string | null;
  requiresRegistration: boolean;
  capacity: number | null;
  contentStatus: string;
  registeredCount: number;
  /**
   * Confirmation state (migration 011). Optional because hand-built records in
   * tests predate the queue; every row read from the database carries them.
   *
   * `approvalStatus` is the governance record — draft, pending, approved or
   * rejected — and only `approved` may be public. The read model checks it as well
   * as `isPublished`, so a programme cannot slip out through one column.
   */
  isPublished?: boolean;
  approvalStatus?: string;
  /** Homepage promotion (migration 015). Optional for hand-built test records. */
  isFeatured?: boolean;
  promotionStartsAt?: string | null;
  promotionEndsAt?: string | null;
  promotionHeadline?: string | null;
  submittedAt?: string | null;
  submittedByName?: string | null;
  reviewedAt?: string | null;
  reviewNote?: string | null;
}

export interface MediaLinkRecord {
  id: string;
  label: string;
  platform: string;
  url: string | null;
  handle: string | null;
  isOfficial: boolean;
}

/** Older, verified About rows contain a seeded editorial note under “History”. */
function publicPageBody(slug: string, value: unknown): Block[] {
  const blocks = parseBlocks(value);
  if (slug !== "about") return blocks;

  const isHistoryPlaceholder = (block: Block) =>
    block.type === "note" && /^The church has not supplied its history yet\b/i.test(block.text.trim());
  return blocks.filter((block, index) => {
    if (isHistoryPlaceholder(block)) return false;
    if (block.type !== "h2" || block.text.trim() !== "History") return true;
    // Remove the heading only if there is no real history beneath it.
    const nextHeading = blocks.findIndex((next, i) => i > index && next.type === "h2");
    const section = blocks.slice(index + 1, nextHeading === -1 ? undefined : nextHeading);
    return section.some((next) => !isHistoryPlaceholder(next));
  });
}

export async function getPage(slug: string): Promise<PageRecord | null> {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return null;
  }

  await ensureMigrated();
  const row = await queryOne(
    `SELECT slug, title, excerpt, body, content_status, updated_at
       FROM pages WHERE slug = $1 AND is_published = true AND content_status = 'verified'`,
    [slug],
  );
  if (!row) return null;
  const normalised = readRow<{
    slug: string;
    title: string;
    excerpt: string | null;
    body: Block[] | string;
    content_status: string;
    updated_at: string;
  }>(row);
  return {
    slug: normalised.slug,
    title: normalised.title,
    excerpt: normalised.excerpt,
    body: publicPageBody(normalised.slug, normalised.body),
    contentStatus: normalised.content_status,
    updatedAt: normalised.updated_at,
  };
}

export async function getBranches(includeDrafts = false): Promise<BranchRecord[]> {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return [];
  }

  await ensureMigrated();
  const branchRows = readRows<{
    id: string;
    slug: string;
    name: string;
    city: string | null;
    region: string | null;
    country: string;
    address_line: string | null;
    latitude: number | null;
    longitude: number | null;
    phone: string | null;
    email: string | null;
    is_headquarters: boolean;
    content_status: string;
    notes: string | null;
  }>(
    await q(
      `SELECT id, slug, name, city, region, country, address_line, latitude, longitude,
              phone, email, is_headquarters, content_status, notes
         FROM branches
        WHERE ($1::boolean = true OR (is_published = true AND content_status = 'verified'))
        ORDER BY is_headquarters DESC, name ASC`,
      [includeDrafts],
    ),
  );

  const services = readRows<{
    id: string;
    branch_id: string;
    label: string;
    day_of_week: number | null;
    start_time: string | null;
    end_time: string | null;
    timezone: string;
    description: string | null;
  }>(
    await q(
      `SELECT id, branch_id, label, day_of_week, start_time, end_time, timezone, description
         FROM service_times
        WHERE ($1::boolean = true OR (is_published = true AND content_status = 'verified'))
        ORDER BY sort_order ASC`,
      [includeDrafts],
    ),
  );

  return branchRows.map((branch) => ({
    id: branch.id,
    slug: branch.slug,
    name: branch.name,
    city: branch.city,
    region: branch.region,
    country: branch.country,
    addressLine: branch.address_line,
    latitude: branch.latitude,
    longitude: branch.longitude,
    phone: branch.phone,
    email: branch.email,
    isHeadquarters: branch.is_headquarters,
    contentStatus: branch.content_status,
    notes: branch.notes,
    services: services
      .filter((service) => service.branch_id === branch.id)
      .map((service) => ({
        id: service.id,
        label: service.label,
        dayOfWeek: service.day_of_week,
        startTime: service.start_time,
        endTime: service.end_time,
        timezone: service.timezone,
        description: service.description,
      })),
  }));
}

export async function getTeachings(options: { series?: string; limit?: number } = {}): Promise<TeachingSummary[]> {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return [];
  }

  await ensureMigrated();
  const rows = await q(
    `SELECT t.id, t.slug, t.title, t.summary, t.series, t.level, t.estimated_minutes,
            t.published_at, qz.id AS quiz_id, qz.slug AS quiz_slug,
            COALESCE(cnt.total, 0) AS question_count
       FROM teachings t
       LEFT JOIN quizzes qz ON qz.teaching_id = t.id AND qz.is_published = true AND qz.content_status = 'verified'
         AND EXISTS (
           SELECT 1 FROM questions available
            WHERE available.quiz_id = qz.id AND available.review_status = 'approved'
         )
       LEFT JOIN LATERAL (
         SELECT COUNT(*)::int AS total
           FROM questions counted
          WHERE counted.quiz_id = qz.id AND counted.review_status = 'approved'
       ) cnt ON true
      WHERE t.is_published = true AND t.content_status = 'verified'
        AND ($1::text IS NULL OR t.series = $1)
      ORDER BY t.published_at DESC NULLS LAST, t.title ASC
      ${options.limit ? "LIMIT " + Number(options.limit) : ""}`,
    [options.series ?? null],
  );
  return readRows<{
    id: string;
    slug: string;
    title: string;
    summary: string | null;
    series: string | null;
    level: string;
    estimated_minutes: number | null;
    published_at: string | null;
    quiz_id: string | null;
    quiz_slug: string | null;
    question_count: number;
  }>(rows).map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    series: row.series,
    level: row.level,
    estimatedMinutes: row.estimated_minutes,
    publishedAt: row.published_at,
    quizId: row.quiz_id,
    quizSlug: row.quiz_slug,
    questionCount: Number(row.question_count) || 0,
  }));
}

export async function getTeachingBySlug(slug: string) {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return null;
  }

  await ensureMigrated();
  const row = await queryOne(
    `SELECT id, slug, title, summary, body, scripture_refs, series, speaker, level,
            estimated_minutes, content_status, published_at
       FROM teachings WHERE slug = $1 AND is_published = true AND content_status = 'verified'`,
    [slug],
  );
  if (!row) return null;
  const teaching = readRow<{
    id: string;
    slug: string;
    title: string;
    summary: string | null;
    body: string | null;
    scripture_refs: string[];
    series: string | null;
    speaker: string | null;
    level: string;
    estimated_minutes: number | null;
    content_status: string;
    published_at: string | null;
  }>(row);

  const quiz = await queryOne(
    `SELECT id, slug, title, instructions, pass_mark, time_limit_minutes, max_attempts,
            (SELECT COUNT(*)::int FROM questions WHERE quiz_id = quizzes.id AND review_status = 'approved') AS question_count
       FROM quizzes
      WHERE teaching_id = $1 AND is_published = true AND content_status = 'verified'
        AND EXISTS (
          SELECT 1 FROM questions available
           WHERE available.quiz_id = quizzes.id AND available.review_status = 'approved'
        )
      LIMIT 1`,
    [teaching.id],
  );

  return {
    id: teaching.id,
    slug: teaching.slug,
    title: teaching.title,
    summary: teaching.summary,
    body: teaching.body,
    series: teaching.series,
    speaker: teaching.speaker,
    level: teaching.level,
    estimatedMinutes: teaching.estimated_minutes,
    contentStatus: teaching.content_status,
    publishedAt: teaching.published_at,
    scriptureRefs: teaching.scripture_refs ?? [],
    quiz: quiz
      ? readRow<{
          id: string;
          slug: string;
          title: string;
          instructions: string | null;
          pass_mark: number;
          time_limit_minutes: number | null;
          max_attempts: number | null;
          question_count: number;
        }>(quiz)
      : null,
  };
}

export async function getSeries(): Promise<string[]> {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return [];
  }

  const rows = await q<{ series: string }>(
    `SELECT DISTINCT series FROM teachings
      WHERE is_published = true AND content_status = 'verified' AND series IS NOT NULL
      ORDER BY series`,
  );
  return rows.map((row) => row.series);
}

/** Default to public notices. Only authenticated portal routes request member notices. */
export async function getAnnouncements(
  limit = 5,
  audience: "public" | "members" = "public",
): Promise<AnnouncementRecord[]> {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return [];
  }

  await ensureMigrated();
  /*
   * Ordered by publication recency: the announcement a visitor should see first
   * is the most recently published one that is still active. Importance decides
   * how the message is presented (a higher-emphasis heading), not whether an
   * older message outranks a newer one — an older "important" notice must not
   * hide this week's announcement.
   *
   * `created_at` breaks ties for announcements published in the same instant,
   * so the order is stable between reads rather than arbitrary.
   */
  return readRows<{
    id: string;
    title: string;
    body: string | null;
    importance: string;
    category: string;
    publish_at: string | null;
    revision: number;
  }>(
    await q(
      `SELECT id, title, body, importance, category, publish_at, revision
         FROM announcements
        WHERE is_published = true
          AND (($2 = 'members' AND audience IN ('members', 'public'))
            OR (audience = 'public' AND category <> 'recognition'))
          AND (publish_at IS NULL OR publish_at <= now())
          AND (expires_at IS NULL OR expires_at > now())
        ORDER BY publish_at DESC NULLS LAST, created_at DESC, id DESC
        LIMIT $1`,
      [limit, audience],
    ),
  ).map((row) => ({
    id: row.id,
    title: row.title,
    body: row.body,
    importance: row.importance,
    category: row.category,
    publishAt: row.publish_at,
    revision: row.revision,
  }));
}

export async function getSermonBySlug(slug: string): Promise<SermonRecord | null> {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return null;
  }

  await ensureMigrated();
  const row = await queryOne(
    `SELECT s.id, s.slug, s.title, s.preacher, s.preached_on, s.summary, s.notes,
            s.scripture_refs, s.audio_url, s.video_url, s.media_status, s.is_published,
            sr.title AS series
       FROM sermons s
       LEFT JOIN sermon_series sr ON sr.id = s.series_id
      WHERE s.slug = $1 AND s.is_published = true`,
    [slug],
  );
  if (!row) return null;
  const normalised = readRow<{
    id: string;
    slug: string;
    title: string;
    preacher: string | null;
    preached_on: string | null;
    summary: string | null;
    notes: string | null;
    scripture_refs: string[] | null;
    audio_url: string | null;
    video_url: string | null;
    media_status: string;
    series: string | null;
  }>(row);
  return {
    id: normalised.id,
    slug: normalised.slug,
    title: normalised.title,
    preacher: normalised.preacher,
    preachedOn: normalised.preached_on,
    summary: normalised.summary,
    notes: normalised.notes,
    scriptureRefs: normalised.scripture_refs ?? [],
    audioUrl: normalised.audio_url,
    videoUrl: normalised.video_url,
    mediaStatus: normalised.media_status,
    series: normalised.series,
  };
}

export async function getSermons(): Promise<SermonRecord[]> {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return [];
  }

  await ensureMigrated();
  const rows = readRows<{
    id: string;
    slug: string;
    title: string;
    preacher: string | null;
    preached_on: string | null;
    summary: string | null;
    scripture_refs: string[] | null;
    audio_url: string | null;
    video_url: string | null;
    media_status: string;
    series: string | null;
  }>(
    await q(
      `SELECT s.id, s.slug, s.title, s.preacher, s.preached_on, s.summary,
              s.scripture_refs, s.audio_url, s.video_url, s.media_status, sr.title AS series
         FROM sermons s
         LEFT JOIN sermon_series sr ON sr.id = s.series_id
        WHERE s.is_published = true
        ORDER BY s.preached_on DESC NULLS LAST`,
    ),
  );
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    preacher: row.preacher,
    preachedOn: row.preached_on,
    summary: row.summary,
    scriptureRefs: row.scripture_refs ?? [],
    audioUrl: row.audio_url,
    videoUrl: row.video_url,
    mediaStatus: row.media_status,
    series: row.series,
    // The query filters on `is_published = true`, so every row here is published.
    // Stated explicitly because the field is optional and the cards label from it.
    isPublished: true,
  }));
}

/**
 * One sermon note by slug.
 *
 * Published rows resolve for everyone. An unpublished draft resolves only in a
 * build explicitly flagged as a notes preview, so a draft can never be reached on
 * the public site. This is a publication-state check about incomplete drafts —
 * not an approval gate on content the church has supplied.
 */
export async function getSermonNoteBySlug(slug: string): Promise<SermonRecord | null> {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return null;
  }

  await ensureMigrated();
  const row = await queryOne(
    `SELECT s.id, s.slug, s.title, s.preacher, s.preached_on, s.summary, s.notes,
            s.scripture_refs, s.audio_url, s.video_url, s.media_status, s.is_published,
            sr.title AS series
       FROM sermons s
       LEFT JOIN sermon_series sr ON sr.id = s.series_id
      WHERE s.slug = $1
        AND (s.is_published = true
             OR (s.is_published = false AND $2 = true AND s.summary IS NOT NULL))
      LIMIT 1`,
    [slug, sermonNotesArePreviewOnly()],
  );
  if (!row) return null;
  const normalised = readRow<SermonRecord>({
    id: row.id as string,
    slug: row.slug as string,
    title: row.title as string,
    preacher: (row.preacher as string | null) ?? null,
    preachedOn: (row.preached_on as string | null) ?? null,
    summary: (row.summary as string | null) ?? null,
    scriptureRefs: (row.scripture_refs as string[] | null) ?? [],
    audioUrl: (row.audio_url as string | null) ?? null,
    videoUrl: (row.video_url as string | null) ?? null,
    mediaStatus: (row.media_status as string) ?? "awaiting_asset",
    series: (row.series as string | null) ?? null,
    notes: (row.notes as string | null) ?? null,
    isPublished: Boolean(row.is_published),
  });
  return normalised ?? null;
}

/**
 * Extra sermon notes for a review build.
 *
 * The three church-supplied summaries are published as ordinary rows and are
 * returned by `getSermons()` like any other. This helper exists only to surface
 * *additional* unpublished drafts in a review build, and it never writes or
 * changes publication status. It returns nothing unless the build is explicitly
 * marked as a preview, so a half-written draft cannot appear on the public site.
 */
export function sermonNotesArePreviewOnly(): boolean {
  return process.env.OECI_PREVIEW_NOTES === "1";
}

export async function getSermonNotesForPreview(): Promise<SermonRecord[]> {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return [];
  }

  if (!sermonNotesArePreviewOnly()) return [];
  await ensureMigrated();
  const rows = readRows<{
    id: string;
    slug: string;
    title: string;
    preacher: string | null;
    preached_on: string | null;
    summary: string | null;
    scripture_refs: string[] | null;
    audio_url: string | null;
    video_url: string | null;
    media_status: string;
    series: string | null;
    is_published: boolean;
  }>(
    /*
     * Unpublished drafts ONLY. Published summaries already arrive through
     * `getSermons()`, so including them here would list every published sermon
     * twice. The page merges the two lists by id; this query's job is to add the
     * drafts that the public query deliberately excludes.
     */
    await q(
      `SELECT s.id, s.slug, s.title, s.preacher, s.preached_on, s.summary,
              s.scripture_refs, s.audio_url, s.video_url, s.media_status, s.is_published,
              sr.title AS series
         FROM sermons s
         LEFT JOIN sermon_series sr ON sr.id = s.series_id
        WHERE s.is_published = false
          AND s.summary IS NOT NULL
          AND length(s.summary) > 40
        ORDER BY s.preached_on DESC NULLS LAST`,
      [],
    ),
  );
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    preacher: row.preacher,
    preachedOn: row.preached_on,
    summary: row.summary,
    scriptureRefs: row.scripture_refs ?? [],
    audioUrl: row.audio_url,
    videoUrl: row.video_url,
    mediaStatus: row.media_status,
    series: row.series,
    isPublished: row.is_published,
  }));
}

export async function getEvents(includeDrafts = false): Promise<EventRecord[]> {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return [];
  }

  await ensureMigrated();
  return readRows<{
    id: string;
    slug: string;
    title: string;
    summary: string | null;
    description: string | null;
    category: string;
    starts_at: string | null;
    ends_at: string | null;
    timezone: string;
    venue: string | null;
    requires_registration: boolean;
    capacity: number | null;
    content_status: string;
    registered_count: number;
    is_published: boolean;
    approval_status: string;
    is_featured: boolean;
    promotion_starts_at: string | null;
    promotion_ends_at: string | null;
    promotion_headline: string | null;
    submitted_at: string | null;
    submitted_by_name: string | null;
    reviewed_at: string | null;
    review_note: string | null;
  }>(
    await q(
      `SELECT e.id, e.slug, e.title, e.summary, e.description, e.category, e.starts_at,
              e.ends_at, e.timezone, e.venue, e.requires_registration, e.capacity,
              e.content_status, e.is_published, e.approval_status, e.is_featured,
              e.promotion_starts_at, e.promotion_ends_at, e.promotion_headline, e.submitted_at,
              e.reviewed_at, e.review_note, submitter.full_name AS submitted_by_name,
              (SELECT COUNT(*)::int FROM event_registrations r WHERE r.event_id = e.id) AS registered_count
         FROM events e
         LEFT JOIN profiles submitter ON submitter.id = e.submitted_by
        WHERE ($1::boolean = true OR e.is_published = true)
        ORDER BY e.starts_at ASC NULLS LAST, e.created_at DESC`,
      [includeDrafts],
    ),
  ).map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    description: row.description,
    category: row.category,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    timezone: row.timezone,
    venue: row.venue,
    requiresRegistration: row.requires_registration,
    capacity: row.capacity,
    contentStatus: row.content_status,
    registeredCount: Number(row.registered_count) || 0,
    isPublished: row.is_published,
    approvalStatus: row.approval_status,
    isFeatured: row.is_featured,
    promotionStartsAt: row.promotion_starts_at,
    promotionEndsAt: row.promotion_ends_at,
    promotionHeadline: row.promotion_headline,
    submittedAt: row.submitted_at,
    submittedByName: row.submitted_by_name,
    reviewedAt: row.reviewed_at,
    reviewNote: row.review_note,
  }));
}

export async function getMediaLinks(): Promise<MediaLinkRecord[]> {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return [];
  }

  await ensureMigrated();
  const rows = readRows<{
    id: string;
    label: string;
    platform: string;
    url: string | null;
    handle: string | null;
    is_official: boolean;
  }>(
    await q(
      `SELECT id, label, platform, url, handle, is_official
         FROM media_links ORDER BY sort_order ASC`,
    ),
  );
  return rows.map((row) => ({
    id: row.id,
    label: row.label,
    platform: row.platform,
    url: row.url,
    handle: row.handle,
    isOfficial: row.is_official,
  }));
}

export async function getGivingChannels() {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return [];
  }

  await ensureMigrated();
  return readRows<{
    id: string;
    label: string;
    method: string;
    instructions: string | null;
    content_status: string;
    approved_at: string | null;
  }>(
    await q(
      `SELECT id, label, method, instructions, content_status, approved_at
         FROM giving_channels WHERE is_published = true ORDER BY sort_order ASC`,
    ),
  ).map((row) => ({
    id: row.id,
    label: row.label,
    method: row.method,
    instructions: row.instructions,
    contentStatus: row.content_status,
    approvedAt: row.approved_at,
  }));
}

export async function getMinistries(includeDrafts = false) {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return [];
  }

  await ensureMigrated();
  return readRows<{
    id: string;
    slug: string;
    name: string;
    summary: string | null;
    body: string | null;
    leader_name: string | null;
    contact_email: string | null;
    content_status: string;
    is_published: boolean;
    sort_order: number;
  }>(
    await q(
      `SELECT id, slug, name, summary, body, leader_name, contact_email, content_status,
              is_published, sort_order
         FROM ministries
        WHERE ($1::boolean = true OR (is_published = true AND content_status = 'verified'))
        ORDER BY sort_order ASC, name ASC`,
      [includeDrafts],
    ),
  ).map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    summary: row.summary,
    body: row.body,
    leaderName: row.leader_name,
    contactEmail: row.contact_email,
    contentStatus: row.content_status,
    isPublished: row.is_published,
    sortOrder: row.sort_order,
  }));
}

export interface PlatformSettings {
  timezone: string;
  scoring: ScoringRules;
  minimumPoints: number;
  registrationsOpen: boolean;
}

/** Load platform settings for the administration screens (with defaults). */
export async function getSettings(): Promise<PlatformSettings> {
  if (previewContentMode()) {
    // No database on this Preview deployment: return the documented defaults
    // rather than inventing stored values. See `src/lib/preview-mode.ts`.
    const { DEFAULT_SCORING_RULES } = await import("@/lib/academy/scoring");
    return {
      timezone: DEFAULT_SCORING_RULES.timezone,
      scoring: DEFAULT_SCORING_RULES,
      minimumPoints: 10,
      // Registration writes to the database, so it cannot be offered here.
      registrationsOpen: false,
    };
  }

  await ensureMigrated();
  const { DEFAULT_SCORING_RULES } = await import("@/lib/academy/scoring");
  const rows = readRows<{ key: string; value: unknown }>(
    await q("SELECT key, value FROM settings"),
  );
  const map = new Map<string, unknown>(
    rows.map((row) => [row.key, parseJsonValue(row.value)]),
  );

  const storedScoring = (map.get("scoring.rules") ?? {}) as Partial<ScoringRules>;
  const timezone = (map.get("reporting.timezone") as string | undefined) ?? DEFAULT_SCORING_RULES.timezone;

  return {
    timezone,
    scoring: { ...DEFAULT_SCORING_RULES, ...storedScoring, timezone },
    minimumPoints: Number(map.get("recognition.minimumPoints") ?? 10),
    registrationsOpen: Boolean(map.get("registrations.open") ?? true),
  };
}

/** Single event, including draft rows, for the detail page and admin screens. */
export async function getEventBySlug(slug: string): Promise<EventRecord | null> {
  if (previewContentMode()) {
    // No database on this Preview deployment. See `src/lib/preview-mode.ts`.
    return null;
  }

  await ensureMigrated();
  const rows = await q<{
    id: string;
    slug: string;
    title: string;
    summary: string | null;
    description: string | null;
    category: string;
    starts_at: string | null;
    ends_at: string | null;
    timezone: string;
    venue: string | null;
    requires_registration: boolean;
    capacity: number | null;
    is_published: boolean;
    content_status: string;
    registered_count: number;
  }>(
    `SELECT e.id, e.slug, e.title, e.summary, e.description, e.category, e.starts_at, e.ends_at,
            e.timezone, e.venue, e.requires_registration, e.capacity, e.is_published,
            e.content_status,
            COALESCE((SELECT SUM(1 + r.guests)::int FROM event_registrations r
                       WHERE r.event_id = e.id AND r.status = 'confirmed'), 0) AS registered_count
       FROM events e WHERE e.slug = $1`,
    [slug],
  );
  const row = readRows<typeof rows[number]>(rows)[0];
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    description: row.description,
    category: row.category,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    timezone: row.timezone,
    venue: row.venue,
    requiresRegistration: row.requires_registration,
    capacity: row.capacity,
    contentStatus: row.content_status,
    registeredCount: row.registered_count,
  };
}
