/**
 * The release check has to be right about the real database, because it is the
 * thing standing between the operator and a migration that fails halfway.
 *
 * These tests build the production state by applying the real migration SQL up to
 * `011_programme_confirmation`, then ask the check what it would do. Each case then
 * introduces exactly one condition and asserts that the check catches it — and,
 * just as importantly, that it does not invent blockers where there are none.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "@/lib/db/schema";
import { releaseCheck, type ReleaseQuery } from "@/lib/db/release-check";

const PRODUCTION_SHAPE = [
  "002_core",
  "003_engagement",
  "004_addenda",
  "005_content_integrity",
  "006_prayer_privacy",
  "007_owner_recovery",
  "008_event_media",
  "009_media_upload_sessions",
  "011_programme_confirmation",
];

async function queryOn(pg: PGlite): Promise<ReleaseQuery> {
  return async <T extends Record<string, unknown>>(sql: string, params?: unknown[]) => {
    const result = await pg.query<T>(sql, params as never);
    return result.rows;
  };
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
    const migration = MIGRATIONS.find((candidate) => candidate.name === name);
    assert.ok(migration, `${name} must exist`);
    await pg.exec(migration.sql);
    await pg.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
  }
  return pg;
}

test("a production-shaped database is a GO, with the exposure reported", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "GO");
  assert.deepEqual(report.pending, [
    "010_message_delivery",
    "012_church_operations",
    "013_pastor_biography",
    "014_client_role_lockdown",
    "015_programme_promotion_audio",
    "016_academy_ai_and_best_scores",
  ]);
  assert.equal(report.ledger.length, 9);
  assert.equal(report.roles.length, 3, "the Supabase roles are present");
  assert.ok(report.exposedTables > 0, "before 014 the client roles can still read tables");
  assert.ok(
    report.findings.some((finding) => finding.code === "client-roles-exposed"),
    "the exposure is reported",
  );
  assert.equal(
    report.findings.filter((finding) => finding.severity === "blocker").length,
    0,
  );
});

test("testimony rows that 012 would reject stop the release", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  /* 012 makes author_name NOT NULL; a row without one is the classic blocker. */
  await pg.exec("ALTER TABLE testimonies ADD COLUMN author_name text");
  await pg.exec(
    "INSERT INTO testimonies (title, author_name, body) VALUES ('synthetic title', NULL, 'synthetic')",
  );

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "NO-GO");
  const blocker = report.findings.find((finding) => finding.code === "testimonies-null-author");
  assert.ok(blocker, "the null author is a blocker");
  assert.match(blocker.message, /author_name/);
});

test("an existing testimonies_status constraint stops the release", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.exec(
    "ALTER TABLE testimonies ADD CONSTRAINT testimonies_status CHECK (true)",
  );

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "NO-GO");
  assert.ok(
    report.findings.some((finding) => finding.code === "testimonies-status-exists"),
    "the duplicate constraint is a blocker",
  );
});

test("a partially applied release is a warning, not a silent GO", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  /* Pretend someone applied 010 by hand and stopped. */
  const ten = MIGRATIONS.find((migration) => migration.name === "010_message_delivery");
  assert.ok(ten);
  await pg.exec(ten.sql);
  await pg.query("INSERT INTO schema_migrations (name) VALUES ('010_message_delivery')");

  const report = await releaseCheck(await queryOn(pg));

  assert.ok(!report.pending.includes("010_message_delivery"));
  assert.ok(
    report.findings.some((finding) => finding.code === "already-applied"),
    "the partial state is called out",
  );
  assert.equal(report.verdict, "GO", "nothing blocks the remaining migrations");
});

test("a ledger entry this codebase does not know stops the release", async (t) => {
  const pg = await openProductionShape();
  t.after(() => pg.close());

  await pg.query("INSERT INTO schema_migrations (name) VALUES ('099_from_the_future')");

  const report = await releaseCheck(await queryOn(pg));

  assert.equal(report.verdict, "NO-GO");
  assert.ok(
    report.findings.some((finding) => finding.code === "unknown-migration"),
    "an unknown ledger entry is a blocker",
  );
});

test("a database with nothing applied reports what would be applied", async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());

  await pg.exec(MIGRATIONS[0].sql);
  await pg.query("INSERT INTO schema_migrations (name) VALUES ($1)", [MIGRATIONS[0].name]);

  const report = await releaseCheck(await queryOn(pg));

  assert.ok(report.pending.length > 4, "every later migration is pending");
  assert.equal(report.verdict, "NO-GO", "unexpected pending migrations block a release");
  assert.ok(
    report.findings.some((finding) => finding.code === "unexpected-pending"),
    "the unexpected migrations are named",
  );
});
