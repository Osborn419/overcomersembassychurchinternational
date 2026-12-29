/**
 * The release check has to be right about the real database, because it is the
 * thing standing between the operator and a migration that fails halfway, or a
 * release that quietly leaves the schema different from what the migrations say.
 *
 * These tests build the production state by applying the real migration SQL up to
 * `011_programme_confirmation`, then ask the check what it would do. Each case then
 * introduces exactly one condition and asserts that the check catches it, and that it
 * does not invent blockers where a migration repairs the condition itself.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "@/lib/db/schema";
import {
  PRODUCTION_LEDGER,
  RELEASE_MIGRATIONS,
  TESTIMONY_STATUSES,
  releaseCheck,
  testimonyStatusDefinitionMatches,
  type ReleaseQuery,
} from "@/lib/db/release-check";

const PRODUCTION_SHAPE = PRODUCTION_LEDGER;

async function queryOn(pg: PGlite): Promise<ReleaseQuery> {
  return async <T extends Record<string, unknown>>(sql: string, params?: unknown[]) => {
    const result = await pg.query<T>(sql, params as never);
    return result.rows;
  };
}

function migrationNamed(name: string) {
  const migration = MIGRATIONS.find((candidate) => candidate.name === name);
  assert.ok(migration, `${name} must exist in MIGRATIONS`);
  return migration;
}

/** Apply one migration exactly as the runner does: its SQL, then its ledger row. */
async function applyMigration(pg: PGlite, name: string): Promise<void> {
  await pg.exec(migrationNamed(name).sql);
  await pg.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
}

/** Apply the migrations production has, in order, without the runner. */
async function openProductionShape(): Promise<PGlite> {
  const pg = await PGlite.create();
  await pg.exec(
    "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;",
  );
  /*
   * Supabase's default privileges, applied before any table exists: this is what
   * makes the tables from 002-009 readable by the client roles in production, and
   * therefore what makes the exposure measurable here.
   */
  await pg.exec(
    "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;",
  );
  for (const name of PRODUCTION_SHAPE) {
    await applyMigration(pg, name);
  }
  return pg;
}

function codes(report: { findings: { code: string }[] }): string[] {
  return report.findings.map((finding) => finding.code);
}

function blockers(report: { findings: { severity: string; code: string }[] }): string[] {
  return report.findings.filter((finding) => finding.severity === "blocker").map((f) => f.code);
}

/* ------------------------------------------------------------------ pure rules */

test("the release set is exactly the inventory minus production's ledger, in order", () => {
  const inventory = MIGRATIONS.map((migration) => migration.name);
  const release = inventory.filter((name) => !PRODUCTION_LEDGER.includes(name));
  assert.deepEqual(RELEASE_MIGRATIONS, release);
  assert.equal(RELEASE_MIGRATIONS.length, 10, "ten migrations are pending in this release");
  assert.deepEqual(RELEASE_MIGRATIONS, [
    "010_message_delivery",
    "012_church_operations",
    "013_pastor_biography",
    "014_client_role_lockdown",
    "015_programme_promotion_audio",
    "016_academy_ai_and_best_scores",
    "017_announcement_revision",
    "018_payments_google_auth_password_reset",
    "019_service_and_visitor_integration",
    "020_media_promotions",
  ]);
  assert.equal(PRODUCTION_LEDGER.length, 9, "production records nine migrations");
});

test("a status constraint is accepted only when it enforces exactly the five statuses", () => {
  // The shape PostgreSQL prints for 012's constraint, as read back from a real database.
  const correct =
    "CHECK ((status = ANY (ARRAY['submitted'::text, 'approved'::text, 'published'::text, 'private'::text, 'rejected'::text])))";
  assert.equal(testimonyStatusDefinitionMatches(correct), true);

  assert.equal(testimonyStatusDefinitionMatches("CHECK (true)"), false, "a permissive check is a conflict");
  assert.equal(
    testimonyStatusDefinitionMatches(
      "CHECK ((status = ANY (ARRAY['submitted'::text, 'approved'::text, 'published'::text, 'private'::text])))",
    ),
    false,
    "a missing status is a conflict",
  );
  assert.equal(
    testimonyStatusDefinitionMatches(
      "CHECK ((status <> ALL (ARRAY['submitted'::text, 'approved'::text, 'published'::text, 'private'::text, 'rejected'::text])))",
    ),
    false,
    "a negated list is a conflict",
  );
  assert.equal(TESTIMONY_STATUSES.length, 5);
});

/* ------------------------------------------------------------- production state */

test("a production-shaped database is a GO, with the exposure reported", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "GO");
  assert.deepEqual(report.pending, RELEASE_MIGRATIONS);
  assert.equal(report.ledger.length, 9);
  assert.equal(report.roles.length, 3, "the Supabase roles are present");
  assert.ok(report.exposedTables > 0, "before 014 the client roles can still read tables");
  assert.ok(codes(report).includes("client-roles-exposed"), "the exposure is reported");
  assert.deepEqual(blockers(report), []);
});

/* ----------------------------------------------------------- null author names */

test("null testimony authors are reported as backfilled, not as a blocker", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  // A partially applied database where author_name exists but is still empty.
  await pg.exec("ALTER TABLE testimonies ADD COLUMN author_name text");
  await pg.exec(
    "INSERT INTO testimonies (title, body, member_name) VALUES ('synthetic', 'synthetic', NULL)",
  );

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "GO");
  const info = report.findings.find((finding) => finding.code === "testimonies-author-backfill");
  assert.ok(info, "the null author is reported");
  assert.equal(info.severity, "info");
});

test("migration 012 fills null author names from member_name, then from 'Member', before NOT NULL", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.exec(
    `INSERT INTO testimonies (title, body, member_name, consent_given, is_published)
     VALUES ('a', 'with a name', 'Ama Mensah', true, true),
            ('b', 'no name at all', NULL, false, false)`,
  );

  await applyMigration(pg, "010_message_delivery");
  await applyMigration(pg, "012_church_operations");

  const rows = await pg.query<{ member_name: string | null; author_name: string; status: string }>(
    "SELECT member_name, author_name, status FROM testimonies ORDER BY title",
  );
  assert.equal(rows.rows[0]?.author_name, "Ama Mensah", "member_name is used when present");
  assert.equal(rows.rows[1]?.author_name, "Member", "a missing member_name becomes 'Member'");
  assert.equal(rows.rows[0]?.status, "published", "status is derived from publication and consent");
  assert.equal(rows.rows[1]?.status, "private", "an unpublished row is private");

  const nullable = await pg.query<{ is_nullable: string }>(
    `SELECT is_nullable FROM information_schema.columns
      WHERE table_name = 'testimonies' AND column_name = 'author_name'`,
  );
  assert.equal(nullable.rows[0]?.is_nullable, "NO", "author_name is NOT NULL after 012");
});

/* --------------------------------------------------------- testimonies_status */

test("an existing correct testimonies_status constraint is left alone and is a GO", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.exec("ALTER TABLE testimonies ADD COLUMN status text");
  await pg.exec(
    `ALTER TABLE testimonies ADD CONSTRAINT testimonies_status
       CHECK (status IN ('submitted', 'approved', 'published', 'private', 'rejected'))`,
  );

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "GO");
  assert.ok(codes(report).includes("testimonies-status-present"), "the correct constraint is reported as present");
  assert.ok(!codes(report).includes("testimonies-status-conflict"));
});

test("a conflicting testimonies_status constraint stops the release", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.exec("ALTER TABLE testimonies ADD CONSTRAINT testimonies_status CHECK (true)");

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "NO-GO");
  assert.ok(blockers(report).includes("testimonies-status-conflict"), "the conflict is a blocker");
});

test("a same-named constraint on another table is neither a conflict nor a reason to skip 012", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.exec("CREATE TABLE decoy (id integer)");
  await pg.exec("ALTER TABLE decoy ADD CONSTRAINT testimonies_status CHECK (true)");

  const before = await releaseCheck(await queryOn(pg));
  assert.equal(before.verdict, "GO", "the decoy does not block the release");
  assert.ok(!codes(before).includes("testimonies-status-conflict"));

  await applyMigration(pg, "010_message_delivery");
  await applyMigration(pg, "012_church_operations");

  const created = await pg.query<{ definition: string }>(
    `SELECT pg_get_constraintdef(con.oid) AS definition
       FROM pg_constraint con
      WHERE con.conrelid = 'testimonies'::regclass AND con.conname = 'testimonies_status'`,
  );
  assert.equal(created.rows.length, 1, "012 created the constraint on testimonies, not skipped it");
  assert.ok(testimonyStatusDefinitionMatches(created.rows[0]!.definition), created.rows[0]!.definition);
});

test("existing non-null statuses outside the five stop the release; they are never rewritten", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.exec("ALTER TABLE testimonies ADD COLUMN status text");
  await pg.exec("INSERT INTO testimonies (title, body, status) VALUES ('synthetic', 'synthetic', 'bogus')");

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "NO-GO");
  assert.ok(blockers(report).includes("testimonies-bad-status"));

  const row = await pg.query<{ status: string }>("SELECT status FROM testimonies");
  assert.equal(row.rows[0]?.status, "bogus", "the release check never changes rows");
});

test("null statuses are backfilled by 012 and are not a blocker", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.exec("ALTER TABLE testimonies ADD COLUMN status text");
  await pg.exec("INSERT INTO testimonies (title, body, status) VALUES ('synthetic', 'synthetic', NULL)");

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "GO");
  assert.ok(codes(report).includes("testimonies-status-backfill"));
});

/* ----------------------------------------------------------- ledger and pending */

test("a partially applied release is a warning, not a silent GO", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  // Pretend someone applied 010 by hand and stopped.
  await applyMigration(pg, "010_message_delivery");

  const report = await releaseCheck(await queryOn(pg));

  assert.ok(!report.pending.includes("010_message_delivery"));
  assert.ok(codes(report).includes("already-applied"), "the partial state is called out");
  assert.equal(report.verdict, "GO", "nothing blocks the remaining migrations");
});

test("a ledger entry this codebase does not know stops the release", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.query("INSERT INTO schema_migrations (name) VALUES ('099_from_the_future')");

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "NO-GO");
  assert.ok(codes(report).includes("unknown-migration"), "an unknown ledger entry is a blocker");
});

test("a database with nothing applied reports what would be applied", async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());

  await applyMigration(pg, MIGRATIONS[0]!.name);

  const report = await releaseCheck(await queryOn(pg));

  assert.ok(report.pending.length > 4, "every later migration is pending");
  assert.equal(report.verdict, "NO-GO", "unexpected pending migrations block a release");
  assert.ok(codes(report).includes("unexpected-pending"), "the unexpected migrations are named");
});

/* ---------------------------------------------------- the complete ten-step release */

test("all ten pending migrations apply in order and the result verifies as GO", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  for (const name of RELEASE_MIGRATIONS) {
    await applyMigration(pg, name);
  }

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.ledger.length, 19, "nineteen migrations are recorded");
  assert.deepEqual(report.pending, [], "nothing is pending");
  assert.equal(report.verdict, "GO");
  assert.ok(codes(report).includes("release-complete"));
  assert.deepEqual(blockers(report), []);
});

test("after the release every public table has RLS on and no client-role grant", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  for (const name of RELEASE_MIGRATIONS) {
    await applyMigration(pg, name);
  }

  const report = await releaseCheck(await queryOn(pg));
  assert.equal(report.exposedTables, 0, "no table is readable through anon or authenticated");
  assert.equal(report.rlsTables, report.tables, "every public table has row level security on");

  const tables = await pg.query<{ relname: string; relrowsecurity: boolean; exposed: boolean }>(
    `SELECT c.relname, c.relrowsecurity,
            (has_table_privilege('anon', c.oid, 'SELECT')
              OR has_table_privilege('authenticated', c.oid, 'SELECT')
              OR has_table_privilege('anon', c.oid, 'INSERT')
              OR has_table_privilege('authenticated', c.oid, 'INSERT')) AS exposed
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
        AND c.relname IN (
          'audio_recordings', 'quiz_best_scores', 'visitor_records', 'pastor_biography_facts',
          'attendance_records', 'promotion_campaigns', 'promotion_placements',
          'giving_categories', 'payment_transactions', 'payment_webhook_events',
          'external_identities', 'oauth_transactions', 'password_reset_tokens', 'mfa_pending_logins'
        )`,
  );
  assert.equal(tables.rows.length, 14, "the tables introduced after 014 are present");
  for (const row of tables.rows) {
    assert.equal(row.relrowsecurity, true, `${row.relname} has RLS on`);
    assert.equal(row.exposed, false, `${row.relname} grants nothing to anon or authenticated`);
  }
});

test("after 014 is recorded, a client-role grant that reappears is a blocker", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  for (const name of RELEASE_MIGRATIONS) {
    await applyMigration(pg, name);
  }
  await pg.exec("GRANT SELECT ON profiles TO anon");

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "NO-GO", "a release that leaves exposure behind is not a GO");
  assert.ok(blockers(report).includes("client-roles-still-exposed"));
});

/* ------------------------------------------------------- fail-closed lockdown */

test("a non-superuser without supabase_admin membership is a release NO-GO", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.exec(
    "CREATE ROLE supabase_admin NOLOGIN;" +
      " CREATE ROLE migration_runner NOLOGIN NOSUPERUSER;" +
      " GRANT postgres TO migration_runner;",
  );
  await pg.exec("SET ROLE migration_runner");

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "NO-GO");
  assert.ok(blockers(report).includes("lockdown-connection-insufficient"));
  const finding = report.findings.find((item) => item.code === "lockdown-connection-insufficient");
  assert.match(finding?.message ?? "", /supabase_admin/);
  assert.match(finding?.message ?? "", /MEMBER/);
  assert.deepEqual(report.pending, RELEASE_MIGRATIONS, "the read-only check applied nothing");
});

test("a NOINHERIT supabase_admin membership is not sufficient", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.exec(
    "CREATE ROLE supabase_admin NOLOGIN;" +
      " CREATE ROLE migration_runner INHERIT NOLOGIN;" +
      " GRANT postgres TO migration_runner;" +
      " GRANT supabase_admin TO migration_runner WITH INHERIT FALSE;",
  );
  await pg.exec("SET ROLE migration_runner");
  const identity = await pg.query<{ member: boolean; usage: boolean; postgres_usage: boolean }>(
    `SELECT pg_has_role(current_user, 'supabase_admin', 'MEMBER') AS member,
            pg_has_role(current_user, 'supabase_admin', 'USAGE') AS usage,
            pg_has_role(current_user, 'postgres', 'USAGE') AS postgres_usage`,
  );
  assert.deepEqual(identity.rows[0], { member: true, usage: false, postgres_usage: true });

  const report = await releaseCheck(await queryOn(pg));
  assert.equal(report.verdict, "NO-GO");
  assert.ok(blockers(report).includes("lockdown-connection-insufficient"));
  assert.match(
    report.findings.find((item) => item.code === "lockdown-connection-insufficient")?.message ?? "",
    /NOINHERIT|USAGE/,
  );

  await assert.rejects(
    () => pg.exec(migrationNamed("014_client_role_lockdown").sql),
    /cannot change default privileges for supabase_admin/,
  );
  await pg.exec("RESET ROLE");
  const exposed = await pg.query<{ allowed: boolean }>(
    "SELECT has_table_privilege('anon', 'public.profiles'::regclass, 'SELECT') AS allowed",
  );
  assert.equal(exposed.rows[0]?.allowed, true, "NOINHERIT refusal must not partially revoke grants");
});

test("014 refuses an insufficient connection before revoking an existing grant", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.exec(
    "CREATE ROLE supabase_admin NOLOGIN;" +
      " CREATE ROLE migration_runner NOLOGIN NOSUPERUSER;" +
      " GRANT postgres TO migration_runner;",
  );
  await pg.exec("SET ROLE migration_runner");
  await assert.rejects(
    () => pg.exec(migrationNamed("014_client_role_lockdown").sql),
    /cannot change default privileges for supabase_admin/,
  );
  await pg.exec("RESET ROLE");

  const exposed = await pg.query<{ allowed: boolean }>(
    "SELECT has_table_privilege('anon', 'public.profiles'::regclass, 'SELECT') AS allowed",
  );
  assert.equal(
    exposed.rows[0]?.allowed,
    true,
    "the failed lockdown must not partially revoke existing tables",
  );
});

test("a capable connection verifies admin-created future objects and reopened defaults block", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.exec(
    "CREATE ROLE supabase_admin NOLOGIN;" +
      " CREATE ROLE release_public_probe NOLOGIN;" +
      " GRANT CREATE ON SCHEMA public TO supabase_admin;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;",
  );

  const before = await releaseCheck(await queryOn(pg));
  assert.equal(before.verdict, "GO", "a capable connection may repair the pending lockdown");
  assert.ok(codes(before).includes("lockdown-defaults-pending"));

  for (const name of RELEASE_MIGRATIONS) {
    await applyMigration(pg, name);
  }
  const after = await releaseCheck(await queryOn(pg));
  assert.equal(after.verdict, "GO");
  assert.ok(!blockers(after).includes("lockdown-defaults-still-exposed"));

  await pg.exec("SET ROLE supabase_admin");
  await pg.exec("CREATE TABLE public.release_admin_future (id integer PRIMARY KEY)");
  await pg.exec(
    "CREATE FUNCTION public.release_admin_future_fn() RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 1'",
  );
  await pg.exec("RESET ROLE");

  const future = await pg.query<{
    table_anon: boolean;
    table_authenticated: boolean;
    function_anon: boolean;
    function_authenticated: boolean;
    function_public: boolean;
  }>(
    `SELECT has_table_privilege('anon', 'public.release_admin_future'::regclass, 'SELECT') AS table_anon,
            has_table_privilege('authenticated', 'public.release_admin_future'::regclass, 'SELECT') AS table_authenticated,
            has_function_privilege('anon', 'public.release_admin_future_fn()', 'EXECUTE') AS function_anon,
            has_function_privilege('authenticated', 'public.release_admin_future_fn()', 'EXECUTE') AS function_authenticated,
            has_function_privilege('release_public_probe', 'public.release_admin_future_fn()', 'EXECUTE') AS function_public`,
  );
  assert.deepEqual(future.rows[0], {
    table_anon: false,
    table_authenticated: false,
    function_anon: false,
    function_authenticated: false,
    function_public: false,
  });

  await pg.exec(
    "ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon",
  );
  const reopened = await releaseCheck(await queryOn(pg));
  assert.equal(reopened.verdict, "NO-GO");
  assert.ok(blockers(reopened).includes("lockdown-defaults-still-exposed"));
  assert.match(
    reopened.findings.find((item) => item.code === "lockdown-defaults-still-exposed")?.message ?? "",
    /supabase_admin\/public\/table/,
  );
});

test("a default grant inherited by a client role is not a false security pass", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.exec(
    "CREATE ROLE supabase_admin NOLOGIN;" +
      " CREATE ROLE client_group NOLOGIN;" +
      " GRANT client_group TO anon;",
  );
  for (const name of RELEASE_MIGRATIONS) {
    await applyMigration(pg, name);
  }
  assert.equal((await releaseCheck(await queryOn(pg))).verdict, "GO");

  await pg.exec(
    "ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO client_group",
  );
  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "NO-GO");
  assert.ok(blockers(report).includes("lockdown-defaults-still-exposed"));
  assert.match(
    report.findings.find((item) => item.code === "lockdown-defaults-still-exposed")?.message ?? "",
    /inherited grant/,
  );
});
