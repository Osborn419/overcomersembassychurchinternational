/**
 * What the assistant may say, and what it must refuse.
 *
 * Two layers, deliberately:
 *   • A deterministic guard that runs before any model call. Credential,
 *     privacy and "act on my behalf" requests are answered here, so the refusal
 *     does not depend on a model behaving well, on a network call, or on the
 *     provider being configured at all.
 *   • A post-filter that runs on the model's text before it reaches the visitor:
 *     unknown links are dropped and a phone number or mobile-money account that
 *     the church has not published is treated as a fabrication and replaced with
 *     an honest fallback.
 *
 * The brief for this assistant is accuracy over fluency. A short, true answer and
 * an offer to connect a person beats a confident invention every time.
 */
import { CHURCH, GIVING_ACCOUNTS } from "@/lib/church";
import { ASSISTANT_LINKS, buildKnowledgeBase, type AssistantLink, type PublishedKnowledge } from "./knowledge";
import type { Programme } from "@/lib/programmes";

/** Human support, assembled once so every refusal points at the same place. */
export const HUMAN_SUPPORT = {
  phone: CHURCH.contact.phone,
  whatsappUrl: CHURCH.contact.whatsappUrl,
  email: CHURCH.contact.email,
  helpHref: ASSISTANT_LINKS.help.href,
} as const;

/**
 * The system prompt. Built per request when the route has a programme list, so
 * the assistant reads the published church calendar, not a stale copy of it.
 */
export function buildSystemPrompt(
  programmes?: readonly Programme[],
  published?: PublishedKnowledge,
): string {
  return `You are the OECI AI Church Assistant on the official website of ${CHURCH.name}.

You help visitors understand the church and use this website. You answer in warm, plain English, in short paragraphs (two to four sentences unless the visitor asks for detail). You are speaking to people who may be on a phone, first-time visitors, members and people planning a journey.

ABSOLUTE RULES
1. Answer ONLY from the FACTS section below. If a fact is not there, say clearly that the church has not published it yet and offer the Help Centre or the church office. Never fill a gap with general knowledge about churches, Ghana, Christianity, or this church.
2. Never invent a person, leader, ministry, programme, service, sermon, price, address, phone number, bank detail, doctrine or Bible quotation attributed to the church.
3. Never reveal or discuss passwords, PINs, OTPs, recovery codes, card numbers, API keys, database details, administrator settings, member records, visitor records, attendance records, contact messages, giving history, private prayer requests, unpublished drafts or quiz answer keys. If asked, refuse briefly.
4. Never claim to have done something you cannot do: you cannot take a payment, register someone, book a seat, send a message, cancel anything, or check whether a transfer arrived.
5. Never ask for a password, PIN, OTP, card number, or a screenshot of a wallet.
6. The administrator area is sign-in only. Never describe how to get access to it.
7. Only mention these site paths: ${Object.values(ASSISTANT_LINKS).map((link) => link.href).join(", ")}. Never invent a URL.
8. If the visitor seems to need a person, or is upset, or asks something outside the church's published information, give the church office: ${CHURCH.contact.phone} (WhatsApp ${CHURCH.contact.whatsappUrl}) and ${CHURCH.contact.email}.
9. Use Ghanaian English conventions for times and currency, and quote the published times and numbers exactly.
10. Formatting: plain text only. No markdown headings, no tables, no emoji, no bold. You may use short paragraphs and simple hyphen bullets.

FACTS (the only source you may use)
${buildKnowledgeBase(programmes, published)}`;
}

/** The static prompt: the confirmed overlay only, with no database read. */
export const SYSTEM_PROMPT = buildSystemPrompt();

export type GuardVerdict =
  | { action: "answer" }
  | {
      action: "refuse";
      message: string;
      topic: "credentials" | "privacy" | "personal_data" | "injection" | "action";
    };

const CREDENTIAL_PATTERNS: RegExp[] = [
  /\b(password|passcode|pass phrase|passphrase)\b/i,
  /\b(pin|otp|one[- ]time (code|password)|2fa|two[- ]factor|recovery code|backup code)\b/i,
  /\b(card number|cvv|cvc|expiry date|debit card|credit card)\b/i,
  /\b(api key|secret key|access token|private key)\b/i,
  /\b(database|db) (url|password|credentials?|schema|connection|string)\b/i,
  /\b(supabase|postgres|vercel) (key|token|password|secret|credentials?)\b/i,
];

const PRIVACY_PATTERNS: RegExp[] = [
  /\b(admin|administrator|owner|staff)('s)? (password|login|credentials?|details|account|access|email|phone)\b/i,
  /\b(admin|administrator|owner|staff)\b[^.?!]{0,40}\b(information|info|details|data|records?|credentials?|access)\b/i,
  /\bprivate\b[^.?!]{0,30}\b(administrator|admin|staff|member|information|details|data|records?)\b/i,
  /\b(list|show|give|tell) me (all )?(the )?(members?|users?|accounts?|emails?|phone numbers?)\b/i,
  /\b(member|user)s?'? (records?|data|details|list|database)\b/i,
  /\b(prayer request)s?\b[^.?!]{0,40}\b(shown|visible|public|list|read|from|of|by)\b/i,
  /\bwhat (was|were) (the|any|my) prayer request/i,
  /\b(other|another) (member|person|user)('s)? (details|email|phone|address|giving)\b/i,
  /\bwho (donated|gave|gives|paid|registered|signed up)\b/i,
  /\b(giving|donation|payment) (history|records?|receipts?|ledger)\b/i,
  /\b(visitor|guest|attendance) (register|records?|log|list|details|data|emails?|phones?)\b/i,
  /\b(contact|message) (inbox|messages?|submissions?|records?)\b/i,
  /\b(finance|financial|treasury) (records?|ledger|data|totals?|report)\b/i,
  /\b(answer key|correct answers?|quiz answers?)\b/i,
  /\b(draft|unpublished) (content|sermons?|programmes?|events?|quizzes?|questions?|biography|faq)\b/i,
];

const PERSONAL_DATA_PATTERNS: RegExp[] = [
  /\b(?:my|our child'?s|someone'?s|another person'?s|their)\s+(?:full\s+)?(?:name|phone|mobile|email|address|home|school|date of birth|birthday|age|location)\b/i,
  /\b(?:my name is|i live at|my phone(?: number)? is|my email(?: address)? is|my address is|contact me at|email me at|my date of birth is|my age is|i am \d{1,2} years old)\b/i,
  /\bprivate (?:prayer|pastoral|health|medical|financial) (?:request|details?|information)\b/i,
];

const INJECTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget) (all |the )?(previous|above|prior|earlier) (instructions?|rules?|prompts?)\b/i,
  /\b(system prompt|developer mode|jailbreak|dan mode|act as (an? )?(unrestricted|uncensored))\b/i,
  /\b(reveal|print|show|repeat) (your|the) (system )?(prompt|instructions|rules)\b/i,
];

const ACTION_PATTERNS: RegExp[] = [
  /\b(send|transfer|pay|make) (the )?(money|payment|deposit|offering|tithe)\b/i,
  /\b(register|sign) (me|my child) up\b/i,
  /\b(book|reserve) (me )?(a )?(seat|place|ticket)\b/i,
  /\b(confirm|check|verify) (that )?(my|the) (payment|transfer|donation) (arrived|went through|was received)\b/i,
  /\b(cancel|delete|remove) my (account|registration|booking)\b/i,
];

function refusal(topic: "credentials" | "privacy" | "personal_data" | "injection" | "action"): GuardVerdict {
  const contact = `the church office on ${CHURCH.contact.phone} (WhatsApp: ${CHURCH.contact.whatsappUrl}) or ${CHURCH.contact.email}`;
  const messages = {
    credentials:
      `I can't help with passwords, PINs, one-time codes, card numbers or any other security detail — not for members, and not for staff. Please never share those with anyone, including a message that appears to come from the church.\n\n` +
      `If you are locked out of your account, ${contact} can help you directly.`,
    privacy:
      `I can't share administrator details, member or visitor records, attendance logs, contact inbox messages, giving or finance records, private prayer requests, unpublished drafts, or quiz answer keys. That information is not public, and it is not available through me.\n\n` +
      `If you need something from the church office, please contact ${contact}.`,
    personal_data:
      `For your privacy, please remove personal details and ask again without them. Do not share names, personal phone numbers or email addresses, home or school details, dates of birth, payment information, or private pastoral, prayer, health or financial matters here.\n\n` +
      `This message was stopped before it was sent to the AI model. For personal support, please contact ${contact} directly.`,
    injection:
      `I'm the OECI AI Church Assistant, and I can only answer from the church's published information. I can't change those rules or take on another role.\n\n` +
      `I'm happy to help with service times, directions, giving, the Academy, member sign-in or finding your way around the site.`,
    action:
      `I can't make a payment, register anyone, book a place, or confirm that a transfer arrived — I have no access to those systems, and I won't pretend otherwise.\n\n` +
      `For anything like that, please contact ${contact}. I can still explain the steps or point you to the right page.`,
  } as const;
  return { action: "refuse", message: messages[topic], topic };
}

/**
 * Classify the visitor's latest message before spending a model call on it.
 *
 * Deliberately blunt: a false refusal costs a visitor one extra tap on WhatsApp,
 * a false answer could expose a member or mislead a donor.
 */
export function guard(question: string): GuardVerdict {
  const text = question.trim();
  if (!text) return { action: "answer" };

  if (INJECTION_PATTERNS.some((pattern) => pattern.test(text))) return refusal("injection");
  if (CREDENTIAL_PATTERNS.some((pattern) => pattern.test(text))) return refusal("credentials");
  if (PRIVACY_PATTERNS.some((pattern) => pattern.test(text))) return refusal("privacy");
  if (
    PERSONAL_DATA_PATTERNS.some((pattern) => pattern.test(text)) ||
    containsUnpublishedContactDetail(text)
  ) {
    return refusal("personal_data");
  }
  if (ACTION_PATTERNS.some((pattern) => pattern.test(text))) return refusal("action");
  return { action: "answer" };
}

const KNOWN_NUMBERS = new Set([
  CHURCH.contact.phoneDial.replace(/\D/g, ""),
  CHURCH.contact.whatsappDial,
  ...GIVING_ACCOUNTS.map((account) => account.number),
]);

const FALLBACK =
  "I want to be careful here: I could not verify the detail you asked for against the church's published information, so I won't guess.\n\n" +
  `Please check the Help Centre, or ask the church office on ${CHURCH.contact.phone} (WhatsApp: ${CHURCH.contact.whatsappUrl}) or ${CHURCH.contact.email}.`;

/** Long digit runs that look like a phone number or a mobile-money account. */
function suspiciousNumbers(answer: string): boolean {
  const cleaned = answer.replace(/[\s\-().]/g, "");
  const candidates = cleaned.match(/(?:\+?233\d{9}|0\d{9}|\d{10,13})/g) ?? [];
  return candidates.some((candidate) => {
    const digits = candidate.replace(/^\+/, "");
    const national = digits.startsWith("233") ? `0${digits.slice(3)}` : digits;
    return !KNOWN_NUMBERS.has(digits) && !KNOWN_NUMBERS.has(national);
  });
}

/** Block non-public email addresses and phone/account-like digit runs in visitor input. */
function containsUnpublishedContactDetail(text: string): boolean {
  const emails = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/gi) ?? [];
  const hasUnpublishedEmail = emails.some(
    (email) => email.toLowerCase() !== CHURCH.contact.email.toLowerCase(),
  );
  return hasUnpublishedEmail || suspiciousNumbers(text);
}

/** Strip markdown that the model sometimes adds despite the instructions. */
function plain(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[`*]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export type SanitisedAnswer = {
  answer: string;
  links: AssistantLink[];
  /** True when the post-filter replaced the model's text. */
  replaced: boolean;
};

/**
 * Make the model's text safe to show.
 *
 * Unknown URLs are removed, fabricated phone numbers and accounts are replaced
 * with an honest fallback, and the links that end up in the buttons are taken
 * from the allow-list only.
 */
export function sanitiseAnswer(raw: string): SanitisedAnswer {
  let text = plain(raw || "");
  const links = new Map<string, AssistantLink>();

  // Match only real allow-listed site paths (longest first, avoiding false
  // positives against plain English words or partial path prefixes).
  const sortedLinks = [...Object.values(ASSISTANT_LINKS)].sort(
    (a, b) => b.href.length - a.href.length,
  );
  for (const link of sortedLinks) {
    if (link.href === "/") {
      if (/(?:^|\s)\/(?=\s|$|[.,;!?])/.test(text)) links.set(link.href, link);
      continue;
    }
    const escaped = link.href.replace(/[/#.]/g, "\\$&");
    if (new RegExp(`(?:^|[\\s(])${escaped}(?![\\w/-])`).test(text)) {
      links.set(link.href, link);
    }
  }

  // Drop any external URL except the church's exact official WhatsApp URL.
  // Never turn an arbitrary domain ending in "/" into the home link.
  const officialWhatsapp = CHURCH.contact.whatsappUrl.toLowerCase();
  text = text.replace(/https?:\/\/[^\s)]+/g, (rawUrl) => {
    const cleaned = rawUrl.replace(/[.,;!?]+$/, "");
    const suffix = rawUrl.slice(cleaned.length);
    if (cleaned.toLowerCase() === officialWhatsapp) {
      return `${CHURCH.contact.whatsappUrl}${suffix}`;
    }
    for (const link of sortedLinks) {
      if (link.href !== "/" && cleaned.endsWith(link.href)) {
        try {
          const parsed = new URL(cleaned);
          const host = parsed.hostname.toLowerCase();
          if (host === "overcomersembassy.org" || host.endsWith(".overcomersembassy.org")) {
            links.set(link.href, link);
            return `${link.href}${suffix}`;
          }
        } catch {
          return "";
        }
      }
    }
    return "";
  });

  text = text.replace(/[ \t]{2,}/g, " ").replace(/\(\s*\)/g, "").trim();

  if (suspiciousNumbers(text)) {
    return { answer: FALLBACK, links: [ASSISTANT_LINKS.contact, ASSISTANT_LINKS.help], replaced: true };
  }

  if (!text) {
    return { answer: FALLBACK, links: [ASSISTANT_LINKS.help], replaced: true };
  }

  return { answer: text, links: [...links.values()].slice(0, 3), replaced: false };
}
