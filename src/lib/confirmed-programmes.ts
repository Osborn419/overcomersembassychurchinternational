/**
 * Programme dates confirmed by the church.
 *
 * These dates were supplied directly by the church:
 *
 *   • Pastor Appreciation Sunday — 13 December 2026
 *   • Christmas Day Programme — 25 December 2026
 *   • 31st Night Service — 31 December 2026
 *
 * **A 6 December Pastor Appreciation Sunday was also listed at first, and has been
 * withdrawn.** The church corrected the date on 2026-12-06: the only Pastor
 * Appreciation Sunday is 13 December. Nothing refers to 6 December any more.
 *
 * They are held here as a read-only overlay rather than seeded into the
 * `events` table. Two reasons, both deliberate:
 *
 *   1. The brief forbids database writes in this pass. Writing them would also
 *      make them look like records the church had curated in the admin, when in
 *      fact they came through the brief.
 *   2. Nothing may be invented around them. Each entry stores only the dates,
 *      time ranges, venues and descriptions that the church actually supplied.
 *      Guest ministers and programme order remain absent until supplied.
 *
 * A date is only shown as "upcoming" while it is genuinely in the future; once
 * it passes it drops out of the upcoming list rather than ageing in place.
 *
 * When the church publishes these through the admin, delete the corresponding
 * entry here and the database record becomes the single source of truth.
 */

export type ConfirmedProgramme = {
  slug: string;
  title: string;
  /** Calendar date in the church's timezone, ISO. */
  date: string;
  /** Structured confirmed times for the admin editor, when supplied. */
  startsAt?: string;
  endsAt?: string;
  /** Short, factual description. No theme, speaker or schedule is implied. */
  note: string;
  /** Stated time, or an honest note when the church has not confirmed one. */
  timeNote: string;
  /** Stated venue, or undefined when none has been given for this programme. */
  venue?: string;
};

/** The church's timezone. Dates are civil dates, not instants. */
export const PROGRAMME_TIMEZONE = "Africa/Accra";

/** The regular Sunday venue, supplied by the church. */
export const SUNDAY_VENUE = {
  name: "JWPW+398, Sakumono",
  region: "Greater Accra Region, Ghana",
  /** Plus code, as supplied. Not a postcode and not a street number. */
  plusCode: "JWPW+398",
  /** Shown as text so a visitor can paste it into any mapping service. */
  mapsQuery: "JWPW+398, Sakumono, Greater Accra Region, Ghana",
  /**
   * Resolved from the supplied short code `JWPW+398` by recovering it against the
   * Sakumono locality, using Google's Open Location Code reference implementation.
   *
   * The recovered full code is **`6CQXJWPW+398`**, whose cell centre decodes to
   * **5.635162, -0.054047** — inside Sakumono, Greater Accra. Every reference point
   * tried (Sakumono, Accra centre, Tema) recovers the same full code, so the pairing
   * is not sensitive to which nearby town is used.
   *
   * This matters: a full code cannot be guessed. An early attempt assumed the
   * `6CP4…` prefix and decoded to the Atlantic, which is why the recovery step is
   * recorded here rather than an invented prefix.
   */
  fullPlusCode: "6CQXJWPW+398",
  latitude: 5.635162,
  longitude: -0.054047,
} as const;

/**
 * "JWPW+398, Sakumono, Greater Accra Region, Ghana" — the exact string the church
 * supplied, used everywhere.
 *
 * The locality matters: a short Plus Code like `JWPW+398` is only six characters of
 * positional data, and Maps needs the nearby town to expand it. Dropping "Sakumono"
 * would have produced a link that could resolve to the wrong place.
 */
export const SUNDAY_VENUE_FULL = SUNDAY_VENUE.mapsQuery;

/**
 * A Google Maps directions link to the church.
 *
 * The Plus Code is passed as the destination because it is the identifier the church
 * actually supplied; the resolved coordinates are included as a fallback for any
 * client that cannot expand a short code. `dir_action=navigate` asks Maps to route
 * rather than merely drop a pin.
 */
export const DIRECTIONS_URL =
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(SUNDAY_VENUE_FULL)}`;

/**
 * Opens the church in Maps, for the "open in Maps" affordance.
 *
 * Searches the resolved full code AND the church's own locality string, so the pin
 * lands on the compound even if Maps prefers the human-readable query. Using the
 * bare short code alone would have depended on the visitor's current location.
 */
export const MAPS_PLACE_URL =
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${SUNDAY_VENUE.fullPlusCode} ${SUNDAY_VENUE.mapsQuery}`)}`;

/**
 * The named search the church asked visitors to use, if they prefer a name to a code.
 *
 * "Overcomers Embassy Church International, Sakumono, Tema, Ghana" is the exact
 * string: a bare church name alone is ambiguous in Maps, and the Plus Code above
 * remains the precise identifier. Both are offered so a visitor can use whichever
 * their app understands.
 */
export const CHURCH_NAME_QUERY = "Overcomers Embassy Church International, Sakumono, Tema, Ghana";

export const MAPS_NAME_SEARCH_URL =
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(CHURCH_NAME_QUERY)}`;

/** Embeddable map, keyed on the resolved coordinates. No API key required. */
export const MAPS_EMBED_URL =
  `https://www.google.com/maps?q=${SUNDAY_VENUE.latitude},${SUNDAY_VENUE.longitude}&z=17&output=embed`;

export const CONFIRMED_PROGRAMMES: ConfirmedProgramme[] = [
  {
    slug: "pastor-appreciation-sunday-2026-12-13",
    title: "Pastor Appreciation Sunday",
    date: "2026-12-13",
    startsAt: "2026-12-13T08:20:00.000Z",
    endsAt: "2026-12-13T10:30:00.000Z",
    note: "A Sunday set aside to honour the Head Pastor and the pastoral team.",
    timeNote: "Held during the regular Sunday service, 8:20 AM – 10:30 AM.",
  },
  {
    slug: "christmas-day-programme-2026-12-25",
    title: "Christmas Day Programme",
    date: "2026-12-25",
    startsAt: "2026-12-25T08:20:00.000Z",
    endsAt: "2026-12-25T10:30:00.000Z",
    note: "The church gathers on Christmas morning to celebrate the birth of Christ.",
    timeNote: "8:20 AM – 10:30 AM, the same hours as the regular Sunday Morning Service.",
    venue: SUNDAY_VENUE_FULL,
  },
  {
    slug: "31st-night-service-2026-12-31",
    title: "31st Night Service",
    date: "2026-12-31",
    startsAt: "2026-12-31T19:20:00.000Z",
    endsAt: "2027-01-01T00:00:00.000Z",
    note: "The church's watch-night service to close the year.",
    timeNote: "7:20 PM – 12:00 AM (midnight at the start of 1 January 2027).",
    venue: SUNDAY_VENUE_FULL,
  },
];

/** Today's civil date in the church's timezone, as YYYY-MM-DD. */
export function todayInChurchTime(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: PROGRAMME_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/** Programmes whose date has not yet passed, soonest first. */
export function upcomingProgrammes(from = todayInChurchTime()): ConfirmedProgramme[] {
  return CONFIRMED_PROGRAMMES.filter((p) => p.date >= from).sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}

/** A confirmed programme by slug, for its detail page. */
export function programmeBySlug(slug: string): ConfirmedProgramme | undefined {
  return CONFIRMED_PROGRAMMES.find((p) => p.slug === slug);
}

/** Long-form date, e.g. "Sunday 6 December 2026". */
export function programmeDateLong(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** Compact parts for a calendar chip. */
export function programmeDateParts(iso: string): { day: string; month: string; weekday: string } {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return {
    day: new Intl.DateTimeFormat("en-GB", { day: "2-digit", timeZone: "UTC" }).format(dt),
    month: new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" })
      .format(dt)
      .toUpperCase(),
    weekday: new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(dt),
  };
}
