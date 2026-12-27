/**
 * The Live section.
 *
 * The rule the church was explicit about: **never fake live state**. A page may
 * only say "LIVE NOW" when an administrator has marked a stream live *and* the
 * scheduled end has not passed *and* the stream is published. Everywhere else the
 * page says what is actually true — upcoming, off air, or "watch the recording".
 *
 * Embeds are restricted to https URLs on the providers the church actually uses,
 * so an admin cannot paste a `javascript:` URL or an arbitrary third-party frame
 * into a public page.
 */
import { q, queryOne } from "@/lib/db";
import { previewContentMode } from "@/lib/preview-mode";
import { LIVE_STATES, type LiveState } from "./catalogue";

export { LIVE_STATES };
export type { LiveState };

export type Stream = {
  id: string;
  title: string;
  provider: string;
  embedUrl: string | null;
  watchUrl: string | null;
  posterUrl: string | null;
  recordingUrl: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  state: LiveState;
  isPublished: boolean;
  createdAt: string;
};

const ALLOWED_HOSTS = [
  "youtube.com",
  "www.youtube.com",
  "youtu.be",
  "www.facebook.com",
  "facebook.com",
  "vimeo.com",
  "player.vimeo.com",
];

/** Only https URLs on a known video host are embedded. Anything else is rejected. */
export function isAllowedVideoUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:") return false;
    return ALLOWED_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

/** A 11-character YouTube id, from either a watch URL or a youtu.be link. */
export function youtubeId(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.hostname === "youtu.be") return url.pathname.slice(1, 12) || null;
    const id = url.searchParams.get("v");
    if (id) return id.slice(0, 11);
    const embed = url.pathname.match(/\/embed\/([A-Za-z0-9_-]{11})/);
    return embed ? embed[1] : null;
  } catch {
    return null;
  }
}

/**
 * The truthful state to render. This is the single place the decision is made, so
 * the public page, the admin preview and the API cannot disagree.
 */
export function resolveState(stream: Stream, now: Date = new Date()): LiveState {
  if (!stream.isPublished) return "off_air";
  const start = stream.scheduledStart ? new Date(stream.scheduledStart) : null;
  const end = stream.scheduledEnd ? new Date(stream.scheduledEnd) : null;
  if (stream.state === "recorded") return "recorded";
  if (start && now < start) return "upcoming";
  if (stream.state === "live") {
    // A stream that should have ended is not live any more, whatever the record says.
    if (end && now > end) return "off_air";
    return "live";
  }
  if (end && now > end && (stream.recordingUrl || stream.watchUrl)) return "recorded";
  return "off_air";
}

export type Banner = {
  state: LiveState;
  eyebrow: string;
  heading: string;
  body: string;
  cta: { label: string; href: string } | null;
};

/**
 * The public panel. The `off_air` copy is the honest default the church already
 * uses on /sermons: no dead player, no invented "we'll be right back".
 */
export function bannerFor(stream: Stream | null, now: Date = new Date()): Banner {
  if (!stream) {
    return {
      state: "off_air",
      eyebrow: "Live",
      heading: "No live stream is running",
      body: "When the church streams a service, the player appears on this page. Nothing is streamed between services.",
      cta: null,
    };
  }
  const state = resolveState(stream, now);
  if (state === "live") {
    return {
      state,
      eyebrow: "Live now",
      heading: stream.title,
      body: "The service is streaming now. If the player does not start, open the watch link.",
      cta: stream.watchUrl ? { label: "Open the stream", href: stream.watchUrl } : null,
    };
  }
  if (state === "upcoming") {
    return {
      state,
      eyebrow: "Upcoming",
      heading: stream.title,
      body: "This service has not started. The player appears here when the stream begins.",
      cta: null,
    };
  }
  if (state === "recorded") {
    return {
      state,
      eyebrow: "Recording",
      heading: stream.title,
      body: "This service has finished. The recording is available to watch.",
      cta: stream.recordingUrl ? { label: "Watch the recording", href: stream.recordingUrl } : null,
    };
  }
  return {
    state: "off_air",
    eyebrow: "Off air",
    heading: "No live stream is running",
    body: "The most recent service has finished. The recording appears in the sermon archive once it is published.",
    cta: null,
  };
}

export function validateStreamInput(input: {
  title: string;
  embedUrl?: string | null;
  watchUrl?: string | null;
  recordingUrl?: string | null;
  posterUrl?: string | null;
  scheduledStart?: string | null;
  scheduledEnd?: string | null;
}): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.title.trim().length < 3) errors.title = "Give the stream a title.";
  for (const [field, label] of [
    ["embedUrl", "Embed link"],
    ["watchUrl", "Watch link"],
    ["recordingUrl", "Recording link"],
    ["posterUrl", "Poster image"],
  ] as const) {
    const value = input[field];
    if (value && value.trim() && !isAllowedVideoUrl(value)) {
      errors[field] = `${label} must be an https link on YouTube, Facebook or Vimeo.`;
    }
  }
  if (input.scheduledStart && input.scheduledEnd) {
    if (new Date(input.scheduledEnd) <= new Date(input.scheduledStart)) {
      errors.scheduledEnd = "The end time must be after the start time.";
    }
  }
  return errors;
}

function mapStream(row: Record<string, unknown>): Stream {
  return {
    id: String(row.id),
    title: String(row.title),
    provider: String(row.provider),
    embedUrl: (row.embedUrl as string) ?? null,
    watchUrl: (row.watchUrl as string) ?? null,
    posterUrl: (row.posterUrl as string) ?? null,
    recordingUrl: (row.recordingUrl as string) ?? null,
    scheduledStart: (row.scheduledStart as string) ?? null,
    scheduledEnd: (row.scheduledEnd as string) ?? null,
    state: row.state as LiveState,
    isPublished: Boolean(row.isPublished),
    createdAt: String(row.createdAt),
  };
}

const SELECT = `SELECT id, title, provider, embed_url AS "embedUrl", watch_url AS "watchUrl",
       poster_url AS "posterUrl", recording_url AS "recordingUrl",
       scheduled_start AS "scheduledStart", scheduled_end AS "scheduledEnd",
       state, is_published AS "isPublished", created_at AS "createdAt"
  FROM live_streams`;

export async function listStreams(limit = 40): Promise<Stream[]> {
  // No database on a preview: there is no stream to report, and saying so is the
  // honest answer this section is built on. See `src/lib/preview-mode.ts`.
  if (previewContentMode()) return [];
  const rows = await q<Record<string, unknown>>(
    `${SELECT} ORDER BY COALESCE(scheduled_start, created_at) DESC LIMIT $1`,
    [limit],
  );
  return rows.map(mapStream);
}

/** The published stream whose scheduled window is nearest to now. */
export async function currentStream(now: Date = new Date()): Promise<Stream | null> {
  if (previewContentMode()) return null;
  const row = await queryOne<Record<string, unknown>>(
    `${SELECT}
      WHERE is_published = true
        AND (scheduled_end IS NULL OR scheduled_end > $1::timestamptz - interval '12 hours')
      ORDER BY COALESCE(scheduled_start, created_at) DESC
      LIMIT 1`,
    [now.toISOString()],
  );
  return row ? mapStream(row) : null;
}

/**
 * Finished services whose recording is published. Offered on the Live page so a
 * visitor who missed the stream has somewhere to go that is not a dead player.
 */
export async function recentRecordings(limit = 4, now: Date = new Date()): Promise<Stream[]> {
  if (previewContentMode()) return [];
  const rows = await q<Record<string, unknown>>(
    `${SELECT}
      WHERE is_published = true
        AND recording_url IS NOT NULL
        AND (scheduled_end IS NULL OR scheduled_end < $1::timestamptz)
      ORDER BY COALESCE(scheduled_end, scheduled_start, created_at) DESC
      LIMIT $2`,
    [now.toISOString(), limit],
  );
  return rows.map(mapStream);
}

export async function upcomingStreams(limit = 5, now: Date = new Date()): Promise<Stream[]> {
  if (previewContentMode()) return [];
  const rows = await q<Record<string, unknown>>(
    `${SELECT}
      WHERE is_published = true AND scheduled_start > $1::timestamptz
      ORDER BY scheduled_start ASC LIMIT $2`,
    [now.toISOString(), limit],
  );
  return rows.map(mapStream);
}
