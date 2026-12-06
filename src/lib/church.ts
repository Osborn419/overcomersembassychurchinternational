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
  /** PLACEHOLDER — the official domain has not been supplied. */
  website: "https://overcomersembassy.org",
  /** PLACEHOLDER — no contact details have been supplied. */
  contact: {
    email: "",
    phone: "",
    whatsapp: "",
    postalAddress: "",
  },
  /** Africa/Accra is the initial reporting timezone (configurable in Settings). */
  defaultTimezone: "Africa/Accra",
  defaultLocale: "en-GH",
  defaultCurrency: "GHS",
  country: "Ghana",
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
    subject: "Branch locations & GPS",
    needs:
      "Verified street addresses and GPS coordinates for the headquarters and every branch.",
  },
  serviceTimes: {
    subject: "Service schedules",
    needs: "Confirmed service days, times and timezone for each branch.",
  },
  beliefs: {
    subject: "Vision, mission & beliefs",
    needs: "Official wording of the vision, mission, core values and statement of faith.",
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
    subject: "Giving channels",
    needs:
      "Church-approved giving methods. No payment details are published until approval is recorded.",
  },
  contact: {
    subject: "Contact details",
    needs: "Official telephone, email, WhatsApp and postal address.",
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
    { href: "/branches", label: "Branches" },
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
        { href: "/academy", label: "Teaching Academy" },
        { href: "/leaderboard", label: "Monthly Recognition" },
        { href: "/events", label: "Events" },
      ],
    },
    {
      heading: "Connect",
      links: [
        { href: "/visit", label: "Plan a Visit" },
        { href: "/branches", label: "Branches" },
        { href: "/contact", label: "Contact" },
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
