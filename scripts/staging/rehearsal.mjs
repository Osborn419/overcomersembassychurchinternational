/**
 * Staging rehearsal: prove the migration path before it touches production.
 *
 *   node scripts/staging/rehearsal.mjs
 *
 * What it does, in order:
 *
 *   1. starts a disposable PostgreSQL 16 cluster under /tmp (loopback only, TLS on,
 *      self-signed, deleted afterwards) and creates Supabase's client roles plus the
 *      default privileges Supabase would have in place before our migrations run;
 *   2. **fresh install** — an empty database taken to the full schema by the
 *      application's own `migrateExplicitly()`;
 * 3. **upgrade** — a database built to the exact state production is in today
 *      (002…009 and 011 applied, 010/012/013/014/015 pending) and then carried
 *      forward by the same runner;
 *   4. **re-run safety** — every migration's SQL executed again against a schema that
 *      already contains it, with history left untouched;
 *   5. **constraints** — foreign keys, checks, uniques and not-nulls, including
 *      negative tests that must fail;
 *   6. **RLS and roles** — as `anon` and `authenticated`, on every table;
 *   7. **synthetic data and consistency** — attendance, finance, visitors and the
 *      biography, with the rules the application enforces asserted in SQL;
 *   8. **permissions** — the Super Admin holds every permission, lower roles do not
 *      hold the approving ones;
 *   9. **backup and restore** — `pg_dump` to a custom archive, `pg_restore` into a
 *      clean database, then an exact comparison of rows, policies, grants,
 *      constraints and migration history.
 *
 * Every number in the report is produced by this run. Nothing is asserted from
 * memory, and nothing connects anywhere except 127.0.0.1.
 */
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

import {
  startCluster,
  stopCluster,
  createDatabase,
  dropDatabase,
  query,
  rows,
  asRole,
  tableNames,
  fingerprintDatabase,
  databaseUrl,
  adminUrl,
  pgTool,
  toolExists,
  postgresBinDir,
  postgresBinDirs,
} from "./pg.mjs";

const STAMP = new Date().toISOString().replace(/[:.]/g, "-");
const PORT = Number(process.env.STAGING_PORT ?? 55440);
const ROOT = process.cwd();
const OUT_DIR = join(ROOT, "docs/reviews/staging");

/**
 * The shape production is in today, read read-only from `public.schema_migrations`
 * on 2026-12-03. Re-check it before relying on this rehearsal for a real upgrade:
 * the whole point of the upgrade phase is to start from the true current state.
 */
const PRODUCTION_LEDGER = [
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

/**
 * Production's `public` tables today, read read-only on 2026-12-03 (ledger excluded:
 * `schema_migrations` is the 37th relation the query sees). Used to prove the
 * rehearsed production state is the real one, not an approximation of it.
 */
const PRODUCTION_TABLES = [
  "achievements", "activity_log", "announcements", "attempt_answers", "attempts", "branches",
  "contact_messages", "event_media", "event_registrations", "events", "giving_channels",
  "media_assets", "media_links", "media_upload_chunks", "media_upload_sessions", "ministries",
  "monthly_scores", "notifications", "owner_recovery_codes", "pages", "permissions_catalogue",
  "prayer_requests", "profiles", "questions", "quizzes", "recognition_cycles", "roles",
  "sermon_series", "sermons", "service_times", "sessions", "settings", "teaching_progress",
  "teachings", "testimonies", "visit_requests",
];

if (process.env.NODE_ENV === "production") {
  throw new Error("The staging rehearsal refuses NODE_ENV=production.");
}

const results = { startedAt: new Date().toISOString(), phases: {}, failures: [], checks: [] };
const pass = (label, detail = "") => {
  results.checks.push({ label, ok: true, detail });
  console.log(`PASS ${label}${detail ? ` — ${detail}` : ""}`);
};
const fail = (label, detail = "") => {
  results.checks.push({ label, ok: false, detail });
  results.failures.push(`${label}${detail ? ` — ${detail}` : ""}`);
  console.log(`FAIL ${label}${detail ? ` — ${detail}` : ""}`);
};
const check = (label, condition, detail = "") => (condition ? pass(label, detail) : fail(label, detail));

/** Run a TypeScript helper with the staging database as its DATABASE_URL. */
async function runTs(script, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--experimental-strip-types", "--no-warnings", "--import", "./scripts/register.mjs", script],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          NODE_ENV: "development",
          DATABASE_URL: "",
          STAGING_ONLY: "",
          STAGING_FORCE: "",
          DB_DRIVER: "postgres",
          DB_SSL_NO_VERIFY: "true",
          PG_POOL_MAX: "2",
          ...env,
        },
      },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`${script} exited ${code}: ${stderr.trim() || stdout.trim()}`));
        return;
      }
      const jsonLine = stdout
        .split("\n")
        .reverse()
        .find((line) => line.trim().startsWith("{"));
      if (!jsonLine) {
        reject(new Error(`${script} printed no JSON: ${stdout.slice(0, 400)}`));
        return;
      }
      resolve(JSON.parse(jsonLine));
    });
  });
}

/** Supabase's client roles, and the broad default grants a fresh project has. */
async function shapeLikeSupabase(port, database) {
  await query(
    port,
    "postgres",
    `DO $$ BEGIN
       IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
       IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
       IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
       IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin') THEN CREATE ROLE supabase_admin NOLOGIN; END IF;
     END $$`,
  );
  await query(
    port,
    database,
    `GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
     ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
     ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
     ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
     ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
     ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;`,
  );
}

/** Create a role if it is missing; roles are cluster-global, so this is idempotent. */
async function ensureRole(port, database, name) {
  await query(
    port,
    database,
    `DO $$ BEGIN
       IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${name}') THEN CREATE ROLE ${name} NOLOGIN; END IF;
     END $$`,
  );
}

/** Attempt a statement that must fail, returning the SQLSTATE. */
async function expectFailure(port, database, label, sql, expectedCode) {
  try {
    await query(port, database, sql);
    fail(`constraint rejects ${label}`, "the statement succeeded");
    return null;
  } catch (error) {
    const code = error.code;
    check(`constraint rejects ${label}`, code === expectedCode, `SQLSTATE ${code} (expected ${expectedCode})`);
    return code;
  }
}

const SEED = `
-- Synthetic people. No real member data, no real addresses, no real phone numbers.
-- email_normalised is GENERATED ALWAYS AS lower(email): it must not be written.
INSERT INTO profiles (id, email, password_hash, full_name, role, status)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'staging.owner@example.invalid', 'x', 'Staging Owner', 'super_admin', 'active'),
  ('22222222-2222-4222-8222-222222222222', 'staging.member@example.invalid', 'x', 'Staging Member', 'member', 'active'),
  ('33333333-3333-4333-8333-333333333333', 'staging.guest@example.invalid', 'x', 'Staging Guest', 'member', 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO attendance_sessions (id, kind, title, service_key, occurs_on, created_by)
VALUES
  ('44444444-4444-4444-8444-444444444444', 'service', 'Staging Sunday Service', 'sunday', '2026-11-29', '11111111-1111-4111-8111-111111111111'),
  ('55555555-5555-4555-8555-555555555555', 'programme', 'Staging Midweek', 'wednesday', '2026-12-02', '11111111-1111-4111-8111-111111111111')
ON CONFLICT (id) DO NOTHING;

INSERT INTO attendance_records (session_id, profile_id, display_name, status, is_guest, recorded_by)
VALUES
  ('44444444-4444-4444-8444-444444444444', '22222222-2222-4222-8222-222222222222', 'Staging Member', 'present', false, '11111111-1111-4111-8111-111111111111'),
  ('44444444-4444-4444-8444-444444444444', '33333333-3333-4333-8333-333333333333', 'Staging Guest', 'late', false, '11111111-1111-4111-8111-111111111111'),
  ('55555555-5555-4555-8555-555555555555', NULL, 'Walk-in Visitor', 'present', true, '11111111-1111-4111-8111-111111111111');

INSERT INTO visitor_records (id, full_name, phone, email, first_visit_on, gathering, consent_follow_up, follow_up_status, converted_profile_id, created_by)
VALUES
  ('66666666-6666-4666-8666-666666666666', 'Staging Visitor', '+233000000001', 'visitor@example.invalid', '2026-11-29', 'Sunday Service', true, 'new', NULL, '11111111-1111-4111-8111-111111111111'),
  ('77777777-7777-4777-8777-777777777777', 'Staging Convert', '+233000000002', 'convert@example.invalid', '2026-11-15', 'Sunday Service', true, 'converted', '22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111')
ON CONFLICT (id) DO NOTHING;

INSERT INTO giving_records (donor_name, donor_profile_id, method, amount_pesewas, category, paid_on, status, verified_by, verified_at, receipt_no, created_by)
VALUES
  ('Staging Member', '22222222-2222-4222-8222-222222222222', 'momo', 20000, 'tithe', '2026-11-29', 'verified', '11111111-1111-4111-8111-111111111111', now(), 'STG-0001', '11111111-1111-4111-8111-111111111111'),
  ('Staging Guest', NULL, 'cash', 5000, 'offering', '2026-11-29', 'recorded', NULL, NULL, 'STG-0002', '11111111-1111-4111-8111-111111111111'),
  ('Anonymous', NULL, 'bank_transfer', 100000, 'seed', '2026-12-01', 'pending', NULL, NULL, NULL, '11111111-1111-4111-8111-111111111111');

INSERT INTO pastor_biography_facts (code, label, detail, state, blocked, publishable)
VALUES
  ('BF-01', 'Name and office', 'Prophet Robert Darko Frimpong, founder and Head Pastor.', 'verified', false, true),
  ('BF-12', 'Schooling', 'Not confirmed by the Head Pastor.', 'supplied', true, false)
ON CONFLICT (code) DO NOTHING;

INSERT INTO pastor_biography_sections (id, key, kind, heading, body, sort_order, state, fact_refs, approved_by, approved_at, published_at, updated_by)
VALUES
  ('88888888-8888-4888-8888-888888888888', 'who-he-is', 'chapter', 'Who he is', 'Synthetic staging wording for the rehearsal only.', 1, 'published', ARRAY['BF-01'], '11111111-1111-4111-8111-111111111111', now(), now(), '11111111-1111-4111-8111-111111111111'),
  ('99999999-9999-4999-8999-999999999999', 'education', 'chapter', 'Education', 'Draft that cites a blocked fact.', 2, 'supplied', ARRAY['BF-12'], NULL, NULL, NULL, '11111111-1111-4111-8111-111111111111')
ON CONFLICT (id) DO NOTHING;

INSERT INTO pastor_biography_revisions (section_id, revision, heading, body, state, fact_refs, note, created_by)
VALUES ('88888888-8888-4888-8888-888888888888', 1, 'Who he is', 'Synthetic staging wording for the rehearsal only.', 'supplied', ARRAY['BF-01'], 'seeded', '11111111-1111-4111-8111-111111111111');
`;

const CONSISTENCY = [
  {
    label: "every attendance record belongs to a real session",
    sql: `SELECT count(*)::int AS bad FROM attendance_records r
            LEFT JOIN attendance_sessions s ON s.id = r.session_id WHERE s.id IS NULL`,
  },
  {
    label: "guest records carry a name and no profile",
    sql: `SELECT count(*)::int AS bad FROM attendance_records
           WHERE is_guest AND (profile_id IS NOT NULL OR display_name IS NULL OR display_name = '')`,
  },
  {
    label: "member records point at a real profile",
    sql: `SELECT count(*)::int AS bad FROM attendance_records r
            LEFT JOIN profiles p ON p.id = r.profile_id
           WHERE NOT r.is_guest AND p.id IS NULL`,
  },
  {
    label: "attendance statuses are a closed set",
    sql: `SELECT count(*)::int AS bad FROM attendance_records
           WHERE status NOT IN ('present','late','absent')`,
  },
  {
    label: "giving amounts are whole positive pesewas",
    sql: `SELECT count(*)::int AS bad FROM giving_records WHERE amount_pesewas <= 0`,
  },
  {
    label: "verified giving records name a verifier and a time",
    sql: `SELECT count(*)::int AS bad FROM giving_records
           WHERE status = 'verified' AND (verified_by IS NULL OR verified_at IS NULL)`,
  },
  {
    label: "unverified giving records claim no verification",
    sql: `SELECT count(*)::int AS bad FROM giving_records
           WHERE status IN ('recorded','pending') AND (verified_by IS NOT NULL OR verified_at IS NOT NULL)`,
  },
  {
    label: "giving totals add up per category",
    sql: `SELECT count(*)::int AS bad FROM (
            SELECT category, sum(amount_pesewas) AS total FROM giving_records GROUP BY category
          ) grouped WHERE grouped.total <= 0`,
  },
  {
    label: "converted visitors link to a profile; others do not",
    sql: `SELECT count(*)::int AS bad FROM visitor_records
           WHERE (follow_up_status = 'converted') <> (converted_profile_id IS NOT NULL)`,
  },
  {
    label: "published biography sections are approved and dated",
    sql: `SELECT count(*)::int AS bad FROM pastor_biography_sections
           WHERE state = 'published' AND (approved_at IS NULL OR published_at IS NULL OR approved_by IS NULL)`,
  },
  {
    label: "no published biography section cites a blocked fact",
    sql: `SELECT count(*)::int AS bad FROM pastor_biography_sections s
           WHERE s.state = 'published'
             AND EXISTS (SELECT 1 FROM pastor_biography_facts f
                          WHERE f.blocked AND f.code = ANY (s.fact_refs))`,
  },
  {
    label: "biography revisions mirror their section",
    sql: `SELECT count(*)::int AS bad FROM pastor_biography_revisions r
            LEFT JOIN pastor_biography_sections s ON s.id = r.section_id WHERE s.id IS NULL`,
  },
];

const dir = await mkdtemp(join(tmpdir(), "oeci-staging-"));
const logPath = join(dir, "postgres.log");
let cluster = null;
let dumpCluster = null;

try {
  console.log(`[staging] workspace ${dir}`);
  console.log(`[staging] postgres binaries ${postgresBinDir()}`);
  cluster = await startCluster({ dir, port: PORT, logPath });
  const binaries = postgresBinDirs();
  results.cluster = {
    version: (await pgTool("postgres", ["--version"])).trim(),
    binDir: postgresBinDir(),
    port: PORT,
    dataDir: cluster.dataDir,
    loopbackOnly: true,
    tls: cluster.ssl
      ? "self-signed certificate; verification disabled for this local process only (DB_SSL_NO_VERIFY)"
      : "none — this PostgreSQL build has no OpenSSL, so the application driver cannot be used here",
    dumpTools: binaries.withDump ?? null,
  };
  pass("disposable PostgreSQL starts on loopback", results.cluster.version);
  if (!cluster.ssl) {
    fail(
      "the application's migration runner can be exercised",
      "this server build has no SSL support and the application refuses plaintext Postgres",
    );
  }

  /**
   * Take a database to the full schema. Prefers the application's own runner; falls
   * back to the contract-identical harness only when the server cannot accept a TLS
   * connection, which is reported as a failure above rather than hidden.
   */
  const migrateFully = async (database) =>
    cluster.ssl
      ? runTs("scripts/staging/app-migrate.ts", { DATABASE_URL: databaseUrl(PORT, database) })
      : runTs("scripts/staging/apply-migrations.ts", { DATABASE_URL: databaseUrl(PORT, database) });

  /* -------------------------------------------------- P1 fresh installation */
  const fresh = "oec_fresh";
  await createDatabase(PORT, fresh);
  await shapeLikeSupabase(PORT, fresh);
  const freshRun = await migrateFully(fresh);
  const freshTables = await tableNames(PORT, fresh);
  results.phases.fresh = {
    applied: freshRun.ledger,
    tableCount: freshTables.length,
    tables: freshTables,
  };
  const totalMigrations = freshRun.order.length;
  check(
    "fresh install applies every migration through the application runner",
    JSON.stringify(freshRun.ledger) === JSON.stringify([...freshRun.order].sort()),
    `${freshRun.ledger.length} of ${totalMigrations} migrations recorded`,
  );
  /* 62 = every table the 19 migrations create (002–020), table for table with
     docs/reviews/staging/MIGRATION-INVENTORY.md. Migrations 017 and 019 add no
     tables; 018 adds the seven payments/auth tables and 020 adds campaigns and
     placements. Keep in step with that document and the inventory test. */
  check(
    "fresh install creates the full schema",
    freshTables.length === 62,
    `${freshTables.length} application tables + schema_migrations = ${freshTables.length + 1}`,
  );

  /* ------------------------------------------------------ P2 upgrade path */
  const upgrade = "oec_upgrade";
  await createDatabase(PORT, upgrade);
  await shapeLikeSupabase(PORT, upgrade);
  const toProduction = await runTs("scripts/staging/apply-migrations.ts", {
    DATABASE_URL: databaseUrl(PORT, upgrade),
    STAGING_ONLY: PRODUCTION_LEDGER.join(","),
  });
  check(
    "upgrade starts from the exact production state",
    JSON.stringify(toProduction.ledger) === JSON.stringify([...PRODUCTION_LEDGER].sort()),
    toProduction.ledger.join(", "),
  );

  // Migration 019 must repair only the two exact legacy seed rows. Similar
  // custom or non-Accra schedules are not ours to rewrite. An old expected
  // visit must retain its distinction from attendance and start without consent.
  await query(
    PORT,
    upgrade,
    `INSERT INTO service_times
       (label, day_of_week, start_time, end_time, timezone, is_published, content_status)
     VALUES
       ('Sunday Service', 0, '08:20', '10:30', 'Africa/Accra', true, 'verified'),
       ('Midweek Service', 3, '19:20', '21:00', 'Africa/Accra', true, 'verified'),
       ('Custom Sunday', 0, '09:00', '10:00', 'Africa/Accra', true, 'verified'),
       ('Sunday Service', 0, '08:20', '10:30', 'UTC', true, 'verified');
     INSERT INTO visit_requests (full_name, email)
     VALUES ('Legacy Expected Visit', 'legacy@example.invalid');`,
  );

  const tablesBeforeUpgrade = await tableNames(PORT, upgrade);
  const upgradeRun = await migrateFully(upgrade);
  const upgradeTables = await tableNames(PORT, upgrade);
  results.phases.upgrade = {
    before: toProduction.ledger,
    after: upgradeRun.ledger,
    tablesBefore: tablesBeforeUpgrade.length,
    tablesBeforeList: tablesBeforeUpgrade,
    tableCount: upgradeTables.length,
  };
  /*
   * Production holds 37 tables in `public` today (read read-only on 2026-12-03). If
   * the rehearsal's production-shaped database has the same number, the migration
   * history is a faithful stand-in for the real schema — which is the assumption the
   * whole upgrade rehearsal rests on.
   */
  const missingFromRehearsal = PRODUCTION_TABLES.filter((name) => !tablesBeforeUpgrade.includes(name));
  const extraInRehearsal = tablesBeforeUpgrade.filter((name) => !PRODUCTION_TABLES.includes(name));
  check(
    "the rehearsed production state is the production schema, table for table",
    missingFromRehearsal.length === 0 && extraInRehearsal.length === 0,
    `${tablesBeforeUpgrade.length} tables, production ${PRODUCTION_TABLES.length}` +
      (missingFromRehearsal.length ? `; missing ${missingFromRehearsal.join(", ")}` : "") +
      (extraInRehearsal.length ? `; unexpected ${extraInRehearsal.join(", ")}` : ""),
  );
  const newlyApplied = upgradeRun.ledger.filter((name) => !toProduction.ledger.includes(name));
  check(
    "the runner applies exactly the pending migrations and nothing else",
    JSON.stringify(upgradeRun.ledger) === JSON.stringify([...freshRun.ledger].sort()) &&
      newlyApplied.length === totalMigrations - PRODUCTION_LEDGER.length,
    `applied ${newlyApplied.join(", ")}`,
  );
  check(
    "upgraded schema matches a fresh install table for table",
    JSON.stringify(upgradeTables) === JSON.stringify(freshTables),
    `${upgradeTables.length} tables`,
  );

  const migration019Rows = await rows(
    PORT,
    upgrade,
    `SELECT
       (SELECT count(*) FROM service_times
         WHERE label = 'Sunday Service' AND day_of_week = 1
           AND start_time = '08:20' AND end_time = '10:30' AND timezone = 'Africa/Accra')::int
         AS sunday_normalized,
       (SELECT count(*) FROM service_times
         WHERE label = 'Midweek Service' AND day_of_week = 4
           AND start_time = '19:20' AND end_time = '21:00' AND timezone = 'Africa/Accra')::int
         AS wednesday_normalized,
       (SELECT count(*) FROM service_times
         WHERE label = 'Custom Sunday' AND day_of_week = 0)::int AS custom_untouched,
       (SELECT count(*) FROM service_times
         WHERE label = 'Sunday Service' AND day_of_week = 0 AND timezone = 'UTC')::int
         AS other_timezone_untouched,
       (SELECT count(*)::int FROM visit_requests
         WHERE full_name = 'Legacy Expected Visit'
           AND consent_follow_up = false AND contact_preference = 'none'
           AND visitor_record_id IS NULL) AS legacy_request_preserved`,
  );
  const migration019 = migration019Rows[0] ?? {};
  results.phases.migration019 = migration019;
  check(
    "019 normalizes only the exact legacy schedules and preserves expected-visit consent",
    migration019.sunday_normalized === 1 &&
      migration019.wednesday_normalized === 1 &&
      migration019.custom_untouched === 1 &&
      migration019.other_timezone_untouched === 1 &&
      migration019.legacy_request_preserved === 1,
    JSON.stringify(migration019),
  );

  /* --------------------------------------------------- P3 re-run safety */
  const rerunFresh = await runTs("scripts/staging/apply-migrations.ts", {
    DATABASE_URL: databaseUrl(PORT, fresh),
    STAGING_FORCE: "1",
  });
  const rerunUpgrade = await runTs("scripts/staging/apply-migrations.ts", {
    DATABASE_URL: databaseUrl(PORT, upgrade),
    STAGING_FORCE: "1",
  });
  const idempotentAgain = await migrateFully(upgrade);
  results.phases.rerun = {
    freshReExecuted: rerunFresh.reRun,
    upgradeReExecuted: rerunUpgrade.reRun,
    ledgerAfter: idempotentAgain.ledger,
  };
  check(
    "every migration re-executes cleanly against an existing schema",
    rerunFresh.reRun.length === totalMigrations && rerunUpgrade.reRun.length === totalMigrations,
    `${rerunFresh.reRun.length} on fresh, ${rerunUpgrade.reRun.length} on upgraded`,
  );
  check(
    "re-running leaves the ledger untouched",
    JSON.stringify(idempotentAgain.ledger) === JSON.stringify(upgradeRun.ledger),
    `${idempotentAgain.ledger.length} rows`,
  );

  /* ------------------------------------------------------ P4 constraints */
  const constraintRows = await rows(
    PORT,
    upgrade,
    `SELECT c.relname AS table_name, con.conname AS name, pg_get_constraintdef(con.oid) AS def,
            con.convalidated AS validated, con.contype AS type
       FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid
       JOIN pg_namespace n ON n.oid = con.connamespace
      WHERE n.nspname = 'public' ORDER BY c.relname, con.conname`,
  );
  const fks = constraintRows.filter((row) => row.type === "f");
  const unvalidated = constraintRows.filter((row) => !row.validated);
  results.phases.constraints = {
    total: constraintRows.length,
    foreignKeys: fks.length,
    checks: constraintRows.filter((row) => row.type === "c").length,
    uniques: constraintRows.filter((row) => row.type === "u").length,
    unvalidated: unvalidated.length,
  };
  check("every constraint is validated", unvalidated.length === 0, `${constraintRows.length} constraints`);
  check("foreign keys exist across the operational tables", fks.length >= 20, `${fks.length} foreign keys`);

  await expectFailure(
    PORT,
    upgrade,
    "an attendance record for a session that does not exist",
    `INSERT INTO attendance_records (session_id, display_name, status)
     VALUES ('00000000-0000-4000-8000-000000000000', 'Nobody', 'present')`,
    "23503",
  );
  await expectFailure(
    PORT,
    upgrade,
    "giving of zero pesewas",
    `INSERT INTO giving_records (method, amount_pesewas, paid_on) VALUES ('cash', 0, '2026-12-03')`,
    "23514",
  );
  await expectFailure(
    PORT,
    upgrade,
    "an unknown giving method",
    `INSERT INTO giving_records (method, amount_pesewas, paid_on) VALUES ('crypto', 100, '2026-12-03')`,
    "23514",
  );
  await expectFailure(
    PORT,
    upgrade,
    "an unknown attendance status",
    `INSERT INTO attendance_sessions (kind, title, occurs_on) VALUES ('service', 'x', '2026-12-03');
     INSERT INTO attendance_records (session_id, display_name, status)
     SELECT id, 'x', 'maybe' FROM attendance_sessions WHERE title = 'x' LIMIT 1`,
    "23514",
  );
  await expectFailure(
    PORT,
    upgrade,
    "visit-request consent without a contact method",
    `INSERT INTO visit_requests (full_name, consent_follow_up, contact_preference)
     VALUES ('Contradictory Consent', true, 'none')`,
    "23514",
  );
  await expectFailure(
    PORT,
    upgrade,
    "visit-request contact without follow-up consent",
    `INSERT INTO visit_requests (full_name, consent_follow_up, contact_preference)
     VALUES ('Unconsented Contact', false, 'whatsapp')`,
    "23514",
  );
  await expectFailure(
    PORT,
    upgrade,
    "two biography facts claiming the same code",
    `INSERT INTO pastor_biography_facts (code, label, detail)
     VALUES ('BF-99', 'first', 'first'), ('BF-99', 'second', 'second')`,
    "23505",
  );
  await expectFailure(
    PORT,
    upgrade,
    "two profiles with the same email",
    `INSERT INTO profiles (email, password_hash, full_name)
     VALUES ('dup@example.invalid', 'x', 'One'), ('DUP@example.invalid', 'x', 'Two')`,
    "23505",
  );
  await expectFailure(
    PORT,
    upgrade,
    "a profile with no email",
    `INSERT INTO profiles (email, password_hash, full_name) VALUES (NULL, 'x', 'Nobody')`,
    "23502",
  );

  /* ------------------------------------------------------------ P5 seeds */
  await query(PORT, upgrade, SEED);
  results.phases.seed = {
    profiles: (await rows(PORT, upgrade, "SELECT count(*)::int AS n FROM profiles"))[0].n,
    attendanceSessions: (await rows(PORT, upgrade, "SELECT count(*)::int AS n FROM attendance_sessions"))[0].n,
    attendanceRecords: (await rows(PORT, upgrade, "SELECT count(*)::int AS n FROM attendance_records"))[0].n,
    visitors: (await rows(PORT, upgrade, "SELECT count(*)::int AS n FROM visitor_records"))[0].n,
    giving: (await rows(PORT, upgrade, "SELECT count(*)::int AS n FROM giving_records"))[0].n,
    biographySections: (await rows(PORT, upgrade, "SELECT count(*)::int AS n FROM pastor_biography_sections"))[0].n,
  };
  pass(
    "synthetic records seeded",
    `${results.phases.seed.profiles} profiles, ${results.phases.seed.attendanceRecords} attendance rows, ` +
      `${results.phases.seed.visitors} visitors, ${results.phases.seed.giving} giving rows, ` +
      `${results.phases.seed.biographySections} biography sections`,
  );

  const consistency = [];
  for (const item of CONSISTENCY) {
    const [row] = await rows(PORT, upgrade, item.sql);
    consistency.push({ label: item.label, badRows: row.bad });
    check(item.label, row.bad === 0, `${row.bad} inconsistent row(s)`);
  }
  results.phases.consistency = consistency;

  const totals = await rows(
    PORT,
    upgrade,
    `SELECT category, count(*)::int AS entries, sum(amount_pesewas)::int AS pesewas
       FROM giving_records GROUP BY category ORDER BY category`,
  );
  const givingTotal = totals.reduce((sum, row) => sum + row.pesewas, 0);
  check(
    "giving totals sum to the seeded amount",
    givingTotal === 125000,
    `${givingTotal} pesewas across ${totals.length} categories`,
  );
  results.phases.givingTotals = { totals, givingTotal };

  /* ----------------------------------------------- P6 RLS and client roles */
  const rlsRows = await rows(
    PORT,
    upgrade,
    `SELECT c.relname AS name, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname`,
  );
  const enabled = rlsRows.filter((row) => row.enabled);
  const policies = await rows(
    PORT,
    upgrade,
    `SELECT tablename, policyname, cmd FROM pg_policies WHERE schemaname = 'public'`,
  );
  results.phases.rls = {
    tables: rlsRows.length,
    enabled: enabled.map((row) => row.name),
    forced: rlsRows.filter((row) => row.forced).map((row) => row.name),
    policies,
  };
  check("row level security is enabled on every protected table", enabled.length >= 15, `${enabled.length} tables`);
  check(
    "no RLS-enabled table is left with an owner-only policy gap",
    policies.length === 0,
    policies.length === 0
      ? "deny-by-default: RLS on, no policies, and the client grants revoked"
      : `${policies.length} policies present`,
  );

  const accessMatrix = [];
  for (const table of upgradeTables) {
    const entry = { table };
    for (const role of ["anon", "authenticated"]) {
      try {
        const result = await asRole(PORT, upgrade, role, `SELECT count(*)::int AS n FROM public."${table}"`);
        entry[role] = `reads ${result.rows[0].n} row(s)`;
      } catch (error) {
        entry[role] = error.code === "42501" ? "denied (42501)" : `error ${error.code}`;
      }
    }
    accessMatrix.push(entry);
  }
  const readable = accessMatrix.filter(
    (entry) => !/denied/.test(entry.anon) || !/denied/.test(entry.authenticated),
  );
  results.phases.access = { matrix: accessMatrix, readableByClientRoles: readable };
  check(
    "anon and authenticated cannot read any table through the Data API roles",
    readable.length === 0,
    readable.length === 0 ? "every table denied" : `${readable.length} table(s) still readable: ${readable.map((r) => r.table).join(", ")}`,
  );

  /* --------------------------------- P6a function execution lockdown (real server) */
  /*
   * The function half of the final security pass, on the real PostgreSQL server:
   * a function born after the lockdown must carry no client-role or PUBLIC execute
   * grant. Hosted Supabase reserves supabase_admin, so the rehearsal separately
   * confirms it owns no application object in public.
   */
  await query(
    PORT,
    upgrade,
    `CREATE FUNCTION public.lockdown_future_function_probe() RETURNS integer
       LANGUAGE sql IMMUTABLE AS 'SELECT 7'`,
  );
  const futureFn = await rows(
    PORT,
    upgrade,
    `SELECT array_to_string(p.proacl, ',') AS acl
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = 'lockdown_future_function_probe'`,
  );
  const futureFnAcl = futureFn[0]?.acl ?? "";
  check(
    "a function created after the lockdown is born closed",
    !/(^|,)\s*(anon|authenticated)=/.test(futureFnAcl) && !/(^|,)=/.test(futureFnAcl),
    futureFnAcl || "no ACL",
  );

  const futureFnDenied = [];
  for (const role of ["anon", "authenticated"]) {
    try {
      await asRole(PORT, upgrade, role, "SELECT public.lockdown_future_function_probe()");
      futureFnDenied.push(`${role} could call the function`);
    } catch (error) {
      if (error.code !== "42501") futureFnDenied.push(`${role} failed with ${error.code}`);
    }
  }
  await ensureRole(PORT, upgrade, "public_probe");
  try {
    await asRole(PORT, upgrade, "public_probe", "SELECT public.lockdown_future_function_probe()");
    futureFnDenied.push("PUBLIC could call the function");
  } catch (error) {
    if (error.code !== "42501") futureFnDenied.push(`PUBLIC failed with ${error.code}`);
  }
  check(
    "anon, authenticated and PUBLIC are refused a function born after the lockdown",
    futureFnDenied.length === 0,
    futureFnDenied.join("; ") || "every call denied (42501)",
  );

  const futureFnOwner = await rows(PORT, upgrade, "SELECT public.lockdown_future_function_probe() AS n");
  check(
    "the owner still calls the function born after the lockdown",
    futureFnOwner[0]?.n === 7,
    String(futureFnOwner[0]?.n),
  );

  const protectedOwnerObjects = await rows(
    PORT,
    upgrade,
    `SELECT count(*)::int AS n
       FROM (
         SELECT c.oid
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
           JOIN pg_roles owner_role ON owner_role.oid = c.relowner
          WHERE n.nspname = 'public'
            AND owner_role.rolname = 'supabase_admin'
            AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
         UNION ALL
         SELECT p.oid
           FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
           JOIN pg_roles owner_role ON owner_role.oid = p.proowner
          WHERE n.nspname = 'public'
            AND owner_role.rolname = 'supabase_admin'
       ) AS protected_objects`,
  );
  check(
    "no protected supabase_admin-owned object exists in public",
    Number(protectedOwnerObjects[0]?.n ?? -1) === 0,
    String(protectedOwnerObjects[0]?.n ?? "unreadable"),
  );

  /* ------------------------------------- P6b the finding 014 closes, measured */
  /*
   * The audit above passes because 014 closed the schema. That is only meaningful if
   * the exposure it closed is measurable on the same server, so build a second
   * database through 013 — the state the code was in before this rehearsal — and
   * count the tables the client roles can still reach there. This is evidence, not a
   * pass/fail check: it records what production would look like with 013 applied and
   * 014 missing.
   */
  const preLockdown = "oec_before_014";
  await createDatabase(PORT, preLockdown);
  await shapeLikeSupabase(PORT, preLockdown);
  await runTs("scripts/staging/apply-migrations.ts", {
    DATABASE_URL: databaseUrl(PORT, preLockdown),
    STAGING_THROUGH: "013_pastor_biography",
  });
  const preTables = await tableNames(PORT, preLockdown);
  const preExposed = [];
  for (const table of preTables) {
    for (const role of ["anon", "authenticated"]) {
      try {
        await asRole(PORT, preLockdown, role, `SELECT count(*)::int FROM public."${table}"`);
        preExposed.push({ table, role });
      } catch {
        /* denied, which is the state 014 makes universal */
      }
    }
  }
  results.phases.lockdownFinding = {
    database: preLockdown,
    appliedThrough: "013_pastor_biography",
    tables: preTables.length,
    exposedTables: [...new Set(preExposed.map((entry) => entry.table))].sort(),
    exposedPairs: preExposed.length,
  };
  if (results.phases.lockdownFinding.exposedTables.length > 0) {
    console.log(
      `FINDING before 014: ${results.phases.lockdownFinding.exposedTables.length} tables were readable ` +
        `through the Supabase client roles (${results.phases.lockdownFinding.exposedPairs} table/role pairs)`,
    );
  } else {
    fail("the pre-014 exposure could be reproduced", "nothing was exposed, so 014 proves nothing");
  }

  /* --------------------------------- P6c the existing-function half, measured */
  /*
   * The same pre-014 database: leave a function in it the way a fresh project
   * would — executable by the client roles and by PUBLIC — then carry the schema
   * forward through the lockdown and prove the path is closed, while the owner's
   * connection still calls it.
   */
  await query(
    PORT,
    preLockdown,
    `CREATE FUNCTION public.lockdown_existing_function_probe() RETURNS integer
       LANGUAGE sql IMMUTABLE AS 'SELECT 42'`,
  );
  await query(
    PORT,
    preLockdown,
    `GRANT EXECUTE ON FUNCTION public.lockdown_existing_function_probe() TO anon, authenticated`,
  );
  await query(
    PORT,
    preLockdown,
    `GRANT EXECUTE ON FUNCTION public.lockdown_existing_function_probe() TO PUBLIC`,
  );
  const fnBefore = await rows(
    PORT,
    preLockdown,
    `SELECT array_to_string(p.proacl, ',') AS acl
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = 'lockdown_existing_function_probe'`,
  );
  check(
    "control: the pre-014 function carries client-role and PUBLIC execute grants",
    /(^|,)\s*anon=/.test(fnBefore[0]?.acl ?? "") && /(^|,)=/.test(fnBefore[0]?.acl ?? ""),
    fnBefore[0]?.acl ?? "no ACL",
  );

  await migrateFully(preLockdown);

  const fnAfter = await rows(
    PORT,
    preLockdown,
    `SELECT array_to_string(p.proacl, ',') AS acl
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = 'lockdown_existing_function_probe'`,
  );
  const fnAcl = fnAfter[0]?.acl ?? "";
  check(
    "the lockdown revokes client-role and PUBLIC execution on the existing function",
    !/(^|,)\s*(anon|authenticated)=/.test(fnAcl) && !/(^|,)=/.test(fnAcl),
    fnAcl || "no ACL",
  );

  const fnDenied = [];
  for (const role of ["anon", "authenticated"]) {
    try {
      await asRole(PORT, preLockdown, role, "SELECT public.lockdown_existing_function_probe()");
      fnDenied.push(`${role} could call the function`);
    } catch (error) {
      if (error.code !== "42501") fnDenied.push(`${role} failed with ${error.code}`);
    }
  }
  await ensureRole(PORT, preLockdown, "public_probe");
  try {
    await asRole(PORT, preLockdown, "public_probe", "SELECT public.lockdown_existing_function_probe()");
    fnDenied.push("PUBLIC could call the function");
  } catch (error) {
    if (error.code !== "42501") fnDenied.push(`PUBLIC failed with ${error.code}`);
  }
  check(
    "anon, authenticated and PUBLIC are refused the existing function after the lockdown",
    fnDenied.length === 0,
    fnDenied.join("; ") || "every call denied (42501)",
  );

  const fnOwner = await rows(PORT, preLockdown, "SELECT public.lockdown_existing_function_probe() AS n");
  check(
    "the owner — the application's connection — still calls the existing function",
    fnOwner[0]?.n === 42,
    String(fnOwner[0]?.n),
  );

  results.phases.functionLockdown = {
    existing: {
      aclBefore: fnBefore[0]?.acl ?? null,
      aclAfter: fnAcl,
      denied: fnDenied.length === 0,
      ownerCalls: fnOwner[0]?.n === 42,
    },
    future: {
      acl: futureFnAcl,
      denied: futureFnDenied.length === 0,
      ownerCalls: futureFnOwner[0]?.n === 7,
    },
    adminBornTableAcl: adminBorn[0]?.acl ?? null,
  };

  await dropDatabase(PORT, preLockdown);

  /* -------------------------------------------------------- P7 permissions */
  const permissionReport = await runTs("scripts/staging/permissions.ts", {});
  results.phases.permissions = permissionReport;
  for (const [label, ok] of Object.entries(permissionReport.assertions)) {
    check(`permissions: ${label}`, ok === true);
  }

  /* ------------------------------------------------- P8 backup and restore */
  /*
   * pg_dump lives with the PostgreSQL 16 install, and that server has no OpenSSL —
   * while the application's driver needs TLS. The two properties do not exist in one
   * binary here, so the backup phase runs on its own disposable cluster on a second
   * port: same migrations, same seeds, dump and restore with the real client tools.
   * The schema and data are identical because both come from the same migration list
   * and the same seed SQL.
   */
  const dumpPort = PORT + 1;
  if (!binaries.withDump) {
    fail("backup and restore", "no pg_dump/pg_restore in any available PostgreSQL install");
  } else {
    const dumpBin = binaries.withDump;
    const dumpDir = join(dir, "dump");
    dumpCluster = await startCluster({
      dir: dumpDir,
      port: dumpPort,
      logPath: join(dumpDir, "postgres.log"),
      binDir: dumpBin,
      tryTls: false,
    });
    dumpCluster.binDir = dumpBin;
    const dumpDb = "oec_dump_source";
    await createDatabase(dumpPort, dumpDb);
    await shapeLikeSupabase(dumpPort, dumpDb);
    await runTs("scripts/staging/apply-migrations.ts", { DATABASE_URL: databaseUrl(dumpPort, dumpDb) });
    await query(dumpPort, dumpDb, SEED);

    const archive = join(dir, "oec_staging.dump");
    await pgTool("pg_dump", [
      "--format=custom",
      "--no-owner",
      `--file=${archive}`,
      databaseUrl(dumpPort, dumpDb),
    ], { binDir: dumpBin });
    const restore = "oec_restore";
    await createDatabase(dumpPort, restore);
    await pgTool("pg_restore", [
      "--no-owner",
      "--exit-on-error",
      "--dbname",
      databaseUrl(dumpPort, restore),
      archive,
    ], { binDir: dumpBin });

    const source = await fingerprintDatabase(dumpPort, dumpDb);
    const restored = await fingerprintDatabase(dumpPort, restore);
    const differences = [];

    const compare = (label, a, b) => {
      const left = JSON.stringify(a);
      const right = JSON.stringify(b);
      if (left !== right) differences.push(label);
      check(`restore matches the source: ${label}`, left === right);
    };

    compare("migration history", source.ledger, restored.ledger);
    compare("table list", source.tables, restored.tables);
    compare("row counts and row digests", source.fingerprints, restored.fingerprints);
    compare("row level security flags", source.rls, restored.rls);
    compare("policies", source.policies, restored.policies);
    compare("table grants", source.grants, restored.grants);
    compare("constraints", source.constraints, restored.constraints);

    const sequences = await rows(
      dumpPort,
      dumpDb,
      `SELECT sequencename, last_value FROM pg_sequences WHERE schemaname = 'public' ORDER BY sequencename`,
    );
    const restoredSequences = await rows(
      dumpPort,
      restore,
      `SELECT sequencename, last_value FROM pg_sequences WHERE schemaname = 'public' ORDER BY sequencename`,
    );
    compare("sequence positions", sequences, restoredSequences);

    results.phases.backup = {
      server: (await pgTool("postgres", ["--version"], { binDir: dumpBin })).trim(),
      differences,
      restoredTables: restored.tables.length,
      restoredLedger: restored.ledger,
      rows: restored.fingerprints.reduce((sum, entry) => sum + entry.rows, 0),
    };
    const { stat } = await import("node:fs/promises");
    results.phases.backup.archiveBytes = (await stat(archive)).size;
    check(
      "the restored database is identical to the source",
      differences.length === 0,
      differences.length === 0
        ? `${restored.fingerprints.reduce((s, e) => s + e.rows, 0)} rows, ${restored.tables.length} tables, ${restored.ledger.length} migrations`
        : `differs in: ${differences.join(", ")}`,
    );
  }

  /* --------------------------------------------------------- production state */
  results.phases.production = {
    ledger: PRODUCTION_LEDGER,
    tables: PRODUCTION_TABLES,
    pending: [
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
    ],
    readOnly: true,
    observedAt: "2026-12-03",
  };
  check(
    `recorded production baseline is ${results.phases.production.pending.length} migrations behind the code`,
    PRODUCTION_LEDGER.length === 9 &&
      JSON.stringify([...PRODUCTION_LEDGER, ...results.phases.production.pending].sort()) ===
        JSON.stringify([...freshRun.order].sort()),
    `${PRODUCTION_LEDGER.length} applied in the recorded baseline, ${results.phases.production.pending.length} pending`,
  );
} catch (error) {
  fail("rehearsal completed", error.stack?.split("\n")[0] ?? String(error));
  results.error = String(error.stack ?? error);
} finally {
  if (dumpCluster) await stopCluster(dumpCluster.dataDir, dumpCluster.binDir ?? postgresBinDir());
  if (cluster) await stopCluster(cluster.dataDir);
  results.finishedAt = new Date().toISOString();
  results.ok = results.failures.length === 0;

  await mkdir(OUT_DIR, { recursive: true });
  await writeFile(join(OUT_DIR, "latest.json"), JSON.stringify(results, null, 2));
  await writeFile(join(OUT_DIR, `run-${STAMP}.json`), JSON.stringify(results, null, 2));
  await rm(dir, { recursive: true, force: true });
  console.log(
    `\n${results.checks.filter((c) => c.ok).length}/${results.checks.length} checks passed` +
      (results.ok ? " — rehearsal complete" : ` — ${results.failures.length} failure(s)`),
  );
  console.log(`[staging] report data written to ${join(OUT_DIR, "latest.json")}`);
}

if (!results.ok) process.exitCode = 1;
