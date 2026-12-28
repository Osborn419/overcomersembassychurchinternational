/**
 * One programme list for the whole platform.
 *
 * Before this module there were two sources that could disagree:
 *
 *   • `events` rows, written through /admin/events, and
 *   • `CONFIRMED_PROGRAMMES`, a read-only overlay of dates the church supplied
 *     directly before the admin could publish them.
 *
 * The public events page merged them by hand, the homepage band read only the
 * overlay, and the AI assistant read only the overlay. A programme published in
 * the admin therefore reached the calendar but not the homepage or the
 * assistant, and the same programme could be listed twice.
 *
 * `mergeProgrammes` is now the single read model. Every surface — homepage,
 * /events, /events/[slug], the assistant briefing and the sitemap — builds its
 * list from here, so a change in the admin reaches all of them at once.
 *
 * Two honest rules are enforced here rather than in the pages:
 *
 *   1. Only records the church has actually published are shown: `is_published`
 *      (applied by `getEvents`) and `content_status = 'verified'`, with a real
 *      start time. A draft, an unpublished record and anything without a date
 *      is invisible everywhere, including to the assistant.
 *   2. Nothing is invented around a record. A published event with no venue or
 *      no summary renders an honest line instead of a guess.
 */
import type { EventRecord } from "./content";
import {
  PROGRAMME_TIMEZONE,
  programmeDateLong,
  todayInChurchTime,
  upcomingProgrammes,
  type ConfirmedProgramme,
} from "./confirmed-programmes";
import { formatInTimezone } from "./academy/periods";

/** Where a programme came from. Both are church-approved; they are labelled, not ranked. */
export type ProgrammeSource = "published" | "confirmed";
/** Present all-caps admin titles in a calmer editorial case without changing source data. */
export function displayProgrammeTitle(title: string): string {
  const value = title.trim();
  if (!value || value !== value.toLocaleUpperCase("en")) return value;
  return value.replace(/\S+/g, (word) => {
    if (/^[A-Z]{2,4}$/.test(word)) return word;
    return word.charAt(0) + word.slice(1).toLocaleLowerCase("en");
  });
}

export type Programme = {
  slug: string;
  title: string;
  /** Civil date in the church's timezone, `YYYY-MM-DD`. Safe to compare as text. */
  date: string;
  /** Full instant, when the church gave a time. `null` for a date-only programme. */
  startsAt: string | null;
  endsAt: string | null;
  /** Honest time line: the supplied times, or a plain statement that none was given. */
  timeNote: string;
  venue: string | null;
  note: string;
  source: ProgrammeSource;
  href: string;
  /** Administrator-controlled homepage featuring (published records only in practice). */
  isFeatured: boolean;
  promotionStartsAt: string | null;
  promotionEndsAt: string | null;
  promotionHeadline: string | null;
};

/** The church's civil date for an instant, as `YYYY-MM-DD`. */
export function churchDate(value: Date | string): string {
  const instant = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: PROGRAMME_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

function clockTime(value: Date | string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: PROGRAMME_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(typeof value === "string" ? new Date(value) : value);
}

/**
 * The time line for a published event.
 *
 * The church supplies one of three shapes: no time (a date only), a start time,
 * or a start and end. Each is stated as given; nothing is padded with a guess.
 */
export function eventTimeNote(event: Pick<EventRecord, "startsAt" | "endsAt" | "timezone">): string {
  if (!event.startsAt) return "Time to be confirmed.";
  const zone = event.timezone || PROGRAMME_TIMEZONE;
  const startClock = clockTime(event.startsAt);
  if (!event.endsAt) return `${startClock}, Ghana time.`;
  const sameDay = churchDate(event.startsAt) === churchDate(event.endsAt);
  if (sameDay) return `${startClock}–${clockTime(event.endsAt)}, Ghana time.`;
  return `${startClock} to ${formatInTimezone(event.endsAt, zone)}, Ghana time.`;
}

/**
 * A published, verified, approved event as a programme. Returns `null` when it
 * cannot be shown honestly.
 *
 * Three conditions, because two of them can be set by different code paths:
 * the row must be published, the church's content must be verified rather than a
 * placeholder, and — since migration 011 — the Super Admin must have confirmed it.
 * A record that predates the queue carries `approvalStatus` from the database
 * (backfilled to `approved` if it was already published), so nothing that is
 * public today disappears. Hand-built records in tests may omit it entirely.
 */
export function programmeFromEvent(event: EventRecord): Programme | null {
  if (!event.startsAt) return null;
  if (event.contentStatus !== "verified") return null;
  if (event.isPublished === false) return null;
  if (event.approvalStatus !== undefined && event.approvalStatus !== "approved") return null;
  const note = event.summary?.trim();
  return {
    slug: event.slug,
    title: event.title,
    date: churchDate(event.startsAt),
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    timeNote: eventTimeNote(event),
    venue: event.venue?.trim() || null,
    note: note && note.length > 0 ? note : "The church has published the date. Further details will appear here when they are supplied.",
    source: "published",
    href: `/events/${event.slug}`,
    isFeatured: Boolean(event.isFeatured),
    promotionStartsAt: event.promotionStartsAt ?? null,
    promotionEndsAt: event.promotionEndsAt ?? null,
    promotionHeadline: event.promotionHeadline?.trim() || null,
  };
}

/** A confirmed date from the church's read-only overlay. */
export function programmeFromConfirmed(programme: ConfirmedProgramme): Programme {
  return {
    slug: programme.slug,
    title: programme.title,
    date: programme.date,
    timeNote: programme.timeNote,
    venue: programme.venue?.trim() || null,
    note: programme.note,
    source: "confirmed",
    href: `/events/${programme.slug}`,
    startsAt: programme.startsAt ?? null,
    endsAt: programme.endsAt ?? null,
    isFeatured: Boolean(programme.isFeatured),
    promotionStartsAt: null,
    promotionEndsAt: null,
    promotionHeadline: null,
  };
}

function titleKey(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export type MergeOptions = {
  /** Published events, as returned by `getEvents()`. */
  events?: readonly EventRecord[];
  /** Defaults to the church's confirmed overlay, which is the approved copy. */
  confirmed?: readonly ConfirmedProgramme[];
  /** Civil date to start from. Defaults to today in Ghana. */
  from?: string;
};

/**
 * The one list every surface shows.
 *
 * Precedence: a published event wins over a confirmed overlay entry with the
 * same slug or the same date+title, because the published record is the
 * editable source of truth (see the loop comment). Nothing is listed twice,
 * and a past programme drops out.
 */
export function mergeProgrammes(options: MergeOptions = {}): Programme[] {
  const from = options.from ?? todayInChurchTime();
  const confirmed = options.confirmed ?? upcomingProgrammes();
  const list: Programme[] = [];
  const seenSlugs = new Set<string>();
  const seenDated = new Set<string>();

  /*
   * Published records first: a programme the church has published through
   * /admin/events is the editable source of truth. The confirmed overlay is
   * only the fallback for a programme not yet published (and for the
   * no-database preview). This is what makes the 31st Night Service — seeded
   * as a published record by migration 015 — changeable in the admin with no
   * code change: the overlay entry for the same slug/date+title is skipped.
   */
  for (const event of options.events ?? []) {
    const programme = programmeFromEvent(event);
    if (!programme) continue;
    if (programme.date < from) continue;
    if (seenSlugs.has(programme.slug)) continue;
    const key = `${programme.date}|${titleKey(programme.title)}`;
    if (seenDated.has(key)) continue;
    seenSlugs.add(programme.slug);
    seenDated.add(key);
    list.push(programme);
  }

  for (const entry of confirmed) {
    if (entry.date < from) continue;
    if (seenSlugs.has(entry.slug)) continue;
    const key = `${entry.date}|${titleKey(entry.title)}`;
    if (seenDated.has(key)) continue;
    seenSlugs.add(entry.slug);
    seenDated.add(key);
    list.push(programmeFromConfirmed(entry));
  }

  return list.sort(
    (a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title) || a.slug.localeCompare(b.slug),
  );
}

/**
 * Whether a programme's promotion window currently covers `now`.
 * No window means the administrator's featured flag alone decides.
 * Invalid window bounds are treated as "no bound" rather than hiding a
 * programme the church meant to feature — the bounds are validated on save.
 */
export function promotionActive(programme: Programme, now: Date = new Date()): boolean {
  const t = now.getTime();
  if (programme.promotionStartsAt) {
    const start = Date.parse(programme.promotionStartsAt);
    if (!Number.isNaN(start) && t < start) return false;
  }
  if (programme.promotionEndsAt) {
    const end = Date.parse(programme.promotionEndsAt);
    if (!Number.isNaN(end) && t >= end) return false;
  }
  return true;
}

/** Share only the approved programme's active promotion copy, on both surfaces. */
export function activePromotionHeadline(programme: Programme, now: Date): string | null {
  return programme.source === "published" && programme.isFeatured && promotionActive(programme, now)
    ? programme.promotionHeadline
    : null;
}

/**
 * The programme to lead the homepage promotion area with: the soonest
 * actively-featured programme, falling back to the next programme overall.
 */
export function featuredProgramme(
  list: readonly Programme[],
  now: Date = new Date(),
): Programme | null {
  const featured = list.filter((p) => p.isFeatured && promotionActive(p, now));
  return featured[0] ?? list[0] ?? null;
}

/** The next programme, or `null`. */
export function nextProgramme(list: readonly Programme[]): Programme | null {
  return list.length > 0 ? list[0] : null;
}

/**
 * Whole days from today (Ghana) to the programme. Zero means today. `null` when
 * the date is unparseable, so a countdown is never shown for a date we cannot read.
 */
export function daysUntil(programme: Programme, from = todayInChurchTime()): number | null {
  const start = Date.parse(`${from}T00:00:00Z`);
  const target = Date.parse(`${programme.date}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(target)) return null;
  return Math.round((target - start) / 86_400_000);
}

/**
 * The assistant's programme section.
 *
 * The AI reads exactly what the pages render, from the same merged list, so it
 * cannot describe a programme the church has unpublished, and it is told to
 * admit when there is nothing rather than fill the gap.
 */
export function assistantProgrammeLines(list: readonly Programme[]): string[] {
  if (list.length === 0) {
    return [
      "No programme dates are currently published or confirmed.",
      "Say that plainly, offer /events, and suggest contacting the church office. Do not invent a programme.",
    ];
  }

  const lines = list.map((programme) => {
    const venue = programme.venue ? ` Venue: ${programme.venue}.` : "";
    return `- ${programme.title} — ${programmeDateLong(programme.date)}. ${programme.note}${venue} ${programme.timeNote}`;
  });

  lines.push(
    "These are the only programme dates that are published or confirmed. Do not invent programmes, themes, speakers, ticket prices or times that are not written here.",
  );
  return lines;
}

/** The canonical lookup for a programme detail page. */
export function findProgramme(list: readonly Programme[], slug: string): Programme | null {
  return list.find((programme) => programme.slug === slug) ?? null;
}

/** Every programme on one civil date, in list order. */
export function programmesOnDate(list: readonly Programme[], date: string): Programme[] {
  return list.filter((programme) => programme.date === date);
}

/**
 * The `YYYY-MM` months that still hold a programme, in order, capped.
 * Shared by the calendar component and its tests so the grid and the
 * assertions cannot disagree about which months exist.
 */
export function monthsWithProgrammes(
  list: readonly Programme[],
  from: string,
  maxMonths = 3,
): string[] {
  return [...new Set(list.map((programme) => programme.date.slice(0, 7)))]
    .filter((month) => `${month}-31` >= from)
    .sort()
    .slice(0, maxMonths);
}

/** Sitemap paths for the programmes that are actually public. */
export function programmePaths(list: readonly Programme[]): string[] {
  return [...new Set(list.map((programme) => programme.href))].sort();
}
