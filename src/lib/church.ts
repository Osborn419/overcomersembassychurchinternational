/**
 * Single source of truth for Overcomers Embassy Church International identity.
 *
 * IMPORTANT (content integrity):
 * Anything marked `PLACEHOLDER` has NOT been verified by the church. It must be
 * replaced with church-approved information before public launch. Never invent
 * addresses, GPS coordinates, service times, biographies, doctrines, ministries,
 * social links, official media or payment details.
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
    /** PLACEHOLDER — verified biography pending church approval. */
    biographyStatus: "pending_verification" as const,
  },
  /** PLACEHOLDER — verified domain pending church confirmation. */
  website: "https://overcomersembassy.org",
  /** PLACEHOLDER — verified contact details pending church approval. */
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
 * Everything the platform is deliberately *not* claiming yet.
 * The public site surfaces this in an honest "Awaiting confirmation" state
 * instead of showing invented data.
 */
export const PENDING_VERIFICATION: Record<string, PlaceholderNotice> = {
  logo: {
    subject: "High-resolution logo",
    needs:
      "The official white abstract symbol as a high-resolution SVG or PNG (the supplied image is a cropped reference).",
  },
  pastorProfile: {
    subject: "Head Pastor's profile",
    needs:
      "Approved biography, calling, ministry history, photographs and any official quotes.",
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
  /** Brand colours approved for the design direction (subject to church approval). */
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
        { href: "/about#pastor", label: "Head Pastor" },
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
