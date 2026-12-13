/**
 * Pre-deployment database check — READ ONLY.
 *
 *   npm run db:preflight
 *
 * Run this against the production environment's variables *before* the first
 * deploy. It answers one question: "if the app started now, would it connect to
 * the right database, securely, with the right schema?"
 *
 * It is deliberately incapable of changing anything:
 *
 *   • it opens a connection, runs `SELECT`-only statements, and closes
 *   • it never calls `migrateExplicitly()`, never seeds, never writes a row
 *   • every statement it issues is listed in `READ_ONLY_STATEMENTS` below, and a
 *     guard refuses to execute anything outside that set
 *
 * That matters because the tempting way to test a production connection is to
 * run `db:migrate` against it, which would write to the database. This command
 * gives the same confidence with none of the risk.
 *
 * Exit codes: 0 = ready, 1 = a check failed (read the message).
 */
import { connect } from "node:net";
import { databaseUrl, dbDriver, pgliteDataDir, deploymentEvidence } from "../src/lib/env";
import { databaseTlsConfig, tlsIsMandatory } from "../src/lib/env";
import { MIGRATIONS } from "../src/lib/db/schema";
import { getDriver } from "../src/lib/db";

/** The only statements this tool is permitted to run. */
const READ_ONLY_STATEMENTS = [
  "SELECT 1 AS ok",
  "SHOW server_version",
  "SHOW ssl",
  "SELECT current_database() AS db, current_user AS usr",
  "SELECT name FROM schema_migrations",
  "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'",
] as const;

const failures: string[] = [];
const warnings: string[] = [];

function pass(message: string): void {
  console.log(`  PASS  ${message}`);
}
function fail(message: string): void {
  console.log(`  FAIL  ${message}`);
  failures.push(message);
}
function warn(message: string): void {
  console.log(`  WARN  ${message}`);
  warnings.push(message);
}

function maskUrl(raw: string): string {
  try {
    const url = new URL(raw);
    const user = url.username ? `${url.username}:***` : "(no user)";
    return `${url.protocol}//${user}@${url.hostname}:${url.port || "5432"}${url.pathname}`;
  } catch {
    return "(unparseable URL)";
  }
}

/** Confirm a TCP port answers, without speaking the Postgres protocol. */
function canConnect(host: string, port: number, timeoutMs = 8000): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

console.log("\n=== OECI pre-deployment database check (read only) ===\n");

/* ---------------------------------------------------------------- 1. config */

const url = databaseUrl();
const driver = dbDriver();
const evidence = deploymentEvidence();

console.log("1. Configuration");
if (evidence) {
  pass(`looks like a deployment (${evidence})`);
} else {
  warn("no deployment signal detected — this looks like a local machine");
}

if (driver === "pglite") {
  console.log(`     driver: pglite  dir: ${pgliteDataDir()}`);
  if (evidence) {
    fail("PGlite selected on a deployment. Set DATABASE_URL. The app will refuse to start.");
  } else {
    pass("PGlite is permitted here (local only)");
  }
} else {
  console.log(`     driver: postgres  target: ${url ? maskUrl(url) : "(none)"}`);
  if (!url) {
    fail("DB_DRIVER=postgres but DATABASE_URL is missing");
  } else {
    pass("DATABASE_URL is present and was not printed in full");

    /* ----------------------------------------------------------- 2. TLS */
    console.log("\n2. Transport security");
    /*
     * The single source of truth. `databaseTlsConfig()` is exactly what
     * `createPgDriver()` passes to `pg.Pool`, so this check cannot pass against a
     * TLS setup the application would not actually use — and any insecure
     * sslmode/ssl parameter in the URL fails here, before a connection is opened.
     */
    try {
      const tls = databaseTlsConfig(url);
      if (tls.rejectUnauthorized) {
        pass("TLS is enabled with certificate verification ON");
        if (tls.ca) {
          const blocks = tls.ca.match(/-----BEGIN CERTIFICATE-----/g)?.length ?? 0;
          pass(`DB_SSL_CA supplies ${blocks} certificate(s) and is passed to the driver`);
        } else {
          warn(
            "DB_SSL_CA is not set. Fine for a public CA; for Supabase's private CA the " +
              "connection will fail unless NODE_EXTRA_CA_CERTS provides it.",
          );
        }
      } else {
        warn("certificate verification is OFF — acceptable only for a local container");
      }
    } catch (error) {
      fail((error as Error).message);
    }

    if (tlsIsMandatory()) {
      pass("TLS is mandatory here (deployment evidence, or DB_SSL_CA is set)");
    }

    /* -------------------------------------------------------- 3. network */
    console.log("\n3. Reachability");
    try {
      const parsed = new URL(url);
      const port = Number(parsed.port || 5432);
      const host = parsed.hostname;
      const reachable = await canConnect(host, port);
      if (reachable) {
        pass(`TCP ${host}:${port} is reachable`);
      } else {
        fail(`TCP ${host}:${port} did not answer. Check the host, port, and pooler settings.`);
      }
    } catch {
      fail("DATABASE_URL is not a valid URL");
    }
  }
}

/* -------------------------------------------------------------- 4. queries */

if (url || driver === "pglite") {
  console.log("\n4. Read-only queries");
  try {
    const db = await getDriver();
    const run = async (sql: string) => {
      if (!(READ_ONLY_STATEMENTS as readonly string[]).includes(sql)) {
        throw new Error(`refusing to run a non-read-only statement: ${sql}`);
      }
      return db.query<Record<string, unknown>>(sql);
    };

    await run("SELECT 1 AS ok");
    pass("connection established");

    try {
      const version = await run("SHOW server_version");
      pass(`server version ${String(Object.values(version[0] ?? {})[0] ?? "unknown")}`);
    } catch {
      warn("could not read server_version (harmless on some poolers)");
    }

    try {
      const ssl = await run("SHOW ssl");
      const value = String(Object.values(ssl[0] ?? {})[0] ?? "");
      if (value === "on") pass("server reports ssl = on");
      else warn(`server reports ssl = ${value || "unknown"}`);
    } catch {
      warn("could not read the server ssl setting");
    }

    /* -------------------------------------------------------- 5. schema */
    console.log("\n5. Schema");
    let applied = new Set<string>();
    try {
      const rows = await run("SELECT name FROM schema_migrations");
      applied = new Set(rows.map((row) => String(row.name)));
      pass(`${applied.size} migrations recorded`);
    } catch {
      warn("schema_migrations does not exist yet — run `npm run db:migrate` before the first deploy");
    }

    const pending = MIGRATIONS.filter((step) => !applied.has(step.name));
    if (pending.length === 0) {
      pass("every migration in the codebase is recorded");
    } else {
      console.log(`        ${pending.length} migration(s) still pending:`);
      for (const step of pending) console.log(`          · ${step.name}`);
      warn("run `npm run db:migrate` against this database before starting the app");
    }

    try {
      const tables = await run(
        "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'",
      );
      const n = Number(tables[0]?.n ?? 0);
      if (n > 0) pass(`${n} tables exist in the public schema`);
      else warn("no tables in the public schema yet");
    } catch {
      warn("could not count tables");
    }

    await db.close();
  } catch (error) {
    fail(`a read-only query failed: ${(error as Error).message}`);
  }
}

/* --------------------------------------------------------------- verdict */

console.log("\n=== Verdict ===");
if (failures.length === 0) {
  console.log("  READY — the configuration looks deployable.");
  if (warnings.length) console.log(`  ${warnings.length} warning(s) above are worth reading.`);
  console.log("\n  Nothing was written to the database.\n");
  process.exit(0);
} else {
  console.log(`  NOT READY — ${failures.length} check(s) failed:`);
  for (const message of failures) console.log(`    · ${message}`);
  console.log("\n  Nothing was written to the database.\n");
  process.exit(1);
}
