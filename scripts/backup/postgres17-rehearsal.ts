/**
 * PostgreSQL 17 backup rehearsal harness.
 *
 * Builds a disposable, synthetic database at the same nine-migration state as the OECI
 * production ledger, runs the real `npm run db:release-check` against it, then drives the
 * shared backup engine (`runRoundTrip`) end to end and requires a zero-difference catalog
 * comparison.
 *
 * Import-safe: importing this module connects to nothing and runs nothing. `main()` only
 * runs when the file is executed directly.
 *
 * Nothing here touches production. There is no fallback to DATABASE_URL, POSTGRES_URL,
 * Supabase settings or .env files — the rehearsal admin connection must be given
 * explicitly and must be loopback.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { MIGRATIONS, type MigrationStep } from "@/lib/db/schema";
import { runRoundTrip } from "@/lib/backup/engine";

/** The exact nine-migration baseline. Pending migrations are deliberately absent. */
export const BASELINE_MIGRATIONS = [
  "002_core",
  "003_engagement",
  "004_addenda",
  "005_content_integrity",
  "006_prayer_privacy",
  "007_owner_recovery",
  "008_event_media",
  "009_media_upload_sessions",
  "011_programme_confirmation",
] as const;

/*
 * Must stay identical to `RELEASE_MIGRATIONS` in `src/lib/db/release-check.ts`.
 * `assertReleaseCheck` below enforces that: if the two lists disagree the
 * rehearsal refuses to run, because a rehearsal that verifies a different
 * release set than the one that would be applied is worse than no rehearsal.
 *
 * `017_announcement_revision` and `019_service_and_visitor_integration` add columns
 * or indexes but no tables. `018_payments_google_auth_password_reset` adds the
 * payments/Google-auth tables, and `020_media_promotions` adds campaign and placement
 * tables, with their own RLS and client-role revocation. Every new migration is pending
 * here; this baseline-only harness refuses to apply any of them.
 */
export const PENDING_MIGRATIONS = [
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
] as const;

export const REQUIRED_ROLES = ["anon", "authenticated", "service_role"] as const;

/** Column shapes that only exist before 010 and 012. */
export const PRE_010_ABSENT = ["reference", "category", "assigned_to"] as const;
export const PRE_012_ABSENT = ["author_name", "status"] as const;

const FORBIDDEN_HOST_MARKERS = ["supabase", "pooler", "oeci", "amazonaws", "azure", "neon.tech", "render.com"];

export class RehearsalRefusal extends Error {}

export function refuse(message: string): never {
  throw new RehearsalRefusal(message);
}

/** A run id that is a safe PostgreSQL identifier fragment: lowercase, short, no dashes. */
export function runId(seed: string = randomUUID()): string {
  return seed.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 12) || "run";
}

export function databaseNames(id: string): { source: string; verify: string } {
  if (!/^[a-z0-9]{1,16}$/.test(id)) refuse("the run id is not a safe identifier fragment");
  const source = `oeci_src_${id}`;
  const verify = `oeci_verify_${id}`;
  for (const name of [source, verify]) {
    if (name.length > 63) refuse(`the database name ${name} exceeds PostgreSQL's identifier limit`);
    if (!/^[a-z][a-z0-9_]*$/.test(name)) refuse(`the database name ${name} is not a safe identifier`);
  }
  if (source === verify) refuse("the source and verification databases must differ");
  return { source, verify };
}

/** Quoting for identifiers is centralised so no unchecked name ever reaches SQL text. */
export function quoteIdentifier(name: string): string {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(name)) refuse(`refusing to quote a suspicious identifier: ${name}`);
  return `"${name}"`;
}

export type RehearsalConnection = { host: string; port: number; user: string; database: string; caPem: string };

/**
 * Validates the rehearsal admin connection. Loopback only, port 5432 only, the local test
 * administrator only, TLS with a supplied CA only, and no visible Supabase/pooler/hosted
 * markers anywhere in the URL.
 */
export function assertRehearsalConnection(raw: string | undefined, caPem: string | undefined): RehearsalConnection {
  if (!raw) refuse("OECI_REHEARSAL_ADMIN_URL is required; there is no fallback to any application connection");
  if (!caPem) refuse("OECI_REHEARSAL_CA_PEM is required; TLS verification cannot be skipped");

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    refuse("the rehearsal admin URL is not a valid URL");
  }
  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") refuse("the rehearsal admin URL must be a postgres URL");

  const host = url.hostname.toLowerCase();
  const lower = raw.toLowerCase();
  for (const marker of FORBIDDEN_HOST_MARKERS) {
    if (lower.includes(marker)) refuse(`the rehearsal admin URL mentions "${marker}"; only the local test cluster is allowed`);
  }
  if (host !== "127.0.0.1") refuse(`the rehearsal admin URL must use 127.0.0.1, not ${host}`);
  const port = Number(url.port || "5432");
  if (port !== 5432) refuse("the rehearsal cluster must listen on 5432, which is what the restore engine targets");
  if ((url.username || "") !== "postgres") refuse("the rehearsal cluster must be administered as postgres");
  const database = (url.pathname || "/").replace(/^\//, "");
  if (database !== "postgres") refuse("the rehearsal admin connection must use the postgres database");
  if (/sslmode=(disable|allow|prefer)/.test(lower)) refuse("TLS cannot be downgraded; verify-full is required");
  if (url.password) refuse("the rehearsal admin URL must not carry a password");

  return { host, port, user: "postgres", database, caPem };
}

/** libpq environment for the rehearsal cluster: verification on, the supplied CA only. */
export function rehearsalEnvironment(connection: RehearsalConnection, caPath: string, database: string): Record<string, string> {
  return {
    PGHOST: connection.host,
    PGPORT: String(connection.port),
    PGUSER: connection.user,
    PGDATABASE: database,
    PGSSLMODE: "verify-full",
    PGSSLROOTCERT: caPath,
    PGCONNECT_TIMEOUT: "15",
  };
}

export function assertServerVersion(raw: string): number {
  const major = Number(raw.trim().split(".")[0]);
  if (!Number.isInteger(major) || major !== 17) refuse(`the rehearsal server is PostgreSQL ${raw.trim()}, not 17`);
  return major;
}

export function assertToolVersion(tool: "pg_dump" | "pg_restore", versionLine: string): number {
  const match = versionLine.match(/(\d+)\./);
  if (!match) refuse(`${tool} did not report a version: ${versionLine.trim().slice(0, 80)}`);
  const major = Number(match[1]);
  if (major !== 17) refuse(`${tool} is major version ${major}, not 17`);
  return major;
}

/**
 * The baseline is a selection from the real MIGRATIONS array, never a copy of its SQL, and
 * its order is the canonical order the array defines.
 */
export function selectBaseline(migrations: MigrationStep[] = MIGRATIONS): MigrationStep[] {
  const wanted = BASELINE_MIGRATIONS as readonly string[];
  const known = new Map(migrations.map((m) => [m.name.replace(/\.sql$/, ""), m]));
  const missing = wanted.filter((name) => !known.has(name));
  if (missing.length) refuse(`the schema no longer defines baseline migrations: ${missing.join(", ")}`);
  for (const excluded of PENDING_MIGRATIONS) {
    if (!known.has(excluded)) refuse(`the pending set is out of date: ${excluded} is not defined in the schema`);
  }
  const baseline = wanted.map((name) => known.get(name)!);
  const order = baseline.map((m) => m.name.replace(/\.sql$/, ""));
  if (order.join(",") !== wanted.join(",")) refuse("the baseline order does not match the canonical order");
  return baseline;
}

export function assertLedger(recorded: string[]): void {
  const expected = BASELINE_MIGRATIONS as readonly string[];
  const extra = recorded.filter((name) => !expected.includes(name));
  const missing = expected.filter((name) => !recorded.includes(name));
  if (extra.length || missing.length || recorded.length !== expected.length) {
    refuse(`the ledger does not hold exactly the nine baseline migrations (extra: ${extra.join(",") || "none"}; missing: ${missing.join(",") || "none"})`);
  }
}

/** Guards for the release check's verdict: nine applied, exactly the pending set. */
export function assertReleaseCheck(pending: string[]): void {
  const expected = PENDING_MIGRATIONS as readonly string[];
  const sorted = [...pending].sort().join(",");
  if (sorted !== [...expected].sort().join(",")) {
    refuse(`the release check must report exactly ${expected.join(", ")}; it reported ${pending.join(", ") || "nothing"}`);
  }
}

/** The Node driver owns TLS through DB_SSL_CA; SSL query parameters are rejected by env.ts. */
export function nodeDatabaseUrl(connection: RehearsalConnection, database: string): string {
  return `postgresql://${connection.user}@${connection.host}:${connection.port}/${database}`;
}

/** A deliberate child environment: no inherited production database settings. */
export function releaseCheckEnvironment(connection: RehearsalConnection, database: string): Record<string, string> {
  const keep = ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "CI", "npm_config_cache"];
  const env: Record<string, string> = {};
  for (const key of keep) if (process.env[key]) env[key] = process.env[key]!;
  return {
    ...env,
    DB_DRIVER: "postgres",
    DATABASE_URL: nodeDatabaseUrl(connection, database),
    DB_SSL_CA: connection.caPem,
    DB_SSL_NO_VERIFY: "false",
    NODE_ENV: "test",
  };
}

/** The exact attributes each Supabase-style role must carry in the rehearsal cluster. */
export const ROLE_ATTRIBUTES: Record<string, { bypassrls: boolean }> = {
  anon: { bypassrls: false },
  authenticated: { bypassrls: false },
  service_role: { bypassrls: true },
};

export type RoleRow = {
  rolname: string; rolsuper: boolean; rolcanlogin: boolean; rolinherit: boolean;
  rolcreatedb: boolean; rolcreaterole: boolean; rolreplication: boolean;
  rolbypassrls: boolean; has_password: boolean;
};

export const ROLE_QUERY =
  "SELECT rolname, rolsuper, rolcanlogin, rolinherit, rolcreatedb, rolcreaterole, " +
  "rolreplication, rolbypassrls, rolpassword IS NOT NULL FROM pg_authid WHERE rolname IN ('anon','authenticated','service_role')";

/** A mismatch is named attribute by attribute, so a failure explains itself. */
export function roleMismatches(row: RoleRow): string[] {
  const expected = ROLE_ATTRIBUTES[row.rolname];
  if (!expected) return [`${row.rolname} is not a rehearsal role`];
  const problems: string[] = [];
  const want = (flag: boolean, value: boolean, label: string) => {
    if (value !== flag) problems.push(`${row.rolname}.${label} is ${value}, expected ${flag}`);
  };
  want(false, row.rolsuper, "rolsuper");
  want(false, row.rolcanlogin, "rolcanlogin");
  want(false, row.rolinherit, "rolinherit");
  want(false, row.rolcreatedb, "rolcreatedb");
  want(false, row.rolcreaterole, "rolcreaterole");
  want(false, row.rolreplication, "rolreplication");
  want(expected.bypassrls, row.rolbypassrls, "rolbypassrls");
  if (row.has_password) problems.push(`${row.rolname} has a password, expected none`);
  return problems;
}

export type RolePlan = { create: string[]; reuse: string[] };

/**
 * Decides what to do with the three roles. A pre-existing role with exactly the right
 * attributes is reused and never altered; anything else is refused, because silently
 * rewriting a cluster role is not something a rehearsal should do.
 */
export function planRoles(existing: RoleRow[]): RolePlan {
  const create: string[] = [];
  const reuse: string[] = [];
  for (const name of REQUIRED_ROLES) {
    const row = existing.find((r) => r.rolname === name);
    if (!row) { create.push(name); continue; }
    const problems = roleMismatches(row);
    if (problems.length) refuse(`the existing role ${name} does not match: ${problems.join("; ")}`);
    reuse.push(name);
  }
  return { create, reuse };
}

export function createRoleSql(name: string): string {
  const expected = ROLE_ATTRIBUTES[name];
  if (!expected) refuse(`${name} is not a rehearsal role`);
  return `CREATE ROLE ${quoteIdentifier(name)} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION ${expected.bypassrls ? "BYPASSRLS" : "NOBYPASSRLS"}`;
}

/** Ownership of a run's roles: only these may ever be dropped by cleanup. */
export function ownedRoles(plan: RolePlan): string[] {
  return [...plan.create];
}

/**
 * Supabase-style exposure for the nine-migration baseline: the client roles hold table
 * and sequence privileges in `public`, and the defaults apply to everything the migration
 * owner creates. Migration 014 is what narrows this; without it the exposure stays broad.
 */
export function privilegeStatements(owner: string): string[] {
  const role = quoteIdentifier(owner);
  const statements = [`GRANT USAGE, CREATE ON SCHEMA public TO anon, authenticated, service_role`];
  for (const grantee of ["anon", "authenticated", "service_role"]) {
    statements.push(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${grantee}`);
    statements.push(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${grantee}`);
    statements.push(`ALTER DEFAULT PRIVILEGES FOR ROLE ${role} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${grantee}`);
    statements.push(`ALTER DEFAULT PRIVILEGES FOR ROLE ${role} IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${grantee}`);
  }
  return statements;
}

/** Same table the real migration runner creates, and outside any migration transaction. */
export const LEDGER_DDL =
  "CREATE TABLE IF NOT EXISTS public.schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())";

function sqlLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * One psql command per migration: the complete batch, the ledger row, and `-1` so both
 * commit together or neither does. Never split: a migration that half-applies and records
 * itself is exactly the failure this rehearsal exists to catch.
 */
export function migrationCommand(migration: MigrationStep, applied: string[]): { args: string[]; sql: string } {
  const name = migration.name.replace(/\.sql$/, "");
  if ((PENDING_MIGRATIONS as readonly string[]).includes(name)) refuse(`refusing to apply pending migration ${name}`);
  if (!(BASELINE_MIGRATIONS as readonly string[]).includes(name)) refuse(`refusing to apply ${name}: not in the baseline`);
  if (applied.includes(name)) refuse(`refusing to apply ${name} twice`);
  const sql = `${migration.sql.trimEnd()}\n;\nINSERT INTO public.schema_migrations (name) VALUES (${sqlLiteral(name)});`;
  return { sql, args: ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-1", "-c", sql] };
}

export function parseLedger(stdout: string): string[] {
  return stdout.split("\n").map((line) => line.trim()).filter(Boolean);
}

/**
 * Reads the real release-check output. Anything unparseable is a failure: a rehearsal that
 * cannot read its own evidence has not produced evidence.
 */
export function parseReleaseCheck(output: string): { recorded: number; pending: string[] } {
  const ledgerMatch = output.match(/ledger:\s*(\d+)\s+migration\(s\)\s+recorded/i);
  if (!ledgerMatch) refuse("the release check did not report a ledger line");
  const recorded = Number(ledgerMatch[1]);
  if (recorded !== 9) refuse(`the release check reported ${recorded} recorded migrations, expected 9`);

  const pendingMatch = output.match(/^\s*pending:\s*(.*)$/im);
  if (!pendingMatch) refuse("the release check did not report a pending line");
  const raw = pendingMatch[1].trim();
  if (!raw || /^none\.?$/i.test(raw)) refuse("the release check reported no pending migrations, expected the pending set");

  /* Every name is kept, including unexpected ones: filtering would let a surprise migration pass. */
  const pending = raw.split(",").map((name) => name.trim()).filter(Boolean);
  const malformed = pending.filter((name) => !/^\d{3}_[a-z0-9_]+$/.test(name.replace(/\.sql$/, "")));
  if (malformed.length) refuse(`the release check reported a malformed migration name: ${malformed.join(", ")}`);
  const duplicates = pending.filter((name, index) => pending.indexOf(name) !== index);
  if (duplicates.length) refuse(`the release check reported a duplicate pending migration: ${duplicates.join(", ")}`);

  assertReleaseCheck(pending);
  return { recorded, pending };
}

export const CONTACT_MESSAGE_ID = "11111111-1111-4111-8111-111111111111";
export const TESTIMONY_ID = "22222222-2222-4222-8222-222222222222";

/** Only columns that exist at the nine-migration baseline; 010 and 012 columns omitted. */
export function fixtureStatements(): string[] {
  return [
    `INSERT INTO public.contact_messages (id, full_name, email, subject, message) VALUES ` +
      `('${CONTACT_MESSAGE_ID}', 'Synthetic Rehearsal Sender', 'rehearsal@example.invalid', ` +
      `'Synthetic rehearsal enquiry', 'Synthetic message body created by the backup rehearsal.')`,
    `INSERT INTO public.testimonies (id, member_name, title, body, consent_given, is_published) VALUES ` +
      `('${TESTIMONY_ID}', 'Synthetic Rehearsal Member', 'Synthetic rehearsal testimony', ` +
      `'Synthetic testimony body used to exercise the pre-012 shape.', true, false)`,
  ];
}

export const TABLE_COLUMNS: Record<string, string[]> = {
  contact_messages: ["reference", "category", "assigned_to"],
  testimonies: ["author_name", "status"],
};

/** A missing table must never look like a passing shape assertion. */
export function assertTablesPresent(tables: string[]): void {
  for (const table of Object.keys(TABLE_COLUMNS)) {
    if (!tables.includes(table)) refuse(`the synthetic database has no ${table} table, so its shape cannot be asserted`);
  }
}

export function assertAbsentColumns(actual: Record<string, string[]>, expected: Record<string, string[]> = TABLE_COLUMNS): void {
  assertTablesPresent(Object.keys(actual));
  const problems: string[] = [];
  for (const [table, forbidden] of Object.entries(expected)) {
    for (const column of forbidden) {
      if (actual[table]?.includes(column)) problems.push(`${table}.${column} exists but must not before the later migration`);
    }
  }
  if (problems.length) refuse(problems.join("; "));
}

export function assertFixtureRows(output: string, id: string, label: string): void {
  const rows = parseLedger(output);
  if (rows.length === 0) refuse(`the ${label} fixture is missing`);
  if (rows.length > 1) refuse(`the ${label} fixture appears ${rows.length} times`);
  if (rows[0] !== id) refuse(`the ${label} fixture has id ${rows[0]}, expected ${id}`);
}

/**
 * Ownership ledger for one run. Nothing enters it until the resource actually exists, and
 * only what is in it may ever be removed.
 */
export class RunResources {
  readonly databases: string[] = [];
  readonly roles: string[] = [];
  tempDir: string | null = null;

  databaseCreated(name: string) { this.databases.push(name); }
  roleCreated(name: string) { this.roles.push(name); }
  directoryCreated(path: string) { this.tempDir = path; }
}

export type CleanupResult = { droppedDatabases: string[]; droppedRoles: string[]; errors: Error[] };

/**
 * Order matters: databases first, and roles only once both databases are confirmed gone,
 * because a role can still own objects in a database that failed to drop.
 */
export async function cleanupResources(
  resources: RunResources,
  dropDatabase: (name: string) => Promise<boolean>,
  dropRole: (name: string) => Promise<boolean>,
  removeDirectory: (path: string) => boolean,
): Promise<CleanupResult> {
  const result: CleanupResult = { droppedDatabases: [], droppedRoles: [], errors: [] };

  for (const name of [...resources.databases].reverse()) {
    try {
      if (await dropDatabase(name)) result.droppedDatabases.push(name);
      else result.errors.push(new Error(`the database ${name} could not be dropped`));
    } catch (error) {
      result.errors.push(error instanceof Error ? error : new Error(String(error)));
    }
  }

  const allDatabasesGone = result.droppedDatabases.length === resources.databases.length;
  if (allDatabasesGone) {
    for (const name of [...resources.roles].reverse()) {
      try {
        if (await dropRole(name)) result.droppedRoles.push(name);
        else result.errors.push(new Error(`the role ${name} could not be dropped`));
      } catch (error) {
        result.errors.push(error instanceof Error ? error : new Error(String(error)));
      }
    }
  } else if (resources.roles.length) {
    result.errors.push(new Error("roles owned by this run were left in place because a database could not be dropped"));
  }

  if (resources.tempDir) {
    try {
      if (!removeDirectory(resources.tempDir)) result.errors.push(new Error(`the temporary directory ${resources.tempDir} could not be removed`));
    } catch (error) {
      result.errors.push(error instanceof Error ? error : new Error(String(error)));
    }
  }

  return result;
}

export function cleanupFailure(result: CleanupResult, primary?: unknown): Error {
  const failures = [...result.errors];
  if (primary) failures.unshift(primary instanceof Error ? primary : new Error(String(primary)));
  if (failures.length === 1) return failures[0];
  return new AggregateError(failures, `the rehearsal failed and ${result.errors.length} cleanup step(s) also failed`);
}

/** Exclusive creation: an existing directory is refused rather than reused and later deleted. */
export function tempWorkDir(id: string): string {
  const dir = join(tmpdir(), `oeci-rehearsal-${id}`);
  if (existsSync(dir)) refuse(`the temporary directory ${dir} already exists; refusing to reuse it`);
  mkdirSync(dir, { mode: 0o700 });
  if (!statSync(dir).isDirectory()) refuse(`the temporary workspace ${dir} was not created`);
  return dir;
}

export async function run(command: string, args: string[], env: Record<string, string> = {}, input?: string, inherit = true) {
  return await new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(command, args, { env: (inherit ? { ...process.env, ...env } : { ...env }) as NodeJS.ProcessEnv, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (c) => (stdout += c));
    child.stderr?.on("data", (c) => (stderr += c));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    if (input !== undefined) child.stdin?.end(input);
  });
}

export type RehearsalReport = {
  runId: string;
  databases: { source: string; verify: string };
  serverVersion: string;
  pgDumpVersion: string;
  pgRestoreVersion: string;
  tlsVerified: boolean;
  ledger: string[];
  pending: string[];
  releaseCheckOutput: string;
  archiveBytes: number;
  ciphertextBytes: number;
  differences: number;
  seconds: number;
};

/**
 * The rehearsal itself. Every stage reports its own failure, cleanup runs in `finally`,
 * and only databases whose names this run generated are dropped.
 */
export async function main(): Promise<RehearsalReport> {
  const started = Date.now();
  const connection = assertRehearsalConnection(process.env.OECI_REHEARSAL_ADMIN_URL, process.env.OECI_REHEARSAL_CA_PEM);
  const id = runId(process.env.OECI_REHEARSAL_RUN_ID ?? randomUUID());
  const names = databaseNames(id);
  /* Ownership is decided before anything is created; every created resource is recorded
     the moment it exists, so a failure at any later step still cleans it up. */
  const resources = new RunResources();
  const passphrase = randomBytes(32).toString("base64");
  const created: string[] = [];
  let env: Record<string, string> = {};

  const stage = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof RehearsalRefusal) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${name}: ${message}`);
    }
  };

  let primary: unknown;
  try {
    const workDir = tempWorkDir(id);
    resources.directoryCreated(workDir);
    const caPath = join(workDir, "ca.pem");
    writeFileSync(caPath, connection.caPem, { mode: 0o600 });
    env = rehearsalEnvironment(connection, caPath, connection.database);

    const version = await run("psql", ["-X", "-q", "-A", "-t", "-c", "SHOW server_version"], env);
    if (version.code !== 0) throw new Error(`the rehearsal cluster is unreachable: ${version.stderr.trim().slice(0, 200)}`);
    const serverVersion = version.stdout.trim();
    assertServerVersion(serverVersion);

    const ssl = await run("psql", ["-X", "-q", "-A", "-t", "-c", "SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()"], env);
    if (ssl.stdout.trim() !== "t") refuse("the rehearsal session is not encrypted; pg_stat_ssl reports no TLS");

    const dumpVersion = await run("pg_dump", ["--version"], env);
    const restoreVersion = await run("pg_restore", ["--version"], env);
    assertToolVersion("pg_dump", dumpVersion.stdout);
    assertToolVersion("pg_restore", restoreVersion.stdout);

    for (const name of [names.source, names.verify]) {
      const create = await run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", `CREATE DATABASE ${quoteIdentifier(name)}`], env);
      if (create.code !== 0) throw new Error(`creating ${name} failed: ${create.stderr.trim().slice(0, 200)}`);
      created.push(name);
      resources.databaseCreated(name);
    }

    const roles = await stage("roles", async () => {
      const listed = await run("psql", ["-X", "-q", "-A", "-t", "-F", "|", "-c", ROLE_QUERY], env);
      if (listed.code !== 0) throw new Error(`listing cluster roles failed: ${listed.stderr.trim().slice(0, 200)}`);
      const rows: RoleRow[] = listed.stdout.split("\n").map((l) => l.trim()).filter(Boolean).map((line) => {
        const [rolname, rolsuper, rolcanlogin, rolinherit, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, hasPassword] = line.split("|");
        const yes = (v: string) => v === "t";
        return { rolname, rolsuper: yes(rolsuper), rolcanlogin: yes(rolcanlogin), rolinherit: yes(rolinherit),
          rolcreatedb: yes(rolcreatedb), rolcreaterole: yes(rolcreaterole), rolreplication: yes(rolreplication),
          rolbypassrls: yes(rolbypassrls), has_password: yes(hasPassword) };
      });
      const plan = planRoles(rows);
      for (const name of plan.create) {
        const made = await run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", createRoleSql(name)], env);
        if (made.code !== 0) throw new Error(`creating role ${name} failed: ${made.stderr.trim().slice(0, 200)}`);
        resources.roleCreated(name);
      }
      return plan;
    });

    const baseline = selectBaseline();
    const sourceEnv = rehearsalEnvironment(connection, join(String(resources.tempDir), "ca.pem"), names.source);
    await stage("baseline", async () => {
      for (const statement of privilegeStatements(connection.user)) {
        const granted = await run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", statement], sourceEnv);
        if (granted.code !== 0) throw new Error(`privilege setup failed: ${granted.stderr.trim().slice(0, 200)}`);
      }
      const ledger = await run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", LEDGER_DDL], sourceEnv);
      if (ledger.code !== 0) throw new Error(`creating schema_migrations failed: ${ledger.stderr.trim().slice(0, 200)}`);

      /* The nine migrations come first: contact_messages and testimonies do not exist
         before them, so no fixture could be inserted earlier. */
      const applied: string[] = [];
      for (const migration of baseline) {
        const command = migrationCommand(migration, applied);
        const result = await run("psql", command.args, sourceEnv);
        if (result.code !== 0) throw new Error(`${migration.name} failed and was rolled back: ${result.stderr.trim().slice(0, 300)}`);
        applied.push(migration.name.replace(/\.sql$/, ""));
      }
    });

    const ledgerRows = await stage("ledger", async () => {
      const read = await run("psql", ["-X", "-q", "-A", "-t", "-c", "SELECT name FROM public.schema_migrations ORDER BY applied_at"], sourceEnv);
      if (read.code !== 0) throw new Error(`reading schema_migrations failed: ${read.stderr.trim().slice(0, 200)}`);
      const names = parseLedger(read.stdout);
      assertLedger(names);
      return names;
    });

    await stage("fixtures", async () => {
      for (const statement of fixtureStatements()) {
        const inserted = await run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", statement], sourceEnv);
        if (inserted.code !== 0) throw new Error(`fixture insert failed: ${inserted.stderr.trim().slice(0, 200)}`);
      }

      const tables = await run("psql", ["-X", "-q", "-A", "-t", "-c",
        "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('contact_messages','testimonies') ORDER BY table_name"], sourceEnv);
      if (tables.code !== 0) throw new Error(`reading the table list failed: ${tables.stderr.trim().slice(0, 200)}`);
      assertTablesPresent(parseLedger(tables.stdout));

      const columnRows = await run("psql", ["-X", "-q", "-A", "-t", "-F", "|", "-c",
        "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='public' AND table_name IN ('contact_messages','testimonies')"], sourceEnv);
      if (columnRows.code !== 0) throw new Error(`reading the column list failed: ${columnRows.stderr.trim().slice(0, 200)}`);
      const byTable: Record<string, string[]> = {};
      for (const line of parseLedger(columnRows.stdout)) {
        const [table, column] = line.split("|");
        (byTable[table] ??= []).push(column);
      }
      assertAbsentColumns(byTable);

      for (const [id, label] of [[CONTACT_MESSAGE_ID, "contact_messages"], [TESTIMONY_ID, "testimonies"]] as const) {
        const row = await run("psql", ["-X", "-q", "-A", "-t", "-c", `SELECT id FROM public.${label} WHERE id = '${id}'`], sourceEnv);
        if (row.code !== 0) throw new Error(`reading the ${label} fixture failed: ${row.stderr.trim().slice(0, 200)}`);
        assertFixtureRows(row.stdout, id, label);
      }
    });

    const release = await stage("release check", async () => {
      const child = await run("npm", ["run", "db:release-check"], releaseCheckEnvironment(connection, names.source), undefined, false);
      if (child.code !== 0) throw new Error(`db:release-check exited ${child.code}: ${child.stderr.trim().slice(0, 300)}`);
      return child.stdout;
    });

    const releaseCheck = parseReleaseCheck(release);

    const roundTrip = await stage("round trip", async () =>
      await runRoundTrip({
        sourceUrl: `postgresql://postgres@${connection.host}:${connection.port}/${names.source}?sslmode=verify-full`,
        sourceEnv,
        restoreUrl: `postgresql://postgres@127.0.0.1:5432/${names.verify}`,
        localEnv: rehearsalEnvironment(connection, caPath, names.verify),
        database: names.verify,
        workDir,
        passphrase,
      }),
    );

    if (roundTrip.differences.length !== 0) {
      throw new Error(`the restored catalog differs in ${roundTrip.differences.length} place(s): ${roundTrip.differences.slice(0, 5).map((d) => `${d.area}: ${d.detail}`).join("; ")}`);
    }

    return {
      runId: id, databases: names, serverVersion,
      pgDumpVersion: dumpVersion.stdout.trim(), pgRestoreVersion: restoreVersion.stdout.trim(),
      tlsVerified: true, ledger: ledgerRows, pending: releaseCheck.pending,
      releaseCheckOutput: release,
      archiveBytes: roundTrip.archive.bytes,
      ciphertextBytes: roundTrip.archive.ciphertextBytes,
      differences: roundTrip.differences.length,
      seconds: (Date.now() - started) / 1000,
    };
  } catch (error) {
    primary = error;
    throw error;
  } finally {
    /* Databases first, roles only once both are confirmed gone, then this run's directory.
       A cleanup failure is a rehearsal failure, never a warning. */
    const cleanup = await cleanupResources(
      resources,
      async (name) => {
        const dropped = await run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE IF EXISTS ${quoteIdentifier(name)} WITH (FORCE)`], env);
        if (dropped.code !== 0) return false;
        const absent = await run("psql", ["-X", "-q", "-A", "-t", "-c", `SELECT 1 FROM pg_database WHERE datname = '${name}'`], env);
        return absent.code === 0 && absent.stdout.trim() === "";
      },
      async (name) => {
        const dropped = await run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", `DROP ROLE IF EXISTS ${quoteIdentifier(name)}`], env);
        if (dropped.code !== 0) return false;
        const absent = await run("psql", ["-X", "-q", "-A", "-t", "-c", `SELECT 1 FROM pg_roles WHERE rolname = '${name}'`], env);
        return absent.code === 0 && absent.stdout.trim() === "";
      },
      (path) => { rmSync(path, { recursive: true, force: true }); return !existsSync(path); },
    );
    if (cleanup.errors.length) throw cleanupFailure(cleanup, primary);
  }
}

const invokedDirectly = process.argv[1]?.endsWith("postgres17-rehearsal.ts") ?? false;
if (invokedDirectly) {
  main()
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
      console.log(`\nrehearsal passed: ${report.differences} catalog differences, ${report.archiveBytes} archive bytes (${report.ciphertextBytes} ciphertext)`);
    })
    .catch((error) => {
      /* stdout, so GitHub turns this into a check annotation instead of a stderr line. */
      console.log(`::error title=Rehearsal failed::${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    });
}
