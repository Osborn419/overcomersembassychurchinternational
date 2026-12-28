/**
 * Single source of truth for Overcomers Embassy Church International identity.
 *
 * IMPORTANT (content integrity):
 * Publication is authorised for everything the church has supplied. What this file
 * guards is different: never *invent* a value the church has not supplied. A field
 * left empty or marked `PLACEHOLDER` means "not supplied yet", not "awaiting
 * approval". Never invent addresses, GPS coordinates, service times, biographies,
 * doctrines, ministries, social links, official media or payment details.
 */

export const CHURCH = {
  name: "Overcomers Embassy Church International",
  shortName: "Overcomers Embassy",
  acronym: "OECI",
  motto: "WE ARE ON TOP",
  mottoLong:
    "Overcomers Embassy Church International — a family of overcomers, reaching the nations with the love of Christ.",
  headPastor: {
    name: "Prophet Robert Darko Frimpong",
    title: "Head Pastor",
    /** PLACEHOLDER — no biography has been supplied. Nothing is invented in its place. */
    biographyStatus: "pending_verification" as const,
  },
  /**
   * The public site is deployed on Vercel and has no custom domain yet. Nothing
   * here hard-codes it: pages resolve their own origin with `siteUrl()` so a
   * future domain change needs no edit.
   */
  websiteStatus: "deployment_url_only" as const,
  /**
   * Supplied by the church. The telephone line and the WhatsApp line are the same
   * number; `postalAddress` is still outstanding.
   */
  contact: {
    email: "overcomersembassychurch@gmail.com",
    phone: "+233 53 415 5343",
    /** Dialable form: no spaces, so `tel:` works on every handset. */
    phoneDial: "+233534155343",
    /** The church's WhatsApp line, shown exactly as supplied. */
    whatsapp: "+233 53 415 5343",
    /** WhatsApp's click-to-chat format: international, no "+" and no spaces. */
    whatsappDial: "233534155343",
    /**
     * Click-to-chat endpoint. Built here rather than typed into pages so the
     * number has one representation, and so a page can never drift from it.
     */
    whatsappUrl: "https://wa.me/233534155343",
    postalAddress: "",
  },
  /** Africa/Accra is the church's timezone; all times below are local to it. */
  defaultTimezone: "Africa/Accra",
  defaultLocale: "en-GH",
  defaultCurrency: "GHS",
  country: "Ghana",
} as const;

/** Sunday-first day names, indexed to match `WeeklyService.dayOfWeek`. */
export const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

/**
 * Day of week is stored **1-based everywhere** — `1` is Sunday, `7` is Saturday —
 * matching `WeeklyService.dayOfWeek` and the `service_patterns.day_of_week` column.
 *
 * `DAY_NAMES` is zero-based, so indexing it directly with a stored value is how
 * the Sunday service once rendered as "Monday". Use this helper instead of doing
 * the arithmetic at the call site.
 */
export function dayName(dayOfWeek: number | null | undefined): string {
  if (dayOfWeek == null || !Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7) return "";
  return DAY_NAMES[dayOfWeek - 1];
}

export type WeeklyService = {
  /** Stable key, used for anchors and tests. */
  key: string;
  name: string;
  /** 1 = Sunday ... 7 = Saturday. */
  dayOfWeek: number;
  /** Postgres-style `HH:MM` in the church's own timezone. */
  start: string;
  end: string;
  timezone: string;
  note: string;
};

/**
 * The church's confirmed weekly gatherings.
 *
 * Supplied in full (days, start and end times, timezone), so these are published
 * as fact rather than as an empty state. Times are strings on purpose: parsing
 * them into `Date` objects would let a server timezone shift a confirmed hour.
 */
export const WEEKLY_SERVICES: readonly WeeklyService[] = [
  {
    key: "sunday-morning",
    name: "Sunday Morning Service",
    dayOfWeek: 1,
    start: "08:20",
    end: "10:30",
    timezone: "Africa/Accra",
    note: "Our main weekly gathering: worship, the Word and prayer.",
  },
  {
    key: "wednesday-midweek",
    name: "Wednesday Midweek Service",
    dayOfWeek: 4,
    start: "19:20",
    end: "21:00",
    timezone: "Africa/Accra",
    note: "Midweek teaching and prayer in the middle of the working week.",
  },
] as const;

export type GivingAccount = {
  /** Mobile-money network, as the church named it. */
  network: string;
  /** Account number exactly as supplied. */
  number: string;
  /** Registered recipient name exactly as supplied — this is what donors verify. */
  registeredName: string;
  /** What the account belongs to, so the difference between the two is obvious. */
  heldBy: string;
};

/**
 * The church's two approved mobile-money accounts.
 *
 * Both are published together and in full. `registeredName` is not decoration:
 * the page tells donors to check that name in their own wallet before confirming
 * a transfer, because a wrong number with a matching name is the only mistake
 * that cannot be undone.
 */
export const GIVING_ACCOUNTS: readonly GivingAccount[] = [
  {
    network: "MTN Mobile Money",
    number: "0244882105",
    registeredName: "ROBERT DARKO FRIMPONG",
    heldBy: "Head Pastor",
  },
  {
    network: "MTN Mobile Money",
    number: "0241062862",
    registeredName: "OVERCOMERS EMBASSY CHURCH INTERNATIONAL",
    heldBy: "Church account",
  },
] as const;

/** The warning shown wherever the accounts are published. */
export const GIVING_SAFETY = {
  headline: "Check the name before you send",
  body:
    "Both numbers above are MTN Mobile Money. Before approving a transfer, confirm the " +
    "recipient name your wallet displays matches the name beside the number — " +
    "ROBERT DARKO FRIMPONG or OVERCOMERS EMBASSY CHURCH INTERNATIONAL. If the name does not " +
    "match, stop and call the church office on +233 53 415 5343.",
  neverAsk:
    "The church will never ask for your mobile-money PIN, an OTP, a card number or a " +
    "screenshot of your wallet. Anyone who does is not acting for the church.",
  reference:
    "Add a reference such as your name, or the purpose (Tithe, Offering, Building, Missions), " +
    "so the finance team can receipt it correctly.",
} as const;

export type PlaceholderNotice = {
  /** Short label of what is missing. */
  subject: string;
  /** What the church needs to supply. */
  needs: string;
};

/**
 * Information the church has not supplied yet.
 *
 * This is an inventory of gaps, not a queue of approvals: the site shows an empty
 * state for each rather than inventing a value. Nothing here is waiting on the
 * church to approve something it already sent.
 */
export const PENDING_VERIFICATION: Record<string, PlaceholderNotice> = {
  logo: {
    subject: "High-resolution logo",
    needs:
      "The official mark is in use. A vector (SVG) or 1200px+ version is still needed for PWA icons, social previews and large display use.",
  },
  pastorProfile: {
    subject: "Head Pastor's biography",
    needs:
      "Approved biography, calling, ministry history and any official quotes. Photography is supplied; the written biography is not.",
  },
  branches: {
    subject: "Location details",
    needs:
      "The church's single current location is published with its verified Plus Code and map. A street or postal address has not been supplied, and no additional branch has been established yet.",
  },
  serviceTimes: {
    subject: "Service times for future branches",
    needs:
      "The current location's weekly schedule on this site is confirmed. Times for any future branch will be published once that branch is established.",
  },
  beliefs: {
    subject: "Approved vision, mission & beliefs statement",
    needs:
      "The three vision aims are quoted on this page exactly as the Head Pastor spoke them. " +
      "A formal written statement of the vision and mission, the core values, and the church's " +
      "own statement of faith have not been supplied, so none is published.",
  },
  ministries: {
    subject: "Ministries & departments",
    needs: "The official list of ministries, their leaders and contact persons.",
  },
  media: {
    subject: "Official media & social accounts",
    needs: "Verified YouTube, Facebook, Instagram, TikTok, X and podcast links.",
  },
  giving: {
    subject: "Other giving methods",
    needs:
      "The two approved MTN Mobile Money accounts are published. Bank transfer, card and " +
      "international giving methods have not been supplied.",
  },
  contact: {
    subject: "Postal address",
    needs:
      "The official email, telephone and WhatsApp number are published. A postal " +
      "address has not been supplied.",
  },
  events: {
    subject: "Events & programmes",
    needs: "Confirmed programme calendar, venues and registration requirements.",
  },
};

/** The official white abstract symbol, reconstructed faithfully in SVG. */
export const LOGO = {
  /** Aspect ratio of the supplied reference mark (width / height). */
  aspectRatio: 0.77,
  /** Brand colours of the design direction. */
  colors: {
    ink: "#070B16",
    navy: "#0B1428",
    navySoft: "#132039",
    gold: "#C8A45C",
    goldSoft: "#E4CE9B",
    white: "#FFFFFF",
  },
} as const;

export const NAVIGATION = {
  primary: [
    { href: "/", label: "Home" },
    { href: "/about", label: "About" },
    { href: "/services", label: "Services" },
    { href: "/sermons", label: "Sermons" },
    { href: "/events", label: "Events" },
    { href: "/academy", label: "Academy" },
    { href: "/branches", label: "Our Location" },
    { href: "/visit", label: "New Here" },
    { href: "/contact", label: "Contact" },
  ],
  footer: [
    {
      heading: "Church",
      links: [
        { href: "/about", label: "About Us" },
        { href: "/about#vision", label: "Vision & Mission" },
        { href: "/about#beliefs", label: "What We Believe" },
        { href: "/about#head-pastor", label: "Head Pastor" },
        { href: "/ministries", label: "Ministries" },
      ],
    },
    {
      heading: "Grow",
      links: [
        { href: "/sermons", label: "Sermons" },
        { href: "/audio", label: "Audio Library" },
        { href: "/academy", label: "Teaching Academy" },
        { href: "/leaderboard", label: "Monthly Recognition" },
        { href: "/events", label: "Events" },
      ],
    },
    {
      heading: "Connect",
      links: [
        { href: "/visit", label: "Plan a Visit" },
        { href: "/branches", label: "Our Location" },
        { href: "/contact", label: "Contact" },
        { href: "/help", label: "Help & Tutorials" },
        { href: "/help#video-tutorial", label: "Website Video Guide" },
        { href: "/giving", label: "Giving" },
        { href: "/prayer", label: "Prayer Request" },
      ],
    },
    {
      heading: "Members",
      links: [
        { href: "/register", label: "Create Account" },
        { href: "/login", label: "Member Login" },
        { href: "/portal", label: "Member Portal" },
        { href: "/help#administrators", label: "Administrator Guide" },
        { href: "/admin", label: "Administration" },
        { href: "/legal/privacy", label: "Privacy & Consent" },
      ],
    },
  ],
} as const;

/**
 * Format a Postgres `time` value ("08:20:00") as a readable clock time
 * ("8:20 AM"). Pure string handling: no Date object, so no timezone can shift
 * a confirmed church time.
 */
export function formatServiceTime(value: string | null): string | null {
  if (!value) return null;
  const [hRaw, mRaw] = value.split(":");
  const hours = Number(hRaw);
  const minutes = Number(mRaw ?? 0);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  const suffix = hours >= 12 ? "PM" : "AM";
  const display = hours % 12 === 0 ? 12 : hours % 12;
  return `${display}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

/** "8:20 AM – 10:30 AM", or a single time when no end is recorded. */
export function formatServiceRange(start: string | null, end: string | null): string | null {
  const from = formatServiceTime(start);
  const to = formatServiceTime(end);
  if (from && to) return `${from} – ${to}`;
  return from ?? null;
}
