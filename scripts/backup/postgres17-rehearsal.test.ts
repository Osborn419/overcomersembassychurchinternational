/** Guards only. This does not execute a rehearsal and is not PostgreSQL 17 evidence. */
import { test } from "node:test";
import { existsSync as existsSyncForTest } from "node:fs";
import assert from "node:assert/strict";
import {
  BASELINE_MIGRATIONS, PENDING_MIGRATIONS, assertLedger, assertRehearsalConnection,
  assertReleaseCheck, assertServerVersion, assertToolVersion, databaseNames, quoteIdentifier,
  runId, selectBaseline,
} from "./postgres17-rehearsal";

const CA = "-----BEGIN CERTIFICATE-----\ntest\n-----END CERTIFICATE-----";
const ok = `postgresql://postgres@127.0.0.1:5432/postgres?sslmode=verify-full`;

test("a loopback admin connection on the test cluster is accepted", () => {
  const connection = assertRehearsalConnection(ok, CA);
  assert.equal(connection.host, "127.0.0.1");
  assert.equal(connection.port, 5432);
});

test("remote, hosted, pooler and Supabase URLs are refused", () => {
  for (const url of [
    "postgresql://postgres@db.example.com:5432/postgres",
    "postgresql://postgres@aws-0-eu-west-1.pooler.supabase.com:5432/postgres",
    "postgresql://postgres@127.0.0.1:5432/postgres?sslmode=disable",
    "postgresql://postgres:pw@127.0.0.1:5432/postgres",
    "postgresql://someone@127.0.0.1:5432/postgres",
    "postgresql://postgres@127.0.0.1:6543/postgres",
  ]) {
    assert.throws(() => assertRehearsalConnection(url, CA), /refus|only|must|cannot/i, url);
  }
  assert.throws(() => assertRehearsalConnection(undefined, CA), /required/);
  assert.throws(() => assertRehearsalConnection(ok, undefined), /required/);
});

test("server and client major versions must be 17", () => {
  assert.equal(assertServerVersion("17.2"), 17);
  assert.throws(() => assertServerVersion("16.4"), /not 17/);
  assert.equal(assertToolVersion("pg_dump", "pg_dump (PostgreSQL) 17.2"), 17);
  assert.throws(() => assertToolVersion("pg_restore", "pg_restore (PostgreSQL) 15.8"), /not 17/);
});

test("the baseline is exactly the nine migrations, in canonical order", () => {
  const baseline = selectBaseline();
  assert.deepEqual(baseline.map((m) => m.name.replace(/\.sql$/, "")), [...BASELINE_MIGRATIONS]);
  assert.equal(baseline.length, 9);
  for (const pending of PENDING_MIGRATIONS) {
    assert.equal(baseline.some((m) => m.name.startsWith(pending)), false, `${pending} must not be applied`);
  }
  assert.ok(baseline.every((m) => m.sql.length > 0), "the SQL comes from the real definitions");
});

test("the ledger must hold exactly those nine", () => {
  assert.doesNotThrow(() => assertLedger([...BASELINE_MIGRATIONS]));
  assert.throws(() => assertLedger([...BASELINE_MIGRATIONS, "010_message_delivery"]), /nine baseline/);
  assert.throws(() => assertLedger([...BASELINE_MIGRATIONS].slice(1)), /nine baseline/);
});

test("the release check must report exactly the pending migrations", () => {
  assert.doesNotThrow(() => assertReleaseCheck([...PENDING_MIGRATIONS]));
  assert.throws(() => assertReleaseCheck(["010_message_delivery"]), /exactly/);
});

test("generated identifiers are safe, unique and within the limit", () => {
  const names = databaseNames(runId("Run-2026/12/03 10:00"));
  assert.match(names.source, /^oeci_src_[a-z0-9]{1,12}$/);
  assert.match(names.verify, /^oeci_verify_[a-z0-9]{1,12}$/);
  assert.ok(names.source.length <= 63 && names.verify.length <= 63);
  assert.throws(() => databaseNames("Bad-Id"), /safe/);
  assert.throws(() => quoteIdentifier('x"; DROP DATABASE postgres; --'), /suspicious/);
});

/* ---- Milestone 2C A+B: roles and privileges ---- */
import { ROLE_ATTRIBUTES, createRoleSql, ownedRoles, planRoles, privilegeStatements, roleMismatches } from "./postgres17-rehearsal";

const good = (rolname: string) => ({
  rolname, rolsuper: false, rolcanlogin: false, rolinherit: false, rolcreatedb: false,
  rolcreaterole: false, rolreplication: false, rolbypassrls: rolname === "service_role", has_password: false,
});

test("correct role attributes are accepted", () => {
  for (const name of ["anon", "authenticated", "service_role"]) {
    assert.deepEqual(roleMismatches(good(name)), [], name);
  }
});

test("incorrect pre-existing role attributes are refused, not fixed", () => {
  const bad = { ...good("service_role"), rolbypassrls: false };
  assert.throws(() => planRoles([bad]), /does not match.*rolbypassrls/);
  const login = { ...good("anon"), rolcanlogin: true };
  assert.throws(() => planRoles([login]), /rolcanlogin/);
  const withPassword = { ...good("authenticated"), has_password: true };
  assert.throws(() => planRoles([withPassword]), /password/);
  const superuser = { ...good("anon"), rolsuper: true };
  assert.throws(() => planRoles([superuser]), /rolsuper/);
});

test("a matching existing role is reused and never created or owned", () => {
  const plan = planRoles([good("anon"), good("authenticated")]);
  assert.deepEqual(plan.reuse, ["anon", "authenticated"]);
  assert.deepEqual(plan.create, ["service_role"]);
  assert.deepEqual(ownedRoles(plan), ["service_role"], "only the newly created role is owned by this run");
});

test("CREATE ROLE carries the exact attributes and no password", () => {
  assert.equal(
    createRoleSql("service_role"),
    'CREATE ROLE "service_role" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS',
  );
  assert.match(createRoleSql("anon"), /NOBYPASSRLS$/);
  assert.equal(ROLE_ATTRIBUTES.service_role.bypassrls, true);
});

test("grants and default privileges target the migration owner and keep the broad exposure", () => {
  const statements = privilegeStatements("postgres");
  assert.ok(statements.some((s) => /GRANT USAGE, CREATE ON SCHEMA public TO anon, authenticated, service_role/.test(s)));
  assert.ok(statements.some((s) => /ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO anon/.test(s)));
  assert.ok(statements.some((s) => /ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO authenticated/.test(s)));
  for (const grantee of ["anon", "authenticated", "service_role"]) {
    assert.ok(statements.some((s) => s.includes(`ON ALL TABLES IN SCHEMA public TO ${grantee}`)), `${grantee} table exposure`);
  }
  assert.equal(statements.some((s) => /REVOKE/.test(s)), false, "nothing narrows access before migration 014");
});

/* ---- Milestone 2C-C: ledger and atomicity ---- */
import { LEDGER_DDL, migrationCommand, parseLedger, parseReleaseCheck } from "./postgres17-rehearsal";
import { MIGRATIONS } from "@/lib/db/schema";

test("the ledger is created outside any migration transaction", () => {
  assert.match(LEDGER_DDL, /CREATE TABLE IF NOT EXISTS public\.schema_migrations/);
  assert.match(LEDGER_DDL, /name text PRIMARY KEY/);
  assert.match(LEDGER_DDL, /applied_at timestamptz NOT NULL DEFAULT now\(\)/);
  assert.equal(/-1/.test(LEDGER_DDL), false);
});

test("each migration command carries the SQL and its ledger insert under -1", () => {
  const baseline = selectBaseline();
  const applied: string[] = [];
  for (const migration of baseline) {
    const command = migrationCommand(migration, applied);
    assert.ok(command.args.includes("-1"), "-1 is required for a single transaction");
    assert.equal(command.args.at(-1), command.sql);
    assert.ok(command.sql.includes(migration.sql.trimEnd().slice(0, 80)), "the imported SQL is in the batch");
    assert.ok(command.sql.includes(`INSERT INTO public.schema_migrations (name) VALUES ('${migration.name.replace(/\.sql$/, "")}')`));
    assert.equal((command.sql.match(/INSERT INTO public\.schema_migrations/g) ?? []).length, 1, "exactly one ledger row");
    applied.push(migration.name.replace(/\.sql$/, ""));
  }
  assert.deepEqual(applied, [...BASELINE_MIGRATIONS]);
});

test("pending migrations and re-application are refused", () => {
  const all = selectBaseline();
  const pending = MIGRATIONS.find((m) => m.name.startsWith("010_message_delivery"))!;
  assert.throws(() => migrationCommand(pending, []), /pending migration/);
  assert.throws(() => migrationCommand(all[0], ["002_core"]), /twice/);
  const late = MIGRATIONS.find((m) => m.name.startsWith("014_client_role_lockdown"))!;
  assert.throws(() => migrationCommand(late, []), /pending migration/);
});

test("the ledger parser accepts exactly nine and rejects missing, extra and duplicates", () => {
  assert.deepEqual(parseLedger(`${[...BASELINE_MIGRATIONS].join("\n")}\n\n`).length, 9);
  assert.throws(() => assertLedger(parseLedger([...BASELINE_MIGRATIONS].slice(0, 8).join("\n"))), /nine baseline/);
  assert.throws(() => assertLedger(parseLedger([...BASELINE_MIGRATIONS, "014_client_role_lockdown"].join("\n"))), /nine baseline/);
  assert.throws(() => assertLedger(parseLedger([...BASELINE_MIGRATIONS, "002_core"].join("\n"))), /nine baseline/);
});

const REAL_OUTPUT = [
  "OECI release check",
  "ledger:   9 migration(s) recorded",
  "pending:  010_message_delivery, 012_church_operations, 013_pastor_biography, 014_client_role_lockdown, 015_programme_promotion_audio, 016_academy_ai_and_best_scores, 017_announcement_revision, 018_payments_google_auth_password_reset, 019_service_and_visitor_integration, 020_media_promotions",
  "",
].join("\n");

test("the release-check parser accepts the real db:release-check output", () => {
  const parsed = parseReleaseCheck(REAL_OUTPUT);
  assert.equal(parsed.recorded, 9);
  assert.deepEqual(parsed.pending, [...PENDING_MIGRATIONS], "inline comma-separated names are parsed in order");
});

test("an eight or ten recorded count is refused", () => {
  assert.throws(() => parseReleaseCheck(REAL_OUTPUT.replace("9 migration(s)", "8 migration(s)")), /expected 9/);
  assert.throws(() => parseReleaseCheck(REAL_OUTPUT.replace("9 migration(s)", "10 migration(s)")), /expected 9/);
});

test("missing ledger or pending lines are refused", () => {
  assert.throws(() => parseReleaseCheck("pending:  010_message_delivery"), /ledger line/);
  assert.throws(() => parseReleaseCheck("ledger:   9 migration(s) recorded"), /pending line/);
  assert.throws(() => parseReleaseCheck("ledger:   9 migration(s) recorded\npending:   none"), /no pending/);
});

test("unexpected, duplicate and malformed pending names are refused", () => {
  assert.throws(
    () => parseReleaseCheck(REAL_OUTPUT.replace("014_client_role_lockdown", "014_client_role_lockdown, 016_example")),
    /exactly/,
    "an unexpected migration is not filtered away",
  );
  assert.throws(
    () => parseReleaseCheck(REAL_OUTPUT.replace("012_church_operations", "012_church_operations, 012_church_operations")),
    /duplicate/,
  );
  assert.throws(
    () => parseReleaseCheck(REAL_OUTPUT.replace("012_church_operations", "not a migration")),
    /malformed|exactly/,
  );
});

/* ---- Milestone 2C D+H: fixtures and cleanup ownership ---- */
import {
  CONTACT_MESSAGE_ID, RunResources, TABLE_COLUMNS, TESTIMONY_ID, assertAbsentColumns,
  assertFixtureRows, assertTablesPresent, cleanupFailure, cleanupResources, fixtureStatements, tempWorkDir,
} from "./postgres17-rehearsal";

test("the contact_messages fixture uses only baseline columns", () => {
  const sql = fixtureStatements()[0];
  assert.match(sql, /INSERT INTO public\.contact_messages \(id, full_name, email, subject, message\)/);
  for (const forbidden of ["reference", "category", "assigned_to"]) assert.equal(sql.includes(forbidden), false);
  assert.match(sql, /@example\.invalid/);
  assert.ok(sql.includes(CONTACT_MESSAGE_ID));
});

test("the testimonies fixture uses only baseline columns and stays unpublished", () => {
  const sql = fixtureStatements()[1];
  assert.match(sql, /INSERT INTO public\.testimonies \(id, member_name, title, body, consent_given, is_published\)/);
  for (const forbidden of ["author_name", "status"]) assert.equal(sql.includes(forbidden), false);
  assert.match(sql, /false\)$/, "seeded unpublished");
  assert.ok(sql.includes(TESTIMONY_ID));
});

test("pre-010 and pre-012 columns are asserted absent, and a missing table is not a pass", () => {
  assert.doesNotThrow(() => assertAbsentColumns({ contact_messages: ["id", "email", "status"], testimonies: ["id", "body", "is_published"] }));
  assert.throws(() => assertAbsentColumns({ contact_messages: ["id", "reference"], testimonies: [] }), /contact_messages\.reference/);
  assert.throws(() => assertAbsentColumns({ contact_messages: [], testimonies: ["author_name"] }), /testimonies\.author_name/);
  assert.throws(() => assertAbsentColumns({ contact_messages: [] }), /no testimonies table/);
  assert.throws(() => assertTablesPresent([]), /no contact_messages table/);
  assert.deepEqual(Object.keys(TABLE_COLUMNS), ["contact_messages", "testimonies"]);
});

test("fixture row verification detects missing and duplicate rows", () => {
  assert.doesNotThrow(() => assertFixtureRows(`${CONTACT_MESSAGE_ID}\n`, CONTACT_MESSAGE_ID, "contact_messages"));
  assert.throws(() => assertFixtureRows("", CONTACT_MESSAGE_ID, "contact_messages"), /missing/);
  assert.throws(() => assertFixtureRows(`${CONTACT_MESSAGE_ID}\n${CONTACT_MESSAGE_ID}\n`, CONTACT_MESSAGE_ID, "contact_messages"), /2 times/);
});

test("cleanup drops only this run's resources, databases before roles", async () => {
  const resources = new RunResources();
  resources.databaseCreated("oeci_src_abc");
  resources.databaseCreated("oeci_verify_abc");
  resources.roleCreated("service_role");
  resources.directoryCreated("/tmp/oeci-rehearsal-abc");
  const order: string[] = [];

  const result = await cleanupResources(resources,
    async (name) => { order.push(`db:${name}`); return true; },
    async (name) => { order.push(`role:${name}`); return true; },
    () => { order.push("dir"); return true; });

  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.droppedDatabases, ["oeci_verify_abc", "oeci_src_abc"]);
  assert.deepEqual(result.droppedRoles, ["service_role"]);
  assert.deepEqual(order, ["db:oeci_verify_abc", "db:oeci_src_abc", "role:service_role", "dir"]);
});

test("a failed database drop fails cleanup and skips role deletion", async () => {
  const resources = new RunResources();
  resources.databaseCreated("oeci_src_abc");
  resources.roleCreated("service_role");
  const result = await cleanupResources(resources,
    async () => false,
    async () => { throw new Error("should not be called"); },
    () => true);
  assert.ok(result.errors.length >= 1);
  assert.deepEqual(result.droppedRoles, []);
  assert.match(result.errors.map((e) => e.message).join(" "), /could not be dropped/);
  assert.match(result.errors.map((e) => e.message).join(" "), /left in place/);
});

test("a reused pre-existing role is never owned by the run", () => {
  const plan = planRoles([{ rolname: "anon", rolsuper: false, rolcanlogin: false, rolinherit: false,
    rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false, has_password: false }]);
  const resources = new RunResources();
  for (const name of ownedRoles(plan)) resources.roleCreated(name);
  assert.equal(resources.roles.includes("anon"), false);
  assert.deepEqual(resources.roles, ["authenticated", "service_role"]);
});

test("cleanup failures can never be reported as success and preserve the primary error", async () => {
  const resources = new RunResources();
  resources.databaseCreated("oeci_src_abc");
  const result = await cleanupResources(resources, async () => false, async () => true, () => true);
  const primary = new Error("migration 005 failed");
  const combined = cleanupFailure(result, primary);
  assert.ok(combined instanceof AggregateError);
  assert.match(combined.message, /cleanup step/);
  assert.ok((combined as AggregateError).errors.some((e) => String(e).includes("migration 005 failed")));
  assert.match(String(cleanupFailure(result)), /could not be dropped/);
});

test("an existing temporary directory is refused instead of reused", () => {
  const first = tempWorkDir(`t${Date.now() % 100000}`);
  assert.ok(existsSyncForTest(first));
  assert.throws(() => tempWorkDir(first.split("oeci-rehearsal-")[1]), /already exists/);
});

/* ---- Milestone 2C-D+H.1: execution order ---- */
test("the harness orders migrations, ledger, fixtures, release check, round trip, cleanup", async () => {
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("./postgres17-rehearsal.ts", import.meta.url), "utf8");
  const at = (needle: string) => {
    const index = source.indexOf(needle);
    assert.ok(index > 0, `${needle} must exist`);
    return index;
  };
  const baseline = at('stage("baseline"');
  const ledger = at('stage("ledger"');
  const fixtures = at('stage("fixtures"');
  const release = at('stage("release check"');
  const roundTrip = at('stage("round trip"');
  const cleanup = at("await cleanupResources(");
  assert.ok(baseline < ledger && ledger < fixtures && fixtures < release && release < roundTrip && roundTrip < cleanup,
    "the orchestration order is migrations, ledger, fixtures, release check, round trip, cleanup");
  const fixtureInsert = source.indexOf("fixtureStatements()", source.indexOf("stage(\"fixtures\""));
  const migrationLoop = source.indexOf("for (const migration of baseline)");
  assert.ok(migrationLoop < fixtureInsert, "no fixture insert may precede the nine migrations");
  assert.equal(source.includes("void tables"), false, "the table query result is used, not discarded");
});
