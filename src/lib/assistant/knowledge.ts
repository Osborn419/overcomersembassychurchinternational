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
import { CHURCH, dayName, GIVING_ACCOUNTS, GIVING_SAFETY, WEEKLY_SERVICES } from "@/lib/church";
import { SUNDAY_VENUE } from "@/lib/confirmed-programmes";
import { assistantProgrammeLines, mergeProgrammes, type Programme } from "@/lib/programmes";
import { SITE_TOUR_VIDEO } from "@/lib/help";
import { MINISTRY_MEDIUM, VISION_AIMS, visionPublicWording } from "@/lib/vision";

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
  branches: { label: "Our Location", href: "/branches", note: "The church's current location in Sakumono and its global vision." },
  ministries: { label: "Ministries", href: "/ministries", note: "Departments and ministries, as supplied." },
  live: { label: "Live & recordings", href: "/live", note: "Scheduled livestreams and published recordings." },
  faq: { label: "FAQ", href: "/faq", note: "Frequently asked questions published by the church." },
  testimonies: { label: "Testimonies", href: "/testimonies", note: "Approved testimonies shared with consent." },
  pastor: { label: "Head Pastor", href: "/about/pastor", note: "Published biography sections approved by the Head Pastor." },
  privacy: { label: "Privacy", href: "/legal/privacy", note: "What the site does with your information." },
} as const satisfies Record<string, AssistantLink>;

export type AssistantLinkKey = keyof typeof ASSISTANT_LINKS;

/**
 * Optional dynamic published public records loaded on the server.
 * Only approved/published public records belong here — NEVER member, visitor,
 * prayer, contact, finance, draft, or quiz answer data.
 */
export interface PublishedKnowledge {
  faqs?: readonly { question: string; answer: string }[];
  ministries?: readonly { name: string; summary: string | null }[];
  branches?: readonly { name: string; city: string | null; region: string | null; notes: string | null }[];
  teachings?: readonly { title: string; slug: string; summary: string | null; series: string | null; level: string }[];
  sermons?: readonly { title: string; slug: string; preacher: string | null; preachedOn: string | null; summary: string | null }[];
  liveSummary?: string | null;
  pastorBiography?: readonly { heading: string; body: string }[];
}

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
  const day = dayName(service.dayOfWeek);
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
export function buildKnowledgeBase(
  programmes?: readonly Programme[],
  published: PublishedKnowledge = {},
): string {
  const accounts = GIVING_ACCOUNTS.map(
    (account) => `- ${account.network}: ${account.number} — registered name ${account.registeredName} (${account.heldBy})`,
  ).join("\n");

  const pastorBioLines =
    published.pastorBiography && published.pastorBiography.length > 0
      ? published.pastorBiography.map((section) => `- ${section.heading}: ${section.body.slice(0, 500)}`).join("\n")
      : "The Head Pastor's written biography, calling, ministry history and personal quotes HAVE NOT BEEN SUPPLIED. Say that plainly if asked; never write one.";

  const sermonLines =
    published.sermons && published.sermons.length > 0
      ? published.sermons
          .slice(0, 8)
          .map((sermon) => {
            const parts = [sermon.title];
            if (sermon.preacher) parts.push(`by ${sermon.preacher}`);
            if (sermon.preachedOn) parts.push(`(${sermon.preachedOn})`);
            if (sermon.summary) parts.push(`— ${sermon.summary.slice(0, 240)}`);
            return `- ${parts.join(" ")} (/sermons)`;
          })
          .join("\n")
      : "No sermon recordings or written summaries are currently published. Do not describe a specific sermon, preacher or series.";

  const teachingLines =
    published.teachings && published.teachings.length > 0
      ? published.teachings
          .slice(0, 8)
          .map((teaching) => `- ${teaching.title} (${teaching.level}${teaching.series ? `, ${teaching.series}` : ""}) — /academy`)
          .join("\n")
      : "Published teachings appear on /academy as the church releases them.";

  const ministryLines =
    published.ministries && published.ministries.length > 0
      ? published.ministries
          .slice(0, 12)
          .map((ministry) => `- ${ministry.name}${ministry.summary ? `: ${ministry.summary.slice(0, 200)}` : ""}`)
          .join("\n")
      : "A full list of ministries has not been published yet. Point visitors to /ministries or the church office.";

  /**
   * The church currently operates ONE location, in Sakumono. Additional branches
   * are described only once the church has officially established and published
   * them, so this list stays empty until then.
   */
  const otherBranches = (published.branches ?? []).filter(
    (branch) => !branch.name.toLowerCase().includes("headquarters"),
  );
  const branchLines =
    otherBranches.length > 0
      ? otherBranches
          .slice(0, 10)
          .map((branch) => {
            const where = [branch.city, branch.region].filter(Boolean).join(", ");
            return `- ${branch.name}${where ? ` (${where})` : ""}${branch.notes ? ` — ${branch.notes.slice(0, 180)}` : ""}`;
          })
          .join("\n")
      : "No additional branch has been established yet. The church operates from its single current location in Sakumono; do not describe branches across the world as already existing.";

  const faqLines =
    published.faqs && published.faqs.length > 0
      ? published.faqs
          .slice(0, 15)
          .map((faq) => `- Q: ${faq.question}\n  A: ${faq.answer.slice(0, 400)}`)
          .join("\n")
      : "No published FAQ items are currently loaded. Point visitors to /faq or /help.";

  const liveLine = published.liveSummary?.trim()
    ? published.liveSummary.trim()
    : "No livestream is currently confirmed as live. Visitors can check /live for scheduled streams and recordings.";

  return [
    "=== WHO THE CHURCH IS ===",
    `${CHURCH.name} (${CHURCH.acronym}), also called ${CHURCH.shortName}.`,
    `Motto: ${CHURCH.motto}.`,
    "Positioning, as published: a family of overcomers, reaching the nations.",
    `Head Pastor: ${CHURCH.headPastor.name}, ${CHURCH.headPastor.title}.`,
    "The Head Pastor's office carries final responsibility for doctrine, discipline and the recognition of members.",
    pastorBioLines,
    "Published biography page: /about/pastor.",
    "",
    "=== WHERE THE CHURCH MEETS ===",
    `The church currently operates from ONE location: Sakumono, in the Tema Metropolitan Assembly area of the ${SUNDAY_VENUE.region}, Ghana.`,
    `Plus Code ${SUNDAY_VENUE.plusCode}. Full Plus Code: 6CQXJWPW+398.`,
    "The Plus Code is the precise locator the church supplied. No street or postal address has been supplied; do not invent one.",
    "Directions page: /visit. It offers a Get directions link that opens Google Maps with the Plus Code.",
    "",
    "=== CURRENT LOCATION AND GLOBAL VISION ===",
    "The church is currently established in Ghana, with a vision to establish branches across Ghana and around the world in the future. As the church grows, new locations will be announced when they are officially established.",
    "Do not describe branches across the world as already existing. Published additional locations, if any:",
    branchLines,
    "",
    "=== MINISTRIES (published only) ===",
    ministryLines,
    "",
    "=== WEEKLY SERVICES (published times) ===",
    serviceLine("sunday-morning"),
    serviceLine("wednesday-midweek"),
    "All times are Ghana time (Africa/Accra). They do not shift for the visitor's timezone.",
    "Service times for any future branch have not been supplied. Do not state times for branches.",
    "",
    "=== PROGRAMMES (published in the church calendar, or confirmed directly) ===",
    programmeSection(programmes),
    "",
    "=== LIVE & RECORDINGS (/live) ===",
    liveLine,
    "",
    "=== VISION AND MISSION ===",
    "The vision, as the church publishes it (recorded for the church, approx. 0:00-0:51):",
    ...VISION_AIMS.map((aim, index) =>
      `${index + 1}. "${visionPublicWording(aim)}"${aim.awaitingConfirmation ? " — kept exactly as spoken; the intended sense is not settled and he has not confirmed it. If a visitor asks what it means, say it is being confirmed rather than rephrasing it as settled wording." : ""}`,
    ),
    `His recording names the ministry medium as "${MINISTRY_MEDIUM.name}" (approx. 0:51-1:40). His repeated expression is "${MINISTRY_MEDIUM.repeatedExpression}", kept as spoken and awaiting confirmation of its exact wording. "The Word of Faith" is not a published statement of faith; never present it as doctrine.`,
    "No separate mission statement has been given. Say that plainly; do not compose one, and do not describe the vision aims as the mission.",
    "",
    "=== SERMONS (/sermons) ===",
    sermonLines,
    "",
    "=== TEACHING ACADEMY (/academy) ===",
    "The Academy is at /academy: read a teaching, take a marked assessment, and track your best score per assessment.",
    "Scores are calculated on the server, never in the browser. Only a participant's highest score per quiz counts as their official recorded score. Never reveal quiz answer keys.",
    "There is a monthly recognition page at /leaderboard; rankings reflect learning participation, never spiritual worth.",
    teachingLines,
    "",
    "=== PUBLISHED FAQ (/faq) ===",
    faqLines,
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
    "Menu: Home, About, Services, Sermons, Events, Academy, Our Location, New Here, Contact, then Sign in / Join.",
    "The Help and Tutorial Centre at /help has written guides for visitors, members and administrators, plus a written guide to this assistant.",
    `The official website video tutorial runs ${Math.round(SITE_TOUR_VIDEO.durationSeconds / 60)} minutes and is published on the Help page and in the footer.`,
    "The administrator area is reachable at /admin but is sign-in only. Never describe credentials, recovery codes, security settings or how to get around a sign-in.",
    "",
    "=== NOT SUPPLIED (say this rather than inventing) ===",
    "Unpublished details of the Head Pastor's biography; a street or postal address; service times for any future branch; a separate mission statement; the statement of faith; unconfirmed ministries; social media accounts; bank or card giving details; office hours; unpublished sermon recordings.",
    "",
    "=== IF YOU CANNOT HELP ===",
    `Point the visitor to the church office on ${CHURCH.contact.phone} (WhatsApp ${CHURCH.contact.whatsappUrl}) or ${CHURCH.contact.email}, and to the Help Centre at /help.`,
  ].join("\n");
}

export const KNOWLEDGE_BASE = buildKnowledgeBase();
