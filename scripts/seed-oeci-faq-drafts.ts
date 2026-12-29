/**
 * Seed the OECI public FAQ with administrator-review drafts.
 *
 * Safe to re-run: an existing question is never overwritten. All entries begin
 * as drafts, with no reviewer and no publication timestamp. Nothing goes public
 * until an authorised administrator reviews and publishes it in /admin/faq.
 *
 * Run with: npx tsx scripts/seed-oeci-faq-drafts.ts
 */
import { q, queryOne } from "../src/lib/db";
import { ensureMigrated } from "../src/lib/db/migrate";

const DRAFT_FAQS = [
  {
    question: "When are OECI's weekly services?",
    answer:
      "The Sunday Morning Service is held from 8:20 a.m. to 10:30 a.m. The Wednesday Midweek Service is held from 7:20 p.m. to 9:00 p.m. All times are local to Accra (Africa/Accra).",
    category: "general",
    sortOrder: 10,
  },
  {
    question: "Where is Overcomers Embassy Church International located?",
    answer:
      "The church is located in Sakumono, within the Tema Metropolitan Assembly, Greater Accra Region, Ghana. The published Google Plus Code is JWPW+398. For help finding the premises, contact the church office.",
    category: "visiting",
    sortOrder: 20,
  },
  {
    question: "How can I contact the church office?",
    answer:
      "You can reach Overcomers Embassy Church International by email at overcomersembassychurch@gmail.com or by telephone and WhatsApp on +233 53 415 5343.",
    category: "general",
    sortOrder: 30,
  },
  {
    question: "Which Mobile Money accounts are approved for giving?",
    answer:
      "The church publishes two approved MTN Mobile Money accounts: 0244882105, registered as ROBERT DARKO FRIMPONG; and 0241062862, registered as OVERCOMERS EMBASSY CHURCH INTERNATIONAL. Before confirming a transfer, check that the recipient name displayed in your wallet matches the registered name shown here.",
    category: "giving",
    sortOrder: 40,
  },
  {
    question: "What information will the church never ask me to share when giving?",
    answer:
      "The church will never ask for your Mobile Money PIN, a one-time password (OTP), a card number or a screenshot of your wallet. If someone asks for any of these while claiming to represent the church, do not share them. Contact the church office on +233 53 415 5343.",
    category: "giving",
    sortOrder: 50,
  },
  {
    question: "What can I expect at a Sunday service?",
    answer:
      "The Sunday gathering includes worship, a message from Scripture and prayer. The church welcomes first-time visitors; you can let the church know you are coming so the welcome team can meet you and help you settle in.",
    category: "visiting",
    sortOrder: 60,
  },
] as const;

await ensureMigrated();

let added = 0;
for (const faq of DRAFT_FAQS) {
  const existing = await queryOne<{ id: string }>(
    `SELECT id FROM faqs WHERE lower(trim(question)) = lower(trim($1)) LIMIT 1`,
    [faq.question],
  );
  if (existing) continue;

  await q(
    `INSERT INTO faqs (question, answer, category, sort_order, status, reviewed_by, published_at)
     VALUES ($1, $2, $3, $4, 'draft', NULL, NULL)`,
    [faq.question, faq.answer, faq.category, faq.sortOrder],
  );
  added += 1;
}

console.log(
  `FAQ draft seed complete: ${added} new draft answers added. Nothing is public until reviewed and published in /admin/faq.`,
);
process.exit(0);
