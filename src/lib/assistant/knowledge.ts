/**
 * The OECI AI Church Assistant's knowledge base.
 *
 * Everything the assistant is allowed to know is assembled here, from the same
 * modules the public pages render from. That is the point: if the church changes
 * a service time in `church.ts`, the assistant's briefing changes with it, and it
 * can never quietly drift into "answering from memory".
 *
 * Three rules:
 *   1. Only published facts. Anything the church has not supplied is listed as
 *      NOT SUPPLIED so the assistant can say so instead of guessing.
 *   2. Contact details come from `CHURCH.contact`, so the WhatsApp number has one
 *      representation on the whole platform.
 *   3. Links are an allow-list. The assistant may only send a visitor to a page
 *      that exists, which is also what keeps a model from inventing a URL.
 */
import { CHURCH, GIVING_ACCOUNTS, GIVING_SAFETY, WEEKLY_SERVICES, DAY_NAMES } from "@/lib/church";
import { SUNDAY_VENUE } from "@/lib/confirmed-programmes";
import { assistantProgrammeLines, mergeProgrammes, type Programme } from "@/lib/programmes";
import { SITE_TOUR_VIDEO } from "@/lib/help";
import { MINISTRY_MEDIUM, VISION_AIMS } from "@/lib/vision";

export type AssistantLink = {
  /** Short label a visitor can tap. */
  label: string;
  /** Site-relative path that must exist. */
  href: string;
  /** What the visitor will find there. */
  note: string;
};

/**
 * The only pages the assistant may link to.
 *
 * `tests` check every href against the routes in `src/app/(site)`, so a rename
 * fails the build rather than the visitor's trust.
 */
export const ASSISTANT_LINKS = {
  home: { label: "Home page", href: "/", note: "The address, motto and the Head Pastor's portrait." },
  about: { label: "About the church", href: "/about", note: "Who the church is, its vision and the Head Pastor's office." },
  services: { label: "Services", href: "/services", note: "The weekly gatherings and their exact times." },
  visit: { label: "Plan a visit", href: "/visit", note: "Directions, Plus Code and what to expect on a Sunday." },
  events: { label: "Events", href: "/events", note: "Programmes with dates the church has confirmed." },
  sermons: { label: "Sermons", href: "/sermons", note: "The media library; recordings appear when supplied." },
  academy: { label: "Teaching Academy", href: "/academy", note: "Teachings and marked assessments." },
  leaderboard: { label: "Monthly recognition", href: "/leaderboard", note: "The current month's learning participation." },
  giving: { label: "Giving", href: "/giving", note: "Both approved MTN Mobile Money accounts and the safety checklist." },
  contact: { label: "Contact", href: "/contact", note: "Phone, WhatsApp, email and the contact form." },
  prayer: { label: "Prayer request", href: "/prayer", note: "A private request to the pastoral team." },
  help: { label: "Help and Tutorial Centre", href: "/help", note: `Written guides and the ${SITE_TOUR_VIDEO.title}.` },
  assistantGuide: { label: "How to use the assistant", href: "/help#assistant", note: "The written guide to this assistant." },
  register: { label: "Create an account", href: "/register", note: "Join the members' platform." },
  login: { label: "Sign in", href: "/login", note: "Return to your portal." },
  branches: { label: "Branches", href: "/branches", note: "Branch information; only what the church has confirmed." },
  ministries: { label: "Ministries", href: "/ministries", note: "Departments and ministries, as supplied." },
  privacy: { label: "Privacy", href: "/legal/privacy", note: "What the site does with your information." },
} as const satisfies Record<string, AssistantLink>;

export type AssistantLinkKey = keyof typeof ASSISTANT_LINKS;

/** Suggested questions shown when the conversation is empty. */
export const STARTER_QUESTIONS: readonly string[] = [
  "What time is Sunday service?",
  "Where is the church located?",
  "How do I give with MTN Mobile Money?",
  "How do I register as a member?",
  "What is the church's vision?",
];

function serviceLine(key: string): string {
  const service = WEEKLY_SERVICES.find((entry) => entry.key === key);
  if (!service) return "";
  const day = DAY_NAMES[service.dayOfWeek - 1];
  return `${service.name}: ${day}, ${service.start}–${service.end} (${service.timezone})`;
}

/**
 * The programme section of the briefing.
 *
 * It is the same merged list the homepage and /events render, so the assistant
 * can describe a programme the church published in the admin — and cannot
 * describe one the church has unpublished — without a second copy of the data.
 * When no list is supplied (a unit test, a preview with no database) the merged
 * list still falls back to the church's confirmed overlay.
 */
function programmeSection(programmes?: readonly Programme[]): string {
  const list = programmes ?? mergeProgrammes({});
  return assistantProgrammeLines(list).join("\n");
}

/**
 * The briefing handed to the model, in plain text.
 *
 * It is written as a factual record rather than as prose, because the model is
 * told to answer only from it and to quote times, numbers and names exactly.
 */
export function buildKnowledgeBase(programmes?: readonly Programme[]): string {
  const accounts = GIVING_ACCOUNTS.map(
    (account) => `- ${account.network}: ${account.number} — registered name ${account.registeredName} (${account.heldBy})`,
  ).join("\n");

  return [
    "=== WHO THE CHURCH IS ===",
    `${CHURCH.name} (${CHURCH.acronym}), also called ${CHURCH.shortName}.`,
    `Motto: ${CHURCH.motto}.`,
    "Positioning, as published: a family of overcomers, reaching the nations.",
    `Head Pastor: ${CHURCH.headPastor.name}, ${CHURCH.headPastor.title}.`,
    "The Head Pastor's office carries final responsibility for doctrine, discipline and the recognition of members.",
    "The Head Pastor's written biography, calling, ministry history and personal quotes HAVE NOT BEEN SUPPLIED. Say that plainly if asked; never write one.",
    "",
    "=== WHERE THE CHURCH MEETS ===",
    `Plus Code ${SUNDAY_VENUE.plusCode}, ${SUNDAY_VENUE.region}.`,
    `Full Plus Code: 6CQXJWPW+398.`,
    "No street address, postal address or GPS coordinates have been supplied beyond the Plus Code. Do not invent one.",
    "Directions page: /visit. It offers a Get directions link that opens Google Maps with the Plus Code.",
    "",
    "=== WEEKLY SERVICES (published times) ===",
    serviceLine("sunday-morning"),
    serviceLine("wednesday-midweek"),
    "All times are Ghana time (Africa/Accra). They do not shift for the visitor's timezone.",
    "Branch-level service times have not been supplied. Do not state times for branches.",
    "",
    "=== PROGRAMMES (published in the church calendar, or confirmed directly) ===",
    programmeSection(programmes),
    "",
    "=== VISION AND MISSION ===",
    "The vision, in the Head Pastor's own words (recorded for the church, approx. 0:00-0:51):",
    ...VISION_AIMS.map((aim, index) =>
      `${index + 1}. "${aim.spoken}"${aim.awaitingConfirmation ? " — kept exactly as spoken; the intended sense is not settled and he has not confirmed it. If a visitor asks what it means, say it is being confirmed rather than rephrasing it as settled wording." : ""}`,
    ),
    `His recording names the ministry medium as "${MINISTRY_MEDIUM.name}" (approx. 0:51-1:40). His repeated expression is "${MINISTRY_MEDIUM.repeatedExpression}", kept as spoken and awaiting confirmation of its exact wording. "The Word of Faith" is not a published statement of faith; never present it as doctrine.`,
    "No separate mission statement has been given. Say that plainly; do not compose one, and do not describe the vision aims as the mission.",
    "",
    "=== SERMONS ===",
    "The sermon library is at /sermons. No recording has been uploaded and no live stream is running; the page says so instead of showing an empty player.",
    "Where the church supplies a recording or written notes, they appear on the sermon page. Do not describe a specific sermon, preacher or series, because none has been published.",
    "",
    "=== TEACHING ACADEMY ===",
    "The Academy is at /academy: read a teaching, take a marked assessment, and progress accumulates across the month.",
    "Scores are calculated on the server, never in the browser. There is a monthly recognition page at /leaderboard; rankings reflect learning participation, never spiritual worth.",
    "",
    "=== MEMBERS ===",
    "Register at /register with a name, an email address and a password. Sign in at /login.",
    "The portal shows teachings, assessments, results, announcements, event registration and the member's own details.",
    "Members' records are private. Never reveal, list or hint at another person's data, and never ask for a password.",
    "Password resets are handled by the church office while email delivery is being configured.",
    "",
    "=== GIVING ===",
    "Two approved accounts, both MTN Mobile Money:",
    accounts,
    `${GIVING_SAFETY.headline}: ${GIVING_SAFETY.body}`,
    GIVING_SAFETY.neverAsk,
    GIVING_SAFETY.reference,
    "No bank account, card, PayPal, international transfer route or other method has been supplied. Say so rather than suggesting one.",
    "The assistant can never take a payment or confirm that a transfer arrived.",
    "",
    "=== CONTACT ===",
    `Telephone and WhatsApp: ${CHURCH.contact.phone} (WhatsApp link ${CHURCH.contact.whatsappUrl}).`,
    `Email: ${CHURCH.contact.email}.`,
    "The same number answers WhatsApp and ordinary calls. No second number is used by the church.",
    "Office opening hours have not been supplied. Do not state them.",
    "Private prayer requests go through /prayer and are never shown publicly.",
    "",
    "=== USING THE WEBSITE ===",
    "Menu: Home, About, Services, Sermons, Events, Academy, Branches, New Here, Contact, then Sign in / Join.",
    "The Help and Tutorial Centre at /help has written guides for visitors, members and administrators, plus a written guide to this assistant.",
    `The official website video tutorial runs ${Math.round(SITE_TOUR_VIDEO.durationSeconds / 60)} minutes and is published on the Help page and in the footer.`,
    "The administrator area is reachable at /admin but is sign-in only. Never describe credentials, recovery codes, security settings or how to get around a sign-in.",
    "",
    "=== NOT SUPPLIED (say this rather than inventing) ===",
    "The Head Pastor's biography; a street address; branch addresses and branch service times; a separate mission statement and the final approved wording of the vision; the statement of faith; a full list of ministries; social media accounts; bank or card giving details; office hours; sermon recordings.",
    "",
    "=== IF YOU CANNOT HELP ===",
    `Point the visitor to the church office on ${CHURCH.contact.phone} (WhatsApp ${CHURCH.contact.whatsappUrl}) or ${CHURCH.contact.email}, and to the Help Centre at /help.`,
  ].join("\n");
}

export const KNOWLEDGE_BASE = buildKnowledgeBase();
