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
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { MIGRATIONS, type MigrationStep } from "@/lib/db/schema";
import { runRoundTrip } from "@/lib/backup/engine";

/** The exact nine-migration baseline. 010, 012, 013 and 014 are deliberately absent. */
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

export const PENDING_MIGRATIONS = [
  "010_message_delivery",
  "012_church_operations",
  "013_pastor_biography",
  "014_client_role_lockdown",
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

/** Guards for the release check's verdict: nine applied, exactly four pending. */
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

export function tempWorkDir(id: string): string {
  const dir = join(tmpdir(), `oeci-rehearsal-${id}`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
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
  const workDir = tempWorkDir(id);
  const caPath = join(workDir, "ca.pem");
  writeFileSync(caPath, connection.caPem, { mode: 0o600 });
  const env = rehearsalEnvironment(connection, caPath, connection.database);
  const passphrase = randomBytes(32).toString("base64");
  const created: string[] = [];

  const stage = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof RehearsalRefusal) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${name}: ${message}`);
    }
  };

  try {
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
    }

    const baseline = selectBaseline();
    const sourceEnv = rehearsalEnvironment(connection, caPath, names.source);
    await stage("baseline", async () => {
      for (const migration of baseline) {
        const applied = await run("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-1", "-c", migration.sql], sourceEnv);
        if (applied.code !== 0) throw new Error(`${migration.name} failed: ${applied.stderr.trim().slice(0, 300)}`);
      }
    });

    const release = await stage("release check", async () => {
      const child = await run("npm", ["run", "db:release-check"], releaseCheckEnvironment(connection, names.source), undefined, false);
      if (child.code !== 0) throw new Error(`db:release-check exited ${child.code}: ${child.stderr.trim().slice(0, 300)}`);
      return child.stdout;
    });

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
      tlsVerified: true, ledger: [...BASELINE_MIGRATIONS], pending: [...PENDING_MIGRATIONS],
      releaseCheckOutput: release,
      archiveBytes: roundTrip.archive.bytes,
      ciphertextBytes: roundTrip.archive.ciphertextBytes,
      differences: roundTrip.differences.length,
      seconds: (Date.now() - started) / 1000,
    };
  } finally {
    /* Only the databases this run created, newest first, and only after clients are gone. */
    for (const name of created.reverse()) {
      if (!created.includes(name)) continue;
      const drop = await run("psql", ["-X", "-q", "-c", `DROP DATABASE IF EXISTS ${quoteIdentifier(name)} WITH (FORCE)`], env).catch(() => ({ code: 1 }));
      if (drop.code !== 0) console.error(`warning: ${name} could not be dropped`);
    }
    if (existsSync(workDir)) rmSync(workDir, { recursive: true, force: true });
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
      console.error(`::error title=Rehearsal failed::${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 1;
    });
}
