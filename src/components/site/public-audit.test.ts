import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import type { ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { testDatabases } from "@/lib/media/test-pglite";
import { getDriver, q } from "@/lib/db";
import { migrateExplicitly } from "@/lib/db/migrate";
import { getLeaderboard } from "@/lib/academy/scoring";
import { periodKey } from "@/lib/academy/periods";
import { isSampleTeaching } from "@/lib/academy/provenance";
import { canReadPrivatePrayer, normaliseVisibility, visibilityFilter } from "@/lib/prayer";
import { permissionsForRole, type Actor } from "@/lib/rbac";
import { getMyPrayerRequests } from "@/components/portal/data";
import { CHURCH } from "@/lib/church";
import { MAPS_EMBED_URL, SUNDAY_VENUE_FULL } from "@/lib/confirmed-programmes";

// Render the real route components and query the real store; only Next's
// rendering wrappers need stand-ins when there is no Next request context.
const stubs: Record<string, string> = {
  "next/link": new URL("./test-support/next-link-stub.mjs", import.meta.url).href,
  "next/image": new URL("./test-support/next-image-stub.mjs", import.meta.url).href,
  "next/navigation": import.meta.resolve("next/navigation.js"),
  "next/cache": import.meta.resolve("next/cache.js"),
  "next/server": new URL("./test-support/next-server-stub.mjs", import.meta.url).href,
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    return stubs[specifier] ? { url: stubs[specifier], shortCircuit: true } : nextResolve(specifier, context);
  },
});

const { default: HomePage } = await import("@/app/(site)/page");
const { default: AboutPage } = await import("@/app/(site)/about/page");
const { default: PastorPage, generateMetadata } = await import("@/app/(site)/about/pastor/page");
const { default: MinistriesPage } = await import("@/app/(site)/ministries/page");
const { default: LocationPage } = await import("@/app/(site)/branches/page");
const { default: ContactPage } = await import("@/app/(site)/contact/page");
const { default: EventPage } = await import("@/app/(site)/events/[slug]/page");
const { default: HelpPage } = await import("@/app/(site)/help/page");
const { default: AcademyPage } = await import("@/app/(site)/academy/page");
const { default: TeachingPage } = await import("@/app/(site)/academy/[slug]/page");
const { default: LeaderboardPage } = await import("@/app/(site)/leaderboard/page");
const { default: PrivacyPage } = await import("@/app/(site)/legal/privacy/page");
const { default: PrayerPage } = await import("@/app/(site)/prayer/page");
const { ProgrammeStrip } = await import("@/components/site/programme-strip");

async function render(content: ReactNode | Promise<ReactNode>): Promise<string> {
  const stream = await renderToReadableStream(await content);
  await stream.allReady;
  return new Response(stream).text();
}

const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

test("public audit regressions on an isolated database", async (t) => {
  const originalEnv = process.env;
  process.env = { ...originalEnv, DB_DRIVER: "pglite", NODE_ENV: "test" };
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  delete process.env.OPENAI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OECI_PUBLIC_ASSISTANT_ENABLED;
  delete process.env.OECI_ASSISTANT_PROVIDER;
  try {
    await testDatabases.using("public-audit", async () => {
      await migrateExplicitly();
      try {
        await t.test("about retains the approved vision and history without editorial placeholders", async () => {
          await q(
            `INSERT INTO pages (slug, title, content_status, is_published, body) VALUES
              ('about', 'About the Church', 'verified', true, $1::jsonb),
              ('vision', 'Draft vision', 'placeholder', true, $2::jsonb),
              ('beliefs', 'Draft beliefs', 'pending', true, $2::jsonb),
              ('head-pastor', 'Draft head pastor', 'placeholder', true, $2::jsonb)`,
            [JSON.stringify([
              { type: "p", text: "Confirmed About text." },
              { type: "h2", text: "History" },
              { type: "note", text: "The church has not supplied its history yet. This is internal." },
            ]), JSON.stringify([{ type: "p", text: "Internal-only fixture." }])],
          );
          const about = await render(AboutPage());
          assert.match(about, /Confirmed About text/);
          assert.match(about, /To bring hope to the hopeless\./);
          assert.match(about, /The Word of Faith/);
          assert.match(about, /href="\/about\/pastor"/);
          assert.doesNotMatch(about, /Internal-only|To be supplied|Awaiting Confirmation|>History<|supplied its history|what we believe|mission statement|where the empowerment will take over/i);

          await q(`UPDATE pages SET body = body || $1::jsonb WHERE slug = 'about'`, [
            JSON.stringify([{ type: "p", text: "Verified history fixture." }]),
          ]);
          const withHistory = await render(AboutPage());
          assert.match(withHistory, />History</);
          assert.match(withHistory, /Verified history fixture/);
          assert.doesNotMatch(withHistory, /supplied its history/);
        });

        await t.test("the pastor profile shows no editing status and renders only published biography text", async () => {
          await q(`INSERT INTO pastor_biography_sections (key, heading, body, state)
                   VALUES ('fixture-draft', 'Draft section', 'Draft biography fixture.', 'approved')`);
          for (const preview of [false, true]) {
            if (preview) process.env.VERCEL_ENV = "preview";
            try {
              const html = await render(PastorPage());
              const meta = await generateMetadata();
              assert.ok(html.includes(CHURCH.headPastor.name));
              assert.doesNotMatch(html + meta.description, /draft biography|under review|awaiting approval|read-only preview|wording will|biography is in review/i);
              assert.deepEqual(meta.robots, { index: false, follow: true });
            } finally {
              delete process.env.VERCEL_ENV;
            }
          }
          await q(`INSERT INTO pastor_biography_sections (key, heading, body, state)
                   VALUES ('fixture-published', 'Published section', 'Published biography fixture.', 'published')`);
          const published = await render(PastorPage());
          assert.match(published, /Published biography fixture/);
          assert.doesNotMatch(published, /Draft biography fixture/);
        });

        await t.test("ministries has a useful contact link, never a draft listing", async () => {
          await q(`INSERT INTO ministries (slug, name, content_status, is_published)
                   VALUES ('fixture-draft', 'Draft ministry fixture', 'placeholder', true)`);
          const empty = await render(MinistriesPage());
          assert.match(empty, /href="\/contact"/);
          assert.doesNotMatch(empty, /Draft ministry fixture|with the church for confirmation|as they are supplied/i);
          await q(`INSERT INTO ministries (slug, name, content_status, is_published)
                   VALUES ('fixture-published', 'Published ministry fixture', 'verified', true)`);
          assert.match(await render(MinistriesPage()), /Published ministry fixture/);
        });

        await t.test("contact displays the real contact details and skips an empty postal address", async () => {
          const html = await render(ContactPage());
          assert.ok(html.includes(`tel:${CHURCH.contact.phoneDial}`));
          assert.ok(html.includes(`mailto:${CHURCH.contact.email}`));
          assert.ok(html.includes(CHURCH.contact.whatsappUrl));
          assert.ok(html.includes(SUNDAY_VENUE_FULL));
          assert.doesNotMatch(html, /postal address|reaches the church office only/i);
        });

        await t.test("branches shows the confirmed headquarters with no rows and only verified additions", async () => {
          const empty = await render(LocationPage());
          assert.match(empty, /Sakumono headquarters/);
          assert.match(empty, /6CQXJWPW\+398/);
          assert.match(empty, /Get directions/);
          assert.ok(empty.includes(MAPS_EMBED_URL.replaceAll("&", "&amp;")));
          assert.doesNotMatch(empty, /0 of 0|Additional locations|not supplied/i);
          await q(`INSERT INTO branches (slug, name, is_headquarters, content_status, is_published) VALUES
                   ('headquarters', 'Duplicate HQ fixture', true, 'verified', true),
                   ('unverified-fixture', 'Draft branch fixture', false, 'placeholder', true),
                   ('verified-fixture', 'Published branch fixture', false, 'verified', true)`);
          const populated = await render(LocationPage());
          assert.match(populated, /Published branch fixture/);
          assert.doesNotMatch(populated, /Draft branch fixture|Duplicate HQ fixture|only established location/);
        });

        await t.test("31st Night shares approved copy, and confirmed fallback cannot pick up draft copy or media", async (ctx) => {
          ctx.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 28, 12) });
          const slug = "31st-night-service-2026-12-31";
          const approvedHeadline = "Guest minister: approved test fixture";
          await q(`UPDATE events SET promotion_headline = $1 WHERE slug = $2`, [approvedHeadline, slug]);
          for (const html of [await render(ProgrammeStrip()), await render(EventPage(params(slug)))]) {
            assert.match(html, new RegExp(approvedHeadline));
            assert.match(html, /watch-night service to close the year/i);
            assert.doesNotMatch(html, /guest ministers have not been supplied/i);
          }

          const draftMedia = "https://example.test/draft-event-video";
          await q(`INSERT INTO event_media (event_id, kind, external_url)
                    SELECT id, 'video', $1 FROM events WHERE slug = $2`, [draftMedia, slug]);
          await q(`UPDATE events SET approval_status = 'pending', promotion_headline = 'Unapproved guest fixture'
                    WHERE slug = $1`, [slug]);
          for (const html of [await render(ProgrammeStrip()), await render(EventPage(params(slug)))]) {
            assert.match(html, /31st Night Service/);
            assert.match(html, /JWPW\+398/);
            assert.doesNotMatch(html, /approved test fixture|unapproved guest fixture|draft-event-video|have not been supplied/i);
          }
        });

        await t.test("the Help Centre has its real tour and truthful assistant availability", async () => {
          const disabled = await render(HelpPage());
          assert.match(disabled, /Automated answers are not available here/);
          assert.match(disabled, /<video[^>]+>/);
          assert.match(disabled, /ocei-website-tutorial\.vtt/);
          assert.match(disabled, /Recorded on 13 December 2026/);
          assert.doesNotMatch(disabled, /Screenshot to follow|Planned:|Use the reset link|Type your question in the box|Choose whether it is public or portal-only/i);
          process.env.OECI_PUBLIC_ASSISTANT_ENABLED = "1";
          assert.match(await render(HelpPage()), /Automated answers are not available here/);
          process.env.OECI_ASSISTANT_PROVIDER = "cloudflare";
          process.env.OECI_AI_PROVIDER_TERMS_APPROVED = "1";
          process.env.OECI_FREE_TIER_CONFIRMED = "1";
          process.env.CLOUDFLARE_ACCOUNT_ID = "0123456789abcdef0123456789abcdef";
          process.env.CLOUDFLARE_API_TOKEN = "fixture-for-availability-test";
          const ready = await render(HelpPage());
          assert.match(ready, /Use the assistant button to ask about published church information/);
          assert.doesNotMatch(ready, /fixture-for-availability-test/);
          delete process.env.CLOUDFLARE_API_TOKEN;
          delete process.env.CLOUDFLARE_ACCOUNT_ID;
          delete process.env.OECI_FREE_TIER_CONFIRMED;
          delete process.env.OECI_AI_PROVIDER_TERMS_APPROVED;
          delete process.env.OECI_ASSISTANT_PROVIDER;
          delete process.env.OECI_PUBLIC_ASSISTANT_ENABLED;
        });

        await t.test("sample labels reach the Academy catalogue and direct lesson links without mislabelling other lessons", async () => {
          const samples = ["foundations-of-faith", "overcoming-by-the-word", "character-before-platform",
            "leadership-in-the-embassy", "prayer-that-avails", "stewardship-of-time"];
          for (const slug of samples) assert.equal(isSampleTeaching(slug), true, slug);
          await q(`INSERT INTO teachings (slug, title, body, series, is_published) VALUES
                   ('foundations-of-faith', 'Sample title fixture', 'Sample body fixture.', 'Foundation Series', true),
                   ('church-lesson-fixture', 'Church lesson fixture', 'Published lesson text.', 'Foundation Series', true)`);
          await q(`INSERT INTO quizzes (teaching_id, slug, title, is_published)
                   SELECT id, 'sample-quiz-fixture', 'Sample quiz fixture', true
                   FROM teachings WHERE slug = 'foundations-of-faith'`);
          await q(`INSERT INTO questions (quiz_id, prompt, type, options, correct, review_status)
                   SELECT id, 'Sample question', 'true_false', '[]'::jsonb, 'true'::jsonb, 'approved'
                   FROM quizzes WHERE slug = 'sample-quiz-fixture'`);
          const list = await render(AcademyPage());
          assert.match(list, /Sample teaching/);
          assert.match(list, /Church lesson fixture/);
          const sample = await render(TeachingPage(params("foundations-of-faith")));
          assert.match(sample, /not official\s+church teaching/i);
          assert.match(sample, /href="\/sermons"/);
          assert.match(sample, /Sample body fixture/);
          assert.match(sample, /Sample assessment/);
          assert.match(sample, /Sign in to take the assessment/);
          const other = await render(TeachingPage(params("church-lesson-fixture")));
          assert.match(other, /Published lesson text/);
          assert.doesNotMatch(other, /Sample teaching/);
        });

        await t.test("public homepage and leaderboard expose neither names nor scores even with a legacy public flag", async () => {
          const period = periodKey(new Date());
          await q(`INSERT INTO settings (key, value) VALUES ('privacy.publicByDefault', 'true'::jsonb)`);
          const members = await q<{ id: string }>(
            `INSERT INTO profiles (email, password_hash, full_name, display_name, status, leaderboard_consent)
             VALUES ('rank-fixture@example.test', 'unused', 'Fixture private full name', 'Fixture opted-in name', 'active', true),
                    ('rank-private-fixture@example.test', 'unused', 'Fixture withheld name', NULL, 'active', false)
             RETURNING id`,
          );
          await q(`INSERT INTO monthly_scores (period, profile_id, points, best_percent) VALUES
                   ($1, $2, 918273, 98), ($1, $3, 867531, 88)`, [period, members[0].id, members[1].id]);
          await q(`INSERT INTO recognition_cycles (period, status, announcement, approved_at, published_at)
                   VALUES ($1, 'published', 'Fixture cycle announcement includes member details.', now(), now())`, [period]);
          const ranking = await getLeaderboard(period);
          assert.equal(ranking[0]?.displayName, "Fixture opted-in name");
          assert.equal(ranking[1]?.displayName, "A member of the Embassy");
          assert.equal(ranking[1]?.profileId, null);
          assert.equal((await getLeaderboard(period, { viewerId: members[1].id }))[1]?.isYou, true);
          for (const html of [await render(HomePage()), await render(LeaderboardPage())]) {
            assert.doesNotMatch(html, /Fixture private full name|Fixture opted-in name|Fixture withheld name|918273|867531|Fixture cycle announcement|Awaiting confirmation/i);
            assert.match(html, /portal/);
          }
        });

        await t.test("both especially-private prayer values are limited in the staff view but visible to the requester", async () => {
          const requester = await q<{ id: string }>(
            `INSERT INTO profiles (email, password_hash, full_name) VALUES ('prayer-fixture@example.test', 'unused', 'Fixture Requester') RETURNING id`,
          );
          const actor = (role: Actor["role"]): Actor => ({
            id: requester[0].id, role, email: "prayer-fixture@example.test", fullName: "Fixture Requester",
            status: "active", permissions: permissionsForRole(role), mfaEnabled: true, leaderboardConsent: false,
          });
          await q(`INSERT INTO prayer_requests (profile_id, body, visibility) VALUES
                   ($1, 'Fixture private request', 'private'), ($1, 'Fixture head pastor request', 'head_pastor'),
                   (NULL, 'Fixture pastoral request', 'pastoral_team')`, [requester[0].id]);
          const view = async (role: Actor["role"]) => {
            const { clause, params } = visibilityFilter(actor(role));
            return (await q<{ body: string }>(`SELECT r.body FROM prayer_requests r WHERE ${clause} ORDER BY r.body`, params)).map(({ body }) => body);
          };
          assert.equal(canReadPrivatePrayer(null), false);
          assert.deepEqual(await view("pastoral_team"), ["Fixture pastoral request"]);
          assert.deepEqual(await view("super_admin"), ["Fixture head pastor request", "Fixture pastoral request", "Fixture private request"]);
          const own = await getMyPrayerRequests(requester[0].id);
          assert.equal(own.length, 2);
          assert.ok(own.every(({ visibility }) => normaliseVisibility(visibility) === "head_pastor"));
          assert.deepEqual(await getMyPrayerRequests("11111111-1111-4111-8111-111111111111"), []);
        });

        await t.test("prayer and privacy distinguish app access from wider assurances", async () => {
          const privacy = await render(PrivacyPage());
          const prayer = await render(PrayerPage());
          assert.match(privacy, /These controls govern access through the website/);
          assert.match(privacy, /protected Head Pastor account/);
          assert.match(privacy, /other signed-in\s+members/);
          assert.match(prayer, /protected Head Pastor account/);
          assert.match(prayer, /For sensitive matters, please call/);
          assert.ok(prayer.includes(`tel:${CHURCH.contact.phoneDial}`));
          assert.match(prayer, /name="visibility"/);
          assert.doesNotMatch(privacy + prayer, /immutable activity log|stored securely|only the pastoral team can read|confidential by default|shared privately with the prayer team/i);
        });
      } finally {
        await (await getDriver()).close();
      }
    });
  } finally {
    process.env = originalEnv;
    testDatabases.close();
  }
});
