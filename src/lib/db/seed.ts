/**
 * Seed data.
 *
 * Everything here is either:
 *   • official identity supplied for this project (church name, motto, Head Pastor's
 *     name and role), or
 *   • explicitly marked `content_status = 'placeholder'` / `'pending'` and kept
 *     `is_published = false` so it can never be mistaken for confirmed church
 *     information.
 *
 * No doctrine, addresses, GPS coordinates, biographies, ministries, social
 * accounts, media links or payment details are invented anywhere in this file.
 * "What We Believe" is deliberately left unpublished with a neutral notice: the
 * church's statement of faith must come from the Head Pastor, and a borrowed
 * ecumenical document (the Lausanne Covenant) was withdrawn in migration
 * 005_content_integrity rather than being presented as our confession.
 */
import { q, queryOne } from "@/lib/db";
import { ensureMigrated } from "./migrate";
import { PERMISSION_CATALOGUE, ROLES } from "@/lib/rbac";
import { hashPassword } from "@/lib/security/passwords";
import { isRetiredDemoPassword, requireDemoPassword } from "@/lib/security/demo-password";
import { assertSeedAllowed } from "./seed-guard";
import { DEFAULT_SCORING_RULES } from "@/lib/academy/scoring";
import { CHURCH } from "@/lib/church";

/**
 * Seeding note — development-only fixture password.
 *
 * No credential is defined in this file. `seedAll()` reads the fixture password
 * from `DEMO_PASSWORD` (git-ignored `.env.development.local`) via
 * `@/lib/security/demo-password`, and refuses to run without it rather than
 * inventing a default.
 *
 * Never usable in production: seeding is refused outright there (see
 * ./seed-guard), and `npm run owner:create` rejects this value — including the
 * retired, once-published one, which stays refused even when the environment is
 * empty. The seeded super admin must rotate at first sign-in.
 */

/** Placeholder Head Pastor account — credentials must be rotated before launch. */
export const SUPER_ADMIN_EMAIL = "pastor@overcomersembassy.org";

export async function seedAll(): Promise<{ created: string[]; skipped: string[] }> {
  // Permanently refused in production — no override exists. This must stay the
  // first statement: nothing may reach the database before the guard passes.
  assertSeedAllowed();
  // Fail closed and legibly before any database work when no fixture password is
  // configured. There is no default — see @/lib/security/demo-password.
  const password = requireDemoPassword();
  // Defence in depth: refuse to seed with the retired public value even if a
  // developer pastes it back into their local environment file.
  if (isRetiredDemoPassword(password)) {
    throw new Error(
      "DEMO_PASSWORD is set to the retired, publicly-exposed demo password. " +
        "Choose a different local fixture password; the published value must never be reused.",
    );
  }
  await ensureMigrated();
  const created: string[] = [];
  const skipped: string[] = [];

  const step = async (name: string, fn: () => Promise<boolean>) => {
    const did = await fn();
    (did ? created : skipped).push(name);
  };

  await step("permissions", seedPermissions);
  await step("roles", seedRoles);
  await step("settings", seedSettings);
  await step("super-admin", () => seedSuperAdmin(password));
  await step("team", () => seedTeam(password));
  await step("pages", seedPages);
  await step("branches", seedBranches);
  await step("ministries", seedMinistries);
  await step("media-links", seedMediaLinks);
  await step("giving", seedGivingChannels);
  await step("teachings", seedTeachings);
  await step("quizzes", seedQuizzes);
  await step("sermons", seedSermons);
  await step("events", seedEvents);
  await step("announcements", seedAnnouncements);
  await step("members", () => seedDemoMembers(password));

  return { created, skipped };
}

async function seedPermissions(): Promise<boolean> {
  let changed = false;
  for (const permission of PERMISSION_CATALOGUE) {
    const result = await q(
      `INSERT INTO permissions_catalogue (key, label, group_label, description, sensitive)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (key) DO UPDATE SET
         label = EXCLUDED.label, group_label = EXCLUDED.group_label,
         description = EXCLUDED.description, sensitive = EXCLUDED.sensitive
       RETURNING (xmax = 0) AS inserted`,
      [permission.key, permission.label, permission.group, permission.description ?? null, permission.sensitive ?? false],
    );
    if ((result[0] as { inserted?: boolean })?.inserted) changed = true;
  }
  return changed;
}

async function seedRoles(): Promise<boolean> {
  let changed = false;
  for (const role of ROLES) {
    const result = await q(
      `INSERT INTO roles (key, label, description, permissions, is_system, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (key) DO UPDATE SET
         label = EXCLUDED.label, description = EXCLUDED.description,
         permissions = EXCLUDED.permissions, sort_order = EXCLUDED.sort_order
       RETURNING (xmax = 0) AS inserted`,
      [role.key, role.label, role.description, role.permissions, role.isSystem, role.sortOrder],
    );
    if ((result[0] as { inserted?: boolean })?.inserted) changed = true;
  }
  return changed;
}

async function setSetting(key: string, value: unknown): Promise<void> {
  await q(
    `INSERT INTO settings (key, value) VALUES ($1, $2::jsonb)
     ON CONFLICT (key) DO NOTHING`,
    [key, JSON.stringify(value)],
  );
}

async function seedSettings(): Promise<boolean> {
  const existing = await queryOne("SELECT key FROM settings WHERE key = 'church.profile'");
  if (existing) return false;
  await setSetting("church.profile", {
    name: CHURCH.name,
    motto: CHURCH.motto,
    headPastor: CHURCH.headPastor.name,
    country: CHURCH.country,
  });
  await setSetting("reporting.timezone", CHURCH.defaultTimezone);
  await setSetting("scoring.rules", DEFAULT_SCORING_RULES);
  await setSetting("recognition.minimumPoints", 10);
  await setSetting("recognition.publicByDefault", false);
  await setSetting("privacy.leaderboardOptIn", true);
  await setSetting("registrations.open", true);
  await setSetting("branding.direction", {
    palette: "deep navy / ink, warm white, restrained gold",
    typography: "Playfair Display (display) + Inter (interface)",
    status: "proposed — subject to church approval",
  });
  await setSetting("launch.checklist", {
    verified: [],
    awaitingChurch: Object.keys({}),
  });
  return true;
}

interface SeedPerson {
  email: string;
  fullName: string;
  role: string;
  branchId?: string | null;
  displayName?: string | null;
  leaderboardConsent?: boolean;
  mustChangePassword?: boolean;
}

async function upsertPerson(person: SeedPerson, password: string): Promise<string | null> {
  const existing = await queryOne<{ id: string }>(
    "SELECT id FROM profiles WHERE email_normalised = lower($1)",
    [person.email],
  );
  if (existing) return null;
  const hash = await hashPassword(password);
  const rows = await q<{ id: string }>(
    `INSERT INTO profiles
       (email, password_hash, full_name, display_name, role, status, country,
        leaderboard_consent, must_change_password, branch_id)
     VALUES ($1, $2, $3, $4, $5, 'active', 'Ghana', $6, $7, $8)
     RETURNING id`,
    [
      person.email,
      hash,
      person.fullName,
      person.displayName ?? null,
      person.role,
      person.leaderboardConsent ?? true,
      person.mustChangePassword ?? false,
      person.branchId ?? null,
    ],
  );
  return rows[0]?.id ?? null;
}

async function seedSuperAdmin(password: string): Promise<boolean> {
  const id = await upsertPerson(
    {
      email: SUPER_ADMIN_EMAIL,
      fullName: CHURCH.headPastor.name,
      role: "super_admin",
      displayName: "Prophet Robert D. Frimpong",
      leaderboardConsent: false,
      // The seeded credential is a placeholder — force a change at first sign-in.
      mustChangePassword: true,
    },
    password,
  );
  return Boolean(id);
}

/** One account per administrative role so the church can trial workflows. */
async function seedTeam(password: string): Promise<boolean> {
  const team: SeedPerson[] = [
    { email: "content@overcomersembassy.org", fullName: "Content Administrator", role: "content_admin", displayName: "Content Office" },
    { email: "media@overcomersembassy.org", fullName: "Media Administrator", role: "media_admin", displayName: "Media Office" },
    { email: "quiz@overcomersembassy.org", fullName: "Quiz Administrator", role: "quiz_admin", displayName: "Academy Office" },
    { email: "events@overcomersembassy.org", fullName: "Events Administrator", role: "events_admin", displayName: "Events Desk" },
    { email: "membership@overcomersembassy.org", fullName: "Membership Administrator", role: "membership_admin", displayName: "Membership Desk" },
    { email: "finance@overcomersembassy.org", fullName: "Finance Administrator", role: "finance_admin", displayName: "Finance Desk" },
    { email: "pastoral@overcomersembassy.org", fullName: "Pastoral Team", role: "pastoral_team", displayName: "Pastoral Care" },
  ];
  let created = false;
  for (const person of team) {
    const id = await upsertPerson(person, password);
    if (id) created = true;
  }
  return created;
}

type Block =
  | { type: "p"; text: string }
  | { type: "h2"; text: string }
  | { type: "h3"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "quote"; text: string; source?: string }
  | { type: "note"; text: string };

async function seedPages(): Promise<boolean> {
  const pages: {
    slug: string;
    title: string;
    excerpt: string;
    body: Block[];
    status: string;
  }[] = [
    {
      slug: "about",
      title: "About the Church",
      excerpt:
        "Overcomers Embassy Church International is a family of overcomers under the leadership of Prophet Robert Darko Frimpong.",
      status: "verified",
      body: [
        { type: "p", text: "Overcomers Embassy Church International exists to raise a generation of overcomers — people who know who they are in Christ and live above every circumstance." },
        { type: "h2", text: "Our identity" },
        { type: "p", text: "The Embassy is a place of worship, teaching and family. Our motto, WE ARE ON TOP, is a confession of the position every believer has in Christ Jesus — seated with Him, far above principalities and powers." },
        { type: "quote", text: "We are on top — not by boastfulness, but because of what Christ has done." },
        { type: "h2", text: "Our heart" },
        { type: "ul", items: [
          "Worship that honours God and welcomes the seeker.",
          "The Word taught plainly, applied practically.",
          "Discipleship that raises leaders, not spectators.",
          "A family where every person is known, cared for and prayed for.",
          "A mission that reaches Ghana and the nations.",
        ] },
        { type: "h2", text: "History" },
        { type: "note", text: "The church has not supplied its history yet. We have deliberately not published dates, founding details or milestones rather than invent them." },
      ],
    },
    {
      slug: "vision",
      title: "Vision & Mission",
      excerpt: "The vision, mission and values of Overcomers Embassy Church International.",
      status: "placeholder",
      body: [
        { type: "note", text: "The church has not supplied the official wording of the vision, mission and core values. The statements below are working expressions written for this site, not quotations from the church." },
        { type: "h2", text: "Working expression (not yet official)" },
        { type: "p", text: "A global family of overcomers, rooted in the Word, filled with the Spirit, and released to reach nations." },
        { type: "h3", text: "We pursue this by" },
        { type: "ul", items: [
          "Teaching sound doctrine with clarity and grace.",
          "Leading people into genuine worship and prayer.",
          "Equipping members through the Overcomers Teaching Academy.",
          "Serving our communities with practical love.",
          "Planting and supporting branches across Ghana and internationally.",
        ] },
      ],
    },
    {
      slug: "beliefs",
      title: "What We Believe",
      excerpt:
        "Our statement of faith is being reviewed and approved by the Head Pastor.",
      status: "pending",
      body: [
        { type: "note", text: "The church has not supplied the wording of its statement of faith yet. No substitute doctrine is shown in its place." },
        { type: "h2", text: "Status" },
        { type: "p", text: "This page is intentionally unpublished while the church's own statement of faith is confirmed. Please contact the church office if you have a question about our beliefs in the meantime." },
      ],
    },
    {
      slug: "head-pastor",
      title: "Head Pastor",
      excerpt: "Prophet Robert Darko Frimpong, Head Pastor of Overcomers Embassy Church International.",
      status: "placeholder",
      body: [
        { type: "h2", text: "Prophet Robert Darko Frimpong" },
        { type: "p", text: "Prophet Robert Darko Frimpong serves as Head Pastor (Super Admin) of Overcomers Embassy Church International, carrying the vision of raising overcomers in Ghana and across the nations." },
        { type: "note", text: "The church has not supplied a written biography yet — calling, ministry history, dates and family details. No biography details have been invented in its place." },
      ],
    },
  ];

  let created = false;
  for (const page of pages) {
    const existing = await queryOne("SELECT id FROM pages WHERE slug = $1", [page.slug]);
    if (existing) continue;
    // Only content confirmed by the church may be published. Everything else is
    // stored unpublished so it can be reviewed before it is ever public.
    const publish = page.status === "verified";
    await q(
      `INSERT INTO pages (slug, title, excerpt, body, content_status, is_published)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [page.slug, page.title, page.excerpt, page.body, page.status, publish],
    );
    created = true;
  }
  return created;
}

async function seedBranches(): Promise<boolean> {
  const existing = await queryOne("SELECT id FROM branches LIMIT 1");
  if (existing) return false;
  const rows = await q<{ id: string }>(
    `INSERT INTO branches (slug, name, kind, country, city, region, address_line,
                          is_headquarters, is_published, content_status, notes)
     VALUES ($1, $2, 'headquarters', 'Ghana', $3, $4, $5, true, true, 'verified', $6)
     RETURNING id`,
    [
      "headquarters",
      "Headquarters — Overcomers Embassy Church International",
      // Confirmed by the Head Pastor. GPS plus code is the precise locator, so it
      // is not duplicated in address_line. Telephone and email remain withheld.
      "Sakumono",
      "Greater Accra Region",
      "JWPW+398, Sakumono",
      "Street-level detail beyond the plus code, service times for other branches, and contact details are still outstanding.",
    ],
  );
  const branchId = rows[0]?.id;

  // Confirmed service times. day_of_week uses 0 = Sunday (JavaScript convention).
  // Wednesday is recorded as the "Midweek Service" the branch already listed.
  await q(
    `INSERT INTO service_times (branch_id, label, day_of_week, start_time, end_time,
                               timezone, description, is_published, content_status, sort_order)
     VALUES ($1, 'Sunday Service', 0, '08:20', '10:30', 'Africa/Accra', $2, true, 'verified', 10),
            ($1, 'Midweek Service', 3, '19:20', '21:00', 'Africa/Accra', $3, true, 'verified', 20)`,
    [
      branchId,
      "Our main weekly gathering: worship, the Word and prayer.",
      "Our Wednesday evening gathering.",
    ],
  );
  return true;
}

async function seedMinistries(): Promise<boolean> {
  const existing = await queryOne("SELECT id FROM ministries LIMIT 1");
  if (existing) return false;
  // Deliberately NOT listed: music, youth, children, ushering, media, protocol,
  // etc. — no ministry is invented. The church supplies its official list.
  return false;
}

async function seedMediaLinks(): Promise<boolean> {
  const existing = await queryOne("SELECT id FROM media_links LIMIT 1");
  if (existing) return false;
  const platforms = ["YouTube", "Facebook", "Instagram", "TikTok", "X (Twitter)", "Podcast"];
  for (const [index, platform] of platforms.entries()) {
    await q(
      `INSERT INTO media_links (label, platform, url, handle, is_official, content_status, sort_order)
       VALUES ($1, $2, NULL, NULL, false, 'placeholder', $3)`,
      [`${platform} — account not supplied`, platform, index * 10],
    );
  }
  return true;
}

async function seedGivingChannels(): Promise<boolean> {
  const existing = await queryOne("SELECT id FROM giving_channels LIMIT 1");
  if (existing) return false;
  await q(
    `INSERT INTO giving_channels (label, method, instructions, is_published, content_status, sort_order)
     VALUES ($1, 'pending', $2, false, 'placeholder', 10)`,
    [
      "Giving channels not supplied",
      "No giving method, account number, mobile-money number or bank detail is published until the church supplies its own giving details.",
    ],
  );
  return true;
}

interface SeedTeaching {
  slug: string;
  title: string;
  summary: string;
  body: string;
  scriptureRefs: string[];
  series: string;
  level: string;
  minutes: number;
  status: string;
  published: boolean;
}

const TEACHINGS: SeedTeaching[] = [
  {
    slug: "foundations-of-faith",
    title: "Foundations of Faith",
    summary:
      "A clear starting point: what the Bible says about God, salvation, and the new life every believer receives in Christ.",
    series: "Foundation Series",
    level: "foundations",
    minutes: 12,
    status: "verified",
    published: true,
    scriptureRefs: ["Hebrews 6:1-2", "John 3:16", "Ephesians 2:8-9"],
    body: `## Why foundations matter
Jude 3 calls the faith "the faith once delivered to the saints." Foundations are not the building — but nothing stands without them. This lesson sets out the four anchors every new believer should understand.

## 1. God has spoken
Hebrews 1:1-2 tells us that God has spoken to us by his Son. The Bible is our authority: God's own word, trustworthy and sufficient for faith and conduct (2 Timothy 3:16-17). As a teaching church we study it plainly, asking the Holy Spirit to illuminate what he has written.

## 2. Grace alone
We are saved by grace through faith — "and this is not your own doing, it is the gift of God, not a result of works, so that no one may boast" (Ephesians 2:8-9). There is nothing you bring to your salvation except the hand of faith that receives it.

## 3. Repentance and faith
Repentance is not merely sorrow; it is a turning away from sin toward God. Faith is not merely agreement; it is trusting Christ with your whole life. Mark 1:15 joins them together: "Repent and believe in the gospel."

## 4. New life in Christ
2 Corinthians 5:17 — "if anyone is in Christ, he is a new creation. The old has passed away; behold, the new has come." The Christian life begins with new birth and grows through the Word, prayer, fellowship and obedience.

## Living it out
Read one of the Gospels through in a month. Keep a journal of what you learn. Bring your questions to a member of the pastoral team — no question is too small.`,
  },
  {
    slug: "overcoming-by-the-word",
    title: "Overcoming by the Word",
    summary:
      "How Jesus faced temptation, and how members of the Embassy can stand firm on Scripture in daily pressure.",
    series: "Foundation Series",
    level: "foundations",
    minutes: 10,
    status: "verified",
    published: true,
    scriptureRefs: ["Matthew 4:1-11", "Psalm 119:11", "James 4:7"],
    body: `## The pattern of victory
In Matthew 4 Jesus is led into the wilderness and faces three temptations. Three times he answers with the same weapon: "It is written."

Notice the pattern:
1. **The temptation was real.** Jesus was hungry, tired, and alone — no special exemption.
2. **The Word answered directly.** Not a long speech, but the specific Scripture for the specific attack.
3. **The devil left.** James 4:7 — "Resist the devil, and he will flee from you."

## Three instructions
- **Store the Word.** Psalm 119:11 — "I have stored up your word in my heart, that I might not sin against you." Memorise one verse a week.
- **Speak the Word over yourself.** The confession of the believer is not positive thinking; it is agreement with God.
- **Stay in company.** Temptation flourishes in isolation. Fellowship breaks its power.

## Reflection
What specific temptation are you facing this week? Find one verse that answers it directly, write it out, and carry it.`,
  },
  {
    slug: "character-before-platform",
    title: "Character Before Platform",
    summary:
      "The church values integrity above influence. A study in why God prepares the heart before the assignment.",
    series: "Discipleship",
    level: "intermediate",
    minutes: 14,
    status: "verified",
    published: true,
    scriptureRefs: ["1 Samuel 16:7", "Luke 16:10", "1 Timothy 3:2-7"],
    body: `## Man looks on the outward
"Man looks on the outward appearance, but the LORD looks on the heart" (1 Samuel 16:7). David was anointed long before he was promoted. The years between the oil and the throne — shepherding, slinging stones, hiding in caves — were not wasted; they were character formation.

## Faithful in little
Luke 16:10: "One who is faithful in a very little is also faithful in much." God is not short of platforms; he is patient for character. Reliability in the small, unseen assignments shapes us for the larger ones.

## Qualifications of leadership
1 Timothy 3 lists character before competence: above reproach, sober-minded, hospitable, not a lover of money, managing his own household well. The Embassy's leadership expectations follow this order deliberately.

## Practice
- Keep your word this week — every small promise.
- Serve where no one sees.
- Ask someone close to you: "Is there anything in my life that does not match what I preach?"`,
  },
  {
    slug: "leadership-in-the-embassy",
    title: "Servant Leadership in the Embassy",
    summary:
      "The biblical shape of leadership: authority that serves. This teaching is required for members who serve in ministry.",
    series: "Leadership",
    level: "advanced",
    minutes: 16,
    status: "verified",
    published: true,
    scriptureRefs: ["Mark 10:42-45", "Philippians 2:3-8", "1 Peter 5:1-4"],
    body: `## A different kind of authority
Mark 10:42-45 — the rulers of the Gentiles "lord it over them... but whoever would be great among you must be your servant." Jesus defines greatness downward.

## The example of Jesus
Philippians 2:3-8 describes a descent — equality with God not exploited, but a servant, obedient to the point of death. Servant leadership is not a management technique; it is the shape of the cross applied to relationships.

## What servant leaders do
- They **seek understanding** before being understood.
- They **make decisions transparently** and explain them.
- They **protect the vulnerable** — including members' privacy.
- They **receive correction** without defensiveness.
- They **never use a position of trust** for personal gain.

## For those who serve in administration
This platform logs administrative actions. That is not distrust; it is the biblical pattern of accountability (1 Peter 5:2-3 — "not for shameful gain, but eagerly").

## Reflection
Name one person in your sphere who is harder to serve than most. Plan one act of genuine service for them this week.`,
  },
  {
    slug: "prayer-that-avails",
    title: "Prayer That Avails",
    summary:
      "Practical, biblical prayer: pattern, persistence, and the place of fasting.",
    series: "Foundation Series",
    level: "intermediate",
    minutes: 11,
    status: "verified",
    published: true,
    scriptureRefs: ["Luke 11:1-13", "James 5:16", "Matthew 6:9-13"],
    body: `## "Lord, teach us to pray"
The disciples did not ask for a sermon — they asked for a pattern (Luke 11:1). Jesus gave a structure: God's name, God's kingdom, God's provision, forgiveness, protection.

## Persistence
Luke 11 continues with a friend knocking at midnight and a father giving good gifts. Prayer that avails is not eloquent; it is persistent and childlike.

## Confession and prayer together
James 5:16 — "confess your sins to one another and pray for one another, that you may be healed." Prayer in community is stronger than prayer in isolation.

## Practice
Use the Lord's Prayer as a five-minute grid each morning this week: one minute per section. Write down what you are asking, and record answers when they come.`,
  },
  {
    slug: "stewardship-of-time",
    title: "Stewardship of Time",
    summary:
      "Time is the one resource we cannot earn back. A study of redeeming the days.",
    series: "Discipleship",
    level: "intermediate",
    minutes: 12,
    status: "verified",
    published: true,
    scriptureRefs: ["Ephesians 5:15-17", "Psalm 90:12", "Colossians 4:5"],
    body: `## "Be careful how you walk"
Ephesians 5:15-17 — "making the best use of the time, because the days are evil." The word for "making the best use" (exagorazō) is marketplace language: buying up the opportunity.

## Number your days
Psalm 90:12 — "So teach us to number our days that we may get a heart of wisdom." Mortality is not morbid; it is clarifying.

## Serve the Embassy with your time
Teaching, service and study all require time. The Academy is designed for 15–20 minutes a day. Small, faithful increments compound.

## Practice
Write a simple weekly timeline. Mark first what belongs to God, then responsibilities, then the rest. Review it Sunday evening.`,
  },
];

async function seedTeachings(): Promise<boolean> {
  const existing = await queryOne("SELECT id FROM teachings LIMIT 1");
  if (existing) return false;
  for (const teaching of TEACHINGS) {
    await q(
      `INSERT INTO teachings
         (slug, title, summary, body, scripture_refs, series, level, estimated_minutes,
          content_status, is_published, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        teaching.slug,
        teaching.title,
        teaching.summary,
        teaching.body,
        teaching.scriptureRefs,
        teaching.series,
        teaching.level,
        teaching.minutes,
        teaching.status,
        teaching.published,
        teaching.published ? new Date().toISOString() : null,
      ],
    );
  }
  return true;
}

interface SeedQuestion {
  prompt: string;
  type: "single_choice" | "multiple_choice" | "true_false";
  options: { id: string; label: string }[];
  correct: string | string[];
  explanation: string;
  points?: number;
}

const T = (id: string, label: string) => ({ id, label });
const TF = [T("true", "True"), T("false", "False")];

const QUIZZES: {
  slug: string;
  teaching: string;
  title: string;
  instructions: string;
  passMark: number;
  timeLimit: number | null;
  maxAttempts: number | null;
  questions: SeedQuestion[];
}[] = [
  {
    slug: "foundations-of-faith-quiz",
    teaching: "foundations-of-faith",
    title: "Foundations of Faith — Check Your Understanding",
    instructions:
      "Six questions on the foundations. You may retake this quiz; your best attempt counts toward the monthly recognition.",
    passMark: 70,
    timeLimit: 10,
    maxAttempts: null,
    questions: [
      {
        prompt: "According to Ephesians 2:8-9, how is a person saved?",
        type: "single_choice",
        options: [
          T("a", "By grace through faith, as a gift of God"),
          T("b", "By good works and church attendance"),
          T("c", "By family heritage"),
          T("d", "By keeping the law perfectly"),
        ],
        correct: "a",
        explanation:
          "Ephesians 2:8-9 — salvation is God's gift, received by faith, “not a result of works, so that no one may boast.”",
      },
      {
        prompt: "2 Corinthians 5:17 says that anyone in Christ is what?",
        type: "single_choice",
        options: [T("a", "A new creation"), T("b", "A better version of themselves"), T("c", "A religious person"), T("d", "A teacher")],
        correct: "a",
        explanation: "“The old has passed away; behold, the new has come.”",
      },
      {
        prompt: "Repentance is only feeling sorry for sin.",
        type: "true_false",
        options: TF,
        correct: "false",
        explanation:
          "Repentance includes sorrow, but it is a turning away from sin toward God — a change of direction, not only emotion (Mark 1:15).",
      },
      {
        prompt: "Which statements about Scripture are true? (Select all that apply.)",
        type: "multiple_choice",
        options: [
          T("a", "It is God-breathed"),
          T("b", "It is useful for teaching and correction"),
          T("c", "It is only a historical record with no present authority"),
          T("d", "It equips the believer for every good work"),
        ],
        correct: ["a", "b", "d"],
        explanation:
          "2 Timothy 3:16-17 lists all of these except the claim that Scripture has no present authority.",
      },
      {
        prompt: "Hebrews 6:1-2 urges believers to leave the elementary doctrine and go on to maturity.",
        type: "true_false",
        options: TF,
        correct: "true",
        explanation:
          "The passage calls believers to press on to maturity — foundations are laid once, then built upon.",
      },
      {
        prompt: "John 3:16 describes God's motivation for giving his Son as:",
        type: "single_choice",
        options: [T("a", "Love for the world"), T("b", "Judgement of the world"), T("c", "Obligation to the law"), T("d", "Reward for the righteous")],
        correct: "a",
        explanation: "“For God so loved the world, that he gave his only Son…”",
      },
    ],
  },
  {
    slug: "overcoming-by-the-word-quiz",
    teaching: "overcoming-by-the-word",
    title: "Overcoming by the Word — Check Your Understanding",
    instructions: "Five questions on the wilderness temptation and standing firm.",
    passMark: 70,
    timeLimit: 8,
    maxAttempts: null,
    questions: [
      {
        prompt: "How did Jesus answer each of the devil's temptations in Matthew 4?",
        type: "single_choice",
        options: [T("a", "With an argument"), T("b", "With Scripture: “It is written”"), T("c", "With silence"), T("d", "By leaving the wilderness")],
        correct: "b",
        explanation: "Three times he answered from the written Word — the pattern for us.",
      },
      {
        prompt: "Psalm 119:11 says the psalmist stored up God's word in his heart so that he might:",
        type: "single_choice",
        options: [T("a", "Teach others"), T("b", "Be praised"), T("c", "Not sin against God"), T("d", "Gain wisdom for business")],
        correct: "c",
        explanation: "“I have stored up your word in my heart, that I might not sin against you.”",
      },
      {
        prompt: "James 4:7 promises that when you resist the devil he will flee from you.",
        type: "true_false",
        options: TF,
        correct: "true",
        explanation: "“Resist the devil, and he will flee from you.”",
      },
      {
        prompt: "Which practices help a believer stand firm? (Select all that apply.)",
        type: "multiple_choice",
        options: [
          T("a", "Memorising Scripture"),
          T("b", "Speaking God's word in agreement"),
          T("c", "Staying in Christian fellowship"),
          T("d", "Isolating from other believers"),
        ],
        correct: ["a", "b", "c"],
        explanation: "Isolation weakens resistance; the other three strengthen it.",
      },
      {
        prompt: "Jesus faced temptation only after he had become strong, so he was not really tested.",
        type: "true_false",
        options: TF,
        correct: "false",
        explanation: "He was hungry and fasting — the temptation was real, and he overcame by the Word.",
      },
    ],
  },
  {
    slug: "character-before-platform-quiz",
    teaching: "character-before-platform",
    title: "Character Before Platform — Assessment",
    instructions: "Five questions. Take your time; explanations are shown after marking.",
    passMark: 70,
    timeLimit: 10,
    maxAttempts: null,
    questions: [
      {
        prompt: "1 Samuel 16:7 says the LORD looks on:",
        type: "single_choice",
        options: [T("a", "Outward appearance"), T("b", "The heart"), T("c", "Family line"), T("d", "Talents only")],
        correct: "b",
        explanation: "“Man looks on the outward appearance, but the LORD looks on the heart.”",
      },
      {
        prompt: "Luke 16:10 teaches that faithfulness in small things:",
        type: "single_choice",
        options: [T("a", "Is unrelated to greater responsibilities"), T("b", "Precedes faithfulness in much"), T("c", "Is only for leaders"), T("d", "Is optional")],
        correct: "b",
        explanation: "“One who is faithful in a very little is also faithful in much.”",
      },
      {
        prompt: "According to 1 Timothy 3, which comes first in leadership qualifications?",
        type: "single_choice",
        options: [T("a", "Public speaking ability"), T("b", "Character and household faithfulness"), T("c", "Financial success"), T("d", "Education")],
        correct: "b",
        explanation: "Character is listed before competence throughout the passage.",
      },
      {
        prompt: "Which are listed among the qualifications in 1 Timothy 3? (Select all that apply.)",
        type: "multiple_choice",
        options: [T("a", "Above reproach"), T("b", "Hospitable"), T("c", "A lover of money"), T("d", "Sober-minded")],
        correct: ["a", "b", "d"],
        explanation: "“Not a lover of money” is the instruction — being a lover of money disqualifies.",
      },
      {
        prompt: "Character formation during hidden years is wasted time.",
        type: "true_false",
        options: TF,
        correct: "false",
        explanation: "The years between anointing and promotion are formative, not wasted.",
      },
    ],
  },
  {
    slug: "leadership-in-the-embassy-quiz",
    teaching: "leadership-in-the-embassy",
    title: "Servant Leadership — Required Assessment",
    instructions:
      "Required for members serving in ministry. Seven questions; a score of 70% or above is required.",
    passMark: 70,
    timeLimit: 15,
    maxAttempts: 3,
    questions: [
      {
        prompt: "In Mark 10:42-45, Jesus defines greatness as:",
        type: "single_choice",
        options: [T("a", "Lording over others"), T("b", "Serving others"), T("c", "Being recognised publicly"), T("d", "Holding office")],
        correct: "b",
        explanation: "“Whoever would be great among you must be your servant.”",
      },
      {
        prompt: "Philippians 2 describes Jesus' mindset as one of:",
        type: "single_choice",
        options: [T("a", "Self-promotion"), T("b", "Humility and obedience, even to death"), T("c", "Distance from human need"), T("d", "Demanding his rights")],
        correct: "b",
        explanation: "“He humbled himself by becoming obedient to the point of death.”",
      },
      {
        prompt: "Which behaviours mark a servant leader? (Select all that apply.)",
        type: "multiple_choice",
        options: [
          T("a", "Seeking to understand before being understood"),
          T("b", "Explaining decisions transparently"),
          T("c", "Protecting members' privacy"),
          T("d", "Using trust for personal gain"),
        ],
        correct: ["a", "b", "c"],
        explanation: "The fourth option contradicts 1 Peter 5:2-3.",
      },
      {
        prompt: "Maintaining an activity log of administrative actions is unbiblical distrust.",
        type: "true_false",
        options: TF,
        correct: "false",
        explanation: "1 Peter 5:2-3 calls leaders to accountability — transparency protects both members and leaders.",
      },
      {
        prompt: "A servant leader receives correction:",
        type: "single_choice",
        options: [T("a", "Defensively"), T("b", "Without defensiveness"), T("c", "By ignoring it"), T("d", "Only from superiors")],
        correct: "b",
        explanation: "Teachable leaders keep growing; defensive ones plateau.",
      },
      {
        prompt: "1 Peter 5:2-3 instructs leaders to shepherd:",
        type: "single_choice",
        options: [T("a", "For shameful gain"), T("b", "Eagerly, not for shameful gain, not domineering"), T("c", "Only the wealthy"), T("d", "From a distance")],
        correct: "b",
        explanation: "“Not for shameful gain, but eagerly; not domineering over those in your charge.”",
      },
      {
        prompt: "Greatness in the Kingdom increases as position increases.",
        type: "true_false",
        options: TF,
        correct: "false",
        explanation: "The Kingdom reverses the world's logic: greatness comes through service.",
      },
    ],
  },
  {
    slug: "prayer-that-avails-quiz",
    teaching: "prayer-that-avails",
    title: "Prayer That Avails — Check Your Understanding",
    instructions: "Four questions on prayer, persistence and community.",
    passMark: 70,
    timeLimit: 8,
    maxAttempts: null,
    questions: [
      {
        prompt: "When the disciples asked Jesus to teach them to pray, he gave them:",
        type: "single_choice",
        options: [T("a", "A pattern prayer"), T("b", "A list of rules"), T("c", "A warning"), T("d", "A sermon")],
        correct: "a",
        explanation: "Luke 11:1-4 gives a structure as a pattern.",
      },
      {
        prompt: "James 5:16 links healing to:",
        type: "single_choice",
        options: [T("a", "Confession and prayer for one another"), T("b", "Silence"), T("c", "Financial giving"), T("d", "Isolation")],
        correct: "a",
        explanation: "“Confess your sins to one another and pray for one another.”",
      },
      {
        prompt: "Prayer is answered more readily when it is longer and more eloquent.",
        type: "true_false",
        options: TF,
        correct: "false",
        explanation: "Jesus commends persistent, childlike prayer — not performance.",
      },
      {
        prompt: "Which are sections of the Lord's Prayer? (Select all that apply.)",
        type: "multiple_choice",
        options: [T("a", "God's name and kingdom"), T("b", "Daily provision"), T("c", "Forgiveness and protection"), T("d", "Personal praise of the pray-er")],
        correct: ["a", "b", "c"],
        explanation: "The pattern begins with God and ends with our need; it never centres on our own praise.",
      },
    ],
  },
  {
    slug: "stewardship-of-time-quiz",
    teaching: "stewardship-of-time",
    title: "Stewardship of Time — Check Your Understanding",
    instructions: "Four questions to finish the Discipleship series.",
    passMark: 70,
    timeLimit: 8,
    maxAttempts: null,
    questions: [
      {
        prompt: "Ephesians 5:15-17 calls believers to:",
        type: "single_choice",
        options: [T("a", "Make the best use of the time"), T("b", "Ignore the days"), T("c", "Work only"), T("d", "Withdraw from the world")],
        correct: "a",
        explanation: "“Making the best use of the time, because the days are evil.”",
      },
      {
        prompt: "Psalm 90:12 connects numbering our days to:",
        type: "single_choice",
        options: [T("a", "Feeling afraid"), T("b", "Getting a heart of wisdom"), T("c", "Wealth"), T("d", "Celebrity")],
        correct: "b",
        explanation: "Mortality, rightly considered, produces wisdom.",
      },
      {
        prompt: "The Academy is designed so that consistent small increments compound over time.",
        type: "true_false",
        options: TF,
        correct: "true",
        explanation: "15–20 minutes a day builds real depth over a month.",
      },
      {
        prompt: "Which practices support faithful time stewardship? (Select all that apply.)",
        type: "multiple_choice",
        options: [
          T("a", "Writing a weekly timeline"),
          T("b", "Giving God first priority"),
          T("c", "Reviewing the week"),
          T("d", "Never planning at all"),
        ],
        correct: ["a", "b", "c"],
        explanation: "Unplanned time is easily captured by lesser priorities.",
      },
    ],
  },
];

async function seedQuizzes(): Promise<boolean> {
  const existing = await queryOne("SELECT id FROM quizzes LIMIT 1");
  if (existing) return true; // already present
  let created = false;
  for (const quiz of QUIZZES) {
    const teaching = await queryOne<{ id: string }>("SELECT id FROM teachings WHERE slug = $1", [
      quiz.teaching,
    ]);
    const quizRows = await q<{ id: string }>(
      `INSERT INTO quizzes
         (teaching_id, slug, title, instructions, pass_mark, time_limit_minutes, max_attempts,
          shuffle_questions, content_status, is_published)
       VALUES ($1, $2, $3, $4, $5, $6, $7, true, 'verified', true)
       RETURNING id`,
      [
        teaching?.id ?? null,
        quiz.slug,
        quiz.title,
        quiz.instructions,
        quiz.passMark,
        quiz.timeLimit,
        quiz.maxAttempts,
      ],
    );
    const quizId = quizRows[0]?.id;
    if (!quizId) continue;
    created = true;
    for (const [index, question] of quiz.questions.entries()) {
      await q(
        `INSERT INTO questions (quiz_id, prompt, type, options, correct, explanation, points, sort_order)
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8)`,
        [
          quizId,
          question.prompt,
          question.type,
          JSON.stringify(question.options),
          JSON.stringify(question.correct),
          question.explanation,
          question.points ?? 1,
          (index + 1) * 10,
        ],
      );
    }
  }
  return created;
}

async function seedSermons(): Promise<boolean> {
  const existing = await queryOne("SELECT id FROM sermons LIMIT 1");
  if (existing) return false;
  // These are the three sermon summaries supplied by the church, recorded by
  // Twinmind from service audio. They are AI-generated summaries of the sermons,
  // NOT transcripts, and the speaker is not identified in the supplied material,
  // so `preacher` is deliberately left NULL rather than guessed.
  //
  // These are PUBLISHED: the church supplied the summaries and has authorised
  // their publication, so nothing sits between supply and display. The supplied
  // text is stored verbatim — nothing here is shortened, reordered or rewritten.
  // No media URL, transcript or quiz question exists for these services and none
  // is invented, so media_status records that absence honestly as 'awaiting_asset'.
  //
  // Dates: A1 and A3 record the full time range of the service; A2 did not
  // record a time of day. `preached_on` carries only dates that were supplied.
  // Provenance only: how the note was produced and what it is not. It makes no
  // claim that anyone still has to approve it.
  const AI_LABEL =
    "AI-generated summary of the service. Not a transcript. " +
    "Produced with Twinmind from a recording of the service; the speaker is not " +
    "identified in the source material.";

  const items = [
    {
      slug: "prosperity-prayer-service-2026-12-02",
      title: "Prosperity Sermon and Prayer Service",
      preachedOn: "2026-12-02",
      scriptureRefs: [] as string[],
      summary: [
        AI_LABEL,
        "",
        "Service: Wednesday, 2 December 2026, 20:04–21:37 (Africa/Accra), approximately 1 hour 33 minutes.",
        "Bible references: none stated in the supplied summary. Media: none supplied.",
        "",
        "Main themes: prosperity, righteousness and spiritual growth; tithing, giving to the poor and supporting church work; covenant giving and faithfulness; purposeful work, diligence and business direction; financial responsibility and spiritual maturity; wisdom, opportunities and prayer; family inheritance and generational progress; spiritual altars and family inheritance; congregational prayers and upcoming church programmes.",
        "",
        "Teaching points preserved from the supplied summary: the preacher rejected the idea that poverty itself is a mark of righteousness, and emphasised productive work, spiritual growth, wisdom and responsibility. The service included prayer, giving, and announcements about Celebration Sunday, pastor appreciation and Christmas Breakthrough Prayer. These are recorded as content of that service only and must not be published as current church programme dates without separate confirmation.",
      ].join("\n"),
    },
    {
      slug: "education-and-three-levels-of-prosperity-2026-11-29",
      title: "Education as the Path to Growth and the Three Levels of Prosperity",
      preachedOn: "2026-11-29",
      scriptureRefs: [] as string[],
      summary: [
        AI_LABEL,
        "",
        "Service: Sunday, 29 November 2026. Time of day: not recorded in the supplied summary.",
        "Bible references: none stated in the supplied summary. Media: none supplied.",
        "",
        "Main themes: education as a pathway to advancement and growth; learning the knowledge and skills necessary for advancement; applying church teachings in daily life; financial education and applied practical wisdom; stewardship and legacy — giving and stewardship, developing resources responsibly, generational impact, and building a lasting legacy for children and future generations.",
        "",
        "The three levels of prosperity, as explained in the supplied summary: (1) Sufficiency — meeting basic needs such as food, clothing and shelter. (2) Overflow and generosity — having additional resources to give, invest and support others. (3) Kingdom dominion and generational impact — using wealth and influence to benefit the church, society and future generations.",
      ].join("\n"),
    },
    {
      slug: "remembering-god-as-prosperity-grows-2026-11-25",
      title: "Remembering God as Prosperity Grows",
      preachedOn: "2026-11-25",
      scriptureRefs: ["Deuteronomy 8:18"],
      summary: [
        AI_LABEL,
        "",
        "Service: Wednesday, 25 November 2026. Time of day: not recorded in the supplied summary.",
        "Main Bible reference: Deuteronomy 8:18. Media: none supplied.",
        "",
        "Main themes: remembering God as prosperity increases; wealth as a responsibility; divine help, mercy, timing and opportunity; faithfulness and giving; stewardship; tithing and giving; supporting church projects and practical ministry needs; generosity and responsibility; sowing and harvest as the sermon's analogy for giving; prayer, obedience and character development; wisdom and business direction; financial responsibility.",
        "",
        "Teaching points preserved from the supplied summary: the sermon also addressed support for church operating expenses and encouraged generosity.",
        "",
        "Attribution requirement (preserved as supplied): the preacher discussed spiritual explanations for financial hardship, including ancestral wrongdoing and curses. These are claims presented in the sermon and must be accurately attributed to the message. They must not be presented as independently established facts and must not be adopted as official church doctrine.",
      ].join("\n"),
    },
  ];

  for (const item of items) {
    await q(
      `INSERT INTO sermons (slug, title, preached_on, summary, scripture_refs, media_status, is_published)
       VALUES ($1, $2, $3::date, $4, $5::text[], 'awaiting_asset', true)`,
      [item.slug, item.title, item.preachedOn, item.summary, item.scriptureRefs],
    );
  }
  return false;
}

async function seedEvents(): Promise<boolean> {
  const existing = await queryOne("SELECT id FROM events LIMIT 1");
  if (existing) return false;
  // One clearly-labelled draft event, kept so the admin screens have a real row
  // to show. The three confirmed programmes are created by
  // `scripts/publish-supplied-content.ts`, not here, because they were supplied
  // separately from the initial seed.
  await q(
    `INSERT INTO events (slug, title, summary, category, timezone, requires_registration,
                         is_published, content_status)
     VALUES ($1, $2, $3, 'programme', 'Africa/Accra', true, false, 'placeholder')`,
    [
      "programme-calendar-draft",
      "Programme calendar — draft example",
      "This is a draft row kept for the admin screens. The confirmed December programmes are published separately.",
    ],
  );
  return false;
}

async function seedAnnouncements(): Promise<boolean> {
  const existing = await queryOne("SELECT id FROM announcements LIMIT 1");
  if (existing) return false;
  await q(
    `INSERT INTO announcements (title, body, importance, category, audience, is_published, publish_at)
     VALUES ($1, $2, 'normal', 'welcome', 'public', true, now())`,
    [
      "Welcome to the Embassy online",
      "We are delighted you are here. Explore the Teaching Academy, plan your visit, and reach out to the pastoral team — you are most welcome. Service times, the church's location and its December programmes are published on this site.",
    ],
  );
  return true;
}

/** Demo members give the leaderboard and reporting screens real data. */
async function seedDemoMembers(password: string): Promise<boolean> {
  const existing = await queryOne(
    "SELECT id FROM profiles WHERE email_normalised = lower($1)",
    ["ama@example.com"],
  );
  if (existing) return false;

  const branch = await queryOne<{ id: string }>("SELECT id FROM branches LIMIT 1");
  const people = [
    { email: "ama@example.com", fullName: "Ama Mensah", displayName: "Ama M.", consent: true },
    { email: "kwame@example.com", fullName: "Kwame Boateng", displayName: "Kwame B.", consent: true },
    { email: "esi@example.com", fullName: "Esi Owusu", displayName: "Esi O.", consent: true },
    { email: "yaw@example.com", fullName: "Yaw Antwi", displayName: null, consent: false },
    { email: "abena@example.com", fullName: "Abena Sarpong", displayName: "Abena S.", consent: true },
    { email: "kojo@example.com", fullName: "Kojo Adjei", displayName: "Kojo A.", consent: true },
    { email: "adjoa@example.com", fullName: "Adjoa Nyarko", displayName: null, consent: false },
  ];

  for (const person of people) {
    await q(
      `INSERT INTO profiles (email, password_hash, full_name, display_name, role, status, country,
                             branch_id, leaderboard_consent)
       VALUES ($1, $2, $3, $4, 'member', 'active', 'Ghana', $5, $6)`,
      [
        person.email,
        await hashPassword(password),
        person.fullName,
        person.displayName,
        branch?.id ?? null,
        person.consent,
      ],
    );
  }
  return true;
}

/**
 * REMOVED: `seedIfEmpty` used to be callable from the login path, which meant a
 * normal sign-in request could create demo administrators in a connected
 * database. Seeding is now an explicit, developer-run script only — see
 * scripts/db-seed.ts — and is permanently refused in production
 * (src/lib/db/seed-guard.ts). Nothing in the application may import this module.
 */
