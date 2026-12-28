/**
 * Who may see a visitor, and what must never leak.
 *
 * The register holds names, phone numbers, email addresses and private pastoral
 * notes. These are static guardrails over the source in the same style as
 * `layout.test.ts`: they cannot prove a request was refused, but they catch the
 * one mistake that matters — a screen or an action that forgets the permission,
 * a follow-up that ignores consent, or a log line that copies personal data.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

function source(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

const LIST = "src/app/admin/visitors/page.tsx";
const DETAIL = "src/app/admin/visitors/[id]/page.tsx";
const ACTIONS = "src/lib/actions/ops.ts";
const SCHEMA = "src/lib/db/schema.ts";
const NAV = "src/app/admin/layout.tsx";
const RBAC = "src/lib/rbac.ts";

/** The text of one exported action, from its signature to the next export. */
function actionBody(name: string): string {
  const text = source(ACTIONS);
  const start = text.indexOf(`export async function ${name}(`);
  assert.notEqual(start, -1, `${name} is missing`);
  const next = text.indexOf("\nexport async function", start + 10);
  return text.slice(start, next === -1 ? undefined : next);
}

const VISITOR_ACTIONS = [
  "recordVisitor",
  "recordVisitorVisit",
  "scheduleVisitorFollowUp",
  "recordVisitorFollowUpOutcome",
  "assignVisitorFollowUp",
  "updateVisitorFollowUp",
];

test("the register and every visitor card require the visitor permission on the server", () => {
  for (const path of [LIST, DETAIL]) {
    assert.match(source(path), /await requireAdmin\("visitors\.manage"\)/, `${path} does not require visitors.manage`);
  }
});

test("a card that does not exist, or is not an id, is a 404 rather than an error page", () => {
  const detail = source(DETAIL);
  assert.match(detail, /notFound\(\)/);
  assert.match(detail, /UUID\.test\(id\)/, "the id is checked before it reaches the query");
});

test("every visitor action re-checks the permission where the write happens", () => {
  for (const name of VISITOR_ACTIONS) {
    assert.match(actionBody(name), /guard\("visitors\.manage"\)/, `${name} does not guard visitors.manage`);
  }
});

test("a follow-up cannot be scheduled for a visitor who did not consent", () => {
  const body = actionBody("scheduleVisitorFollowUp");
  const consentCheck = body.indexOf("consent_follow_up");
  const write = body.indexOf("createFollowUp(");
  assert.notEqual(consentCheck, -1, "consent is not read");
  assert.notEqual(write, -1);
  assert.ok(consentCheck < write, "consent must be checked before anything is scheduled");
  assert.match(body, /did not agree to be contacted/);
});

test("a visit cannot be dated before the first visit", () => {
  const body = actionBody("recordVisitorVisit");
  assert.match(body, /first_visit_on/);
  assert.match(body, /input\.visitedOn < visitor\.first_visit_on/);
});

test("the activity log never carries a visitor's name, phone, email or note", () => {
  for (const name of VISITOR_ACTIONS) {
    const body = actionBody(name);
    const summaries = [...body.matchAll(/summary:\s*(`[^`]*`|"[^"]*")/g)].map((match) => match[1]);
    for (const summary of summaries) {
      assert.doesNotMatch(
        summary,
        /\$\{(input|visitor|followUp)\.(fullName|phone|email|note|outcome)/,
        `${name} writes personal data into the activity log: ${summary}`,
      );
    }
  }
});

test("the permission is declared as sensitive, so access can be governed", () => {
  const rbac = source(RBAC);
  assert.match(rbac, /key: "visitors\.manage"/);
  assert.match(rbac, /sensitive: true/);
});

test("the admin navigation only shows the register to roles that hold the permission", () => {
  const nav = source(NAV);
  const start = nav.indexOf('href: "/admin/visitors"');
  assert.notEqual(start, -1);
  assert.ok(
    nav.lastIndexOf('can(actor, "visitors.manage")', start) > start - 140,
    "the visitors nav item must sit behind can(actor, \"visitors.manage\")",
  );
});

test("the new visitor tables live in migration 012, with RLS, revoked from the client roles", () => {
  const schema = source(SCHEMA);
  const start = schema.indexOf("const OPERATIONS");
  const end = schema.indexOf("export const PASTOR_BIOGRAPHY");
  const operations = schema.slice(start, end);

  for (const table of ["visitor_records", "visitor_visits", "visitor_follow_ups"]) {
    assert.match(operations, new RegExp(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`), `${table} has no RLS`);
    assert.match(operations, new RegExp(`REVOKE ALL ON[\\s\\S]{0,300}${table}`), `${table} is not revoked from anon/authenticated`);
  }
  assert.match(operations, /FROM anon, authenticated/);
  assert.match(operations, /visitor_visits_once_per_day UNIQUE \(visitor_id, visited_on\)/);
  assert.match(operations, /visitor_follow_ups_status CHECK \(status IN \('pending', 'contacted', 'completed'\)\)/);
  assert.match(operations, /visitor_records_contact_preference/);
});

test("014 stays last in the lockdown sense, and every later migration closes its own tables", () => {
  /* 014 is still the whole-schema lockdown; later migrations come after it only
     because they were written later. 015, 016, 018 and 020 create tables and each
     one enables RLS and revokes the client roles on what it creates, so nothing is
     born reachable. 017 and 019 create no table at all — they alter existing tables
     already closed by 014. The visitor tables stay in 012, before the lockdown. */
  const schema = source(SCHEMA);
  const names = [...schema.matchAll(/\{ name: "(\d{3}_[a-z0-9_]+)"/g)].map((match) => match[1]);
  const operations = names.indexOf("012_church_operations");
  const lockdown = names.indexOf("014_client_role_lockdown");
  assert.ok(operations >= 0 && lockdown > operations, "014 must follow the church-operations step");
  assert.ok(names.indexOf("015_programme_promotion_audio") > lockdown);
  assert.equal(names.at(-1), "020_media_promotions");

  // 015 and 016 each close what they create.
  const fifteen = schema.slice(schema.indexOf("const PROGRAMME_PROMOTION_AUDIO"), schema.indexOf("const ACADEMY_AI_AND_BEST_SCORES"));
  assert.match(fifteen, /ALTER TABLE audio_recordings ENABLE ROW LEVEL SECURITY/);
  assert.match(fifteen, /REVOKE ALL ON[\s\S]{0,400}audio_recordings/);

  const sixteen = schema.slice(schema.indexOf("const ACADEMY_AI_AND_BEST_SCORES"), schema.indexOf("const PAYMENTS_GOOGLE_AUTH_PASSWORD_RESET"));
  assert.match(sixteen, /ALTER TABLE quiz_best_scores ENABLE ROW LEVEL SECURITY/);
  assert.match(sixteen, /REVOKE ALL ON[\s\S]{0,400}quiz_best_scores/);

  const eighteen = schema.slice(
    schema.indexOf("const PAYMENTS_GOOGLE_AUTH_PASSWORD_RESET"),
    schema.indexOf("const SERVICE_AND_VISITOR_INTEGRATION"),
  );
  for (const table of [
    "giving_categories", "payment_transactions", "payment_webhook_events",
    "external_identities", "oauth_transactions", "password_reset_tokens", "mfa_pending_logins",
  ]) {
    assert.match(eighteen, new RegExp(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`));
    assert.match(eighteen, new RegExp(`REVOKE ALL ON[\\s\\S]{0,500}${table}`));
  }

  const twenty = schema.slice(schema.indexOf("const MEDIA_PROMOTIONS"));
  for (const table of ["promotion_campaigns", "promotion_placements"]) {
    assert.match(twenty, new RegExp(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`));
    assert.match(twenty, new RegExp(`REVOKE ALL ON[\\s\\S]{0,400}${table}`));
  }
});

test("the detail screen never renders visitor data as HTML", () => {
  assert.doesNotMatch(source(DETAIL), /dangerouslySetInnerHTML/);
  assert.doesNotMatch(source(LIST), /dangerouslySetInnerHTML/);
});
