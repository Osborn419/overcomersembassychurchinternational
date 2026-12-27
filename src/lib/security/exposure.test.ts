/**
 * The exposure report the admin page shows must be true on both sides of the fix.
 *
 * Before 014: the client roles can read the tables Supabase's default privileges
 * granted them, and the page says so. After 014: nothing is readable and every table
 * has row level security, and the page says that instead. A report that claimed
 * "contained" before the migration would be worse than no report at all.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "@/lib/db/schema";
import { readExposure, type ExposureQuery } from "@/lib/security/exposure";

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

async function queryOn(pg: PGlite): Promise<ExposureQuery> {
  return async <T extends Record<string, unknown>>(sql: string, params?: unknown[]) => {
    const result = await pg.query<T>(sql, params as never);
    return result.rows;
  };
}

async function openLikeSupabase(names: string[]): Promise<PGlite> {
  const pg = await PGlite.create();
  await pg.exec(
    "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;",
  );
  await pg.exec(
    "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;",
  );
  for (const name of names) {
    const migration = MIGRATIONS.find((candidate) => candidate.name === name);
    assert.ok(migration, `${name} must exist`);
    await pg.exec(migration.sql);
  }
  return pg;
}

test("before 014 the report finds the exposure, and says it is not contained", async (t) => {
  const pg = await openLikeSupabase(PRODUCTION_SHAPE);
  t.after(() => pg.close());

  const report = await readExposure(await queryOn(pg));

  assert.equal(report.contained, false);
  assert.ok(report.exposed.length > 0, "the client roles can read tables in this state");
  assert.ok(report.withoutRls.length > 0, "and no table has RLS yet");

  const profiles = report.exposed.find((row) => row.table === "profiles");
  assert.ok(profiles, "profiles is named");
  assert.equal(profiles?.anonSelect, true);
  assert.equal(profiles?.rls, false);
});

test("after every migration the report finds nothing reachable and says contained", async (t) => {
  const pg = await openLikeSupabase(MIGRATIONS.map((migration) => migration.name));
  t.after(() => pg.close());

  const report = await readExposure(await queryOn(pg));

  assert.deepEqual(report.missingRoles, [], "all three Supabase roles exist here");
  assert.deepEqual(report.exposed, [], "no table is reachable through anon or authenticated");
  assert.deepEqual(report.withoutRls, [], "every table has RLS");
  assert.equal(report.policies, 0, "deny-by-default: RLS on, no policies");
  assert.equal(report.contained, true);
});

test("a server without the client roles reports null, not a false all-clear", async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());

  await pg.exec(MIGRATIONS[0].sql);

  const report = await readExposure(await queryOn(pg));

  assert.deepEqual(report.missingRoles, ["anon", "authenticated", "service_role"]);
  assert.equal(report.contained, false, "an unmeasured database is never reported as contained");
  assert.ok(report.tables > 0, "the table list survives a question that cannot be asked");
});
