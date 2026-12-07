/**
 * Report the identity of the database a connection string actually reaches.
 *   node --experimental-strip-types --import ./scripts/register.mjs \
 *        scripts/verify-connection-identity.ts [flags]
 *
 * Used by `scripts/migrate-supabase.ps1` as its identity gate, so the logic is
 * the tested logic in `src/lib/db/connection-identity.ts` rather than a
 * re-implementation in PowerShell.
 *
 * It reports two DIFFERENT identities, and keeps them clearly apart:
 *
 *   1. ROUTING identity — user, host, port and database from the connection
 *      string. This is what selects the Supabase project: the shared pooler
 *      routes on the host plus the project ref embedded in the login user.
 *
 *   2. CONNECTION identity — `current_user`, `current_database()` and the
 *      server version, reported by the server itself. Behind the shared pooler
 *      `current_user` is the database role (`postgres`), NOT the pooler login
 *      name. It therefore says nothing about which project was reached.
 *
 * Exit codes: 0 = identity verified, 2 = verification failed. Never writes.
 */
import { getDriver } from "../src/lib/db";
import {
  IDENTITY_QUERY,
  readServerIdentity,
  serverVersionLabel,
  verifyRouting,
  verifyServerIdentity,
  type ExpectedConnection,
} from "../src/lib/db/connection-identity";

/* ------------------------------------------------------------------ flags */

function flag(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  if (index !== -1 && process.argv[index + 1]) return process.argv[index + 1];
  return fallback;
}

const expected: ExpectedConnection = {
  user: flag("user", ""),
  host: flag("host", ""),
  port: Number(flag("port", "5432")),
  database: flag("database", "postgres"),
  projectRef: flag("project-ref", ""),
};

/** `current_user` is the database role behind the pooler, not the login name. */
const expectedCurrentUser = flag("current-user", "postgres");

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is not set.");
  process.exit(2);
}

/** Show the connection string without its password. */
function maskedUrl(raw: string): string {
  try {
    const url = new URL(raw);
    const user = url.username ? `${decodeURIComponent(url.username)}:***` : "(no user)";
    return `${url.protocol}//${user}@${url.hostname}:${url.port || "5432"}${url.pathname}`;
  } catch {
    return "(unparseable URL)";
  }
}

let failed = false;

function report(name: string, ok: boolean, detail: string): void {
  if (!ok) failed = true;
  console.log(`    ${ok ? "PASS" : "FAIL"}  ${name.padEnd(30)} ${detail}`);
}

/* -------------------------------------------------- 1. routing identity */

console.log("\n  A. Project routing identity (from the connection string)");
console.log(`     ${maskedUrl(connectionString)}`);
console.log("");
console.log("     This is what selects the Supabase project: the pooler routes on the");
console.log("     host and the project ref embedded in the login user.");
console.log("");

const routing = verifyRouting(connectionString, expected);
for (const check of routing.checks) report(check.name, check.ok, check.detail);

if (!routing.ok) {
  console.log("\n  Refusing to continue: the connection string does not address the expected project.");
  process.exit(2);
}

console.log(`\n     Routing verified: project ${expected.projectRef} via ${expected.host}:${expected.port}`);

/* ------------------------------------------------ 2. connection identity */

console.log("\n  B. PostgreSQL connection identity (reported by the server)");
console.log("");
console.log("     These describe the session we actually obtained. current_user is a");
console.log("     DATABASE ROLE — behind the shared pooler it is normally 'postgres',");
console.log("     not the login name. It is NOT proof of the project.");
console.log("");

const driver = await getDriver();
try {
  const rows = await driver.query<Record<string, unknown>>(IDENTITY_QUERY);
  const identity = readServerIdentity(rows[0]);

  console.log(`    current_database() : ${identity.currentDatabase || "(unknown)"}`);
  console.log(`    current_user       : ${identity.currentUser || "(unknown)"}`);
  console.log(`    server version     : ${serverVersionLabel(identity.serverVersion)}`);
  console.log("");

  const checks = verifyServerIdentity(identity, {
    currentUser: expectedCurrentUser,
    currentDatabase: expected.database,
  });
  for (const check of checks) report(check.name, check.ok, check.detail);
} finally {
  await driver.close();
}

/* ---------------------------------------------------------------- verdict */

console.log("");
if (failed) {
  console.log("  NOT VERIFIED — see the FAIL lines above. Nothing was written.");
  process.exit(2);
}

console.log("  VERIFIED");
console.log(`    • Routing: this connection routes to Supabase project ${expected.projectRef}.`);
console.log(`    • Connection: the server reports database '${expected.database}' as role '${expectedCurrentUser}'.`);
console.log("    • The project is established by the routing identity, not by current_user.");
console.log("    • Nothing was written to the database.");
process.exit(0);
