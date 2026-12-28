/** The public read model and admin write path must preserve long messages verbatim. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { testDatabases } from "./media/test-pglite";
import { getDriver, q } from "./db";
import { migrateExplicitly } from "./db/migrate";
import { getAnnouncements } from "./content";
import { approveCycle, publishCycle } from "./academy/recognition";
import { permissionsForRole, type Actor } from "./rbac";

const title = "A complete announcement for the whole Embassy family";
const body = `We welcome everyone to our fellowship gathering this Sunday at 7:20 in the morning.
Please bring your Bible, a notebook and a willing heart as we worship together.
Families with children should come to the children's ministry entrance on arrival.
Guests can ask any member of the welcome team for directions and assistance.
After the service we will share tea and refreshments in the church fellowship hall.
https://overcomersembassy.org/announcements/fellowship-gathering-arrangements-for-families-children-guests-and-visitors
Closing blessing: Grace and peace to you and your household. We look forward to worshipping with you.`;
const publishAt = new Date(Date.now() - 60_000).toISOString();
const futureAt = new Date(Date.now() + 3_600_000).toISOString();
const expiredAt = new Date(Date.now() - 60_000).toISOString();

const ready = testDatabases.using("announcements", async () => {
  await migrateExplicitly();
  const columns = await q<{ column_name: string; data_type: string; character_maximum_length: number | null }>(
    `SELECT column_name, data_type, character_maximum_length FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'announcements' AND column_name IN ('title', 'body')`,
  );
  assert.deepEqual(columns.map((column) => column.column_name).sort(), ["body", "title"]);
  assert.ok(columns.every((column) => column.data_type === "text" && column.character_maximum_length === null));
  await q(
    `INSERT INTO announcements (id, title, body, importance, category, audience, is_published, publish_at, expires_at)
     VALUES
       ('00000000-0000-4000-8000-000000000001', $1, $2, 'high', 'welcome', 'public', true, $3, NULL),
       ('00000000-0000-4000-8000-000000000002', 'Unpublished fixture', 'This must never be public.', 'high', 'welcome', 'public', false, NULL, NULL),
       ('00000000-0000-4000-8000-000000000003', 'Future fixture', 'This is scheduled later.', 'high', 'welcome', 'public', true, $4, NULL),
       ('00000000-0000-4000-8000-000000000004', 'Expired fixture', 'This has already expired.', 'high', 'welcome', 'public', true, $3, $5),
       ('00000000-0000-4000-8000-000000000005', 'Portal-only notice', 'This is an active member notice.', 'high', 'general', 'members', true, $3, NULL),
       ('00000000-0000-4000-8000-000000000006', 'Legacy recognition', 'Contains a name and score from an approved cycle.', 'high', 'recognition', 'public', true, $3, NULL)`,
    [title, body, publishAt, futureAt, expiredAt],
  );
});

after(async () => {
  await ready;
  await (await getDriver()).close();
  testDatabases.close();
});

test("published announcement retrieval preserves the complete title, body, line breaks and publication time", async () => {
  await ready;
  const announcements = await getAnnouncements(5);
  assert.equal(announcements.length, 1);
  assert.equal(announcements[0]!.title, title);
  assert.equal(announcements[0]!.body, body);
  assert.equal(announcements[0]!.publishAt, publishAt);
  assert.equal(announcements[0]!.importance, "high");
});

/**
 * The pop-up remembers dismissals per announcement *and* per revision, so the
 * read model has to carry the revision. A pre-revision row must read as 0 — that
 * is what makes an existing announcement behave exactly as before.
 */
test("the public read model carries the announcement revision", async () => {
  await ready;
  const announcements = await getAnnouncements(5);
  assert.equal(typeof announcements[0]!.revision, "number");
  assert.equal(announcements[0]!.revision, 0, "an existing row is revision 0");
});

test("member and legacy recognition notices never enter the public read model", async () => {
  await ready;
  assert.deepEqual((await getAnnouncements(10, "members")).map((entry) => entry.title).sort(),
    ["Legacy recognition", "Portal-only notice", title].sort());
  assert.deepEqual((await getAnnouncements(10)).map((entry) => entry.title), [title]);
});

test("approved recognition creates a portal notice and still issues a certificate", async () => {
  await ready;
  const [owner, member] = await q<{ id: string; email: string }>(
    `INSERT INTO profiles (email, full_name, password_hash, role, status, leaderboard_consent) VALUES
      ('owner@example.test', 'Fixture Owner', 'unused', 'super_admin', 'active', false),
      ('member@example.test', 'Fixture Winner', 'unused', 'member', 'active', true)
      RETURNING id, email`,
  );
  const actor: Actor = {
    id: owner.id, email: owner.email, fullName: "Fixture Owner", role: "super_admin", status: "active",
    leaderboardConsent: false, mfaEnabled: true, permissions: permissionsForRole("super_admin"),
  };
  const period = "2026-12";
  await q(`INSERT INTO recognition_cycles (period, status, winners) VALUES ($1, 'pending_approval', $2)`, [period, {
    winners: [{ rank: 1, profileId: member.id, displayName: "Fixture Winner", points: 120, quizzesCompleted: 1, consent: true }],
    snapshotAt: publishAt,
  }]);
  const announcement = "Fixture Winner placed first with 120 points.";
  await assert.rejects(publishCycle(actor, period, announcement), /must be approved/);
  await approveCycle(actor, period);
  assert.equal((await publishCycle(actor, period, announcement)).status, "published");
  assert.ok((await getAnnouncements(10, "members")).some((entry) => entry.body === announcement));
  assert.ok(!(await getAnnouncements(10)).some((entry) => entry.body === announcement));
  assert.equal((await q(`SELECT certificate_no FROM achievements WHERE profile_id = $1`, [member.id])).length, 1);
});

test("the administration form and action have no maximum-length restriction or content slicing", () => {
  const form = readFileSync(new URL("../components/admin/content-forms.tsx", import.meta.url), "utf8");
  const messageField = form.slice(form.indexOf('name="body"'), form.indexOf('<div className="grid gap-4 sm:grid-cols-3">', form.indexOf('name="body"')));
  assert.match(messageField, /type="textarea"/);
  assert.doesNotMatch(messageField, /maxLength|maxlength|\.slice\(|\.substring\(/);
  const action = readFileSync(new URL("./actions/admin-extras.ts", import.meta.url), "utf8");
  const save = action.slice(action.indexOf("export async function saveAnnouncement"), action.indexOf("export async function deleteAnnouncement"));
  assert.match(save, /guard\("announcements\.manage"\)/);
  assert.match(save, /\[id, title, body, importance, category, audience, publish\]/);
  assert.match(save, /\[title, body, importance, category, audience, publish, actor\.id\]/);
  assert.doesNotMatch(save, /\b(?:title|body)\s*\.\s*(?:slice|substring|substr)\(/);
  assert.doesNotMatch(save, /max(?:Length)?\s*[:(]/);
});
