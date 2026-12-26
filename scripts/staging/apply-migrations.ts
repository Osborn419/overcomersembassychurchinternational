/**
 * Apply a chosen subset of the real migrations to the staging database.
 *
 * The subset is what makes an upgrade rehearsal possible: production is at
 * `002…009 + 011` today, with `010`, `012` and `013` still pending, so the only
 * honest way to rehearse the upgrade is to build a database in exactly that state
 * and then let the application's own runner carry it forward.
 *
 * The SQL is not reimplemented here — it is imported from `src/lib/db/schema.ts`,
 * together with the order it is declared in. What is reproduced is the runner's
 * contract, which is small and worth restating: each migration's statements and its
 * `schema_migrations` row commit in ONE transaction, so a migration is either wholly
 * applied and recorded, or wholly absent and retryable.
 *
 * Environment:
 *   DATABASE_URL     the staging database
 *   STAGING_ONLY     comma-separated migration names to apply, in array order
 *                    (default: every migration)
 *   STAGING_THROUGH  apply every migration up to and including this name
 *   STAGING_FORCE    "1" to re-execute the SQL even when the migration is recorded.
 *                    History is never rewritten; this exists to prove that every
 *                    migration is safe to re-run against an existing schema.
 */
import pg from "pg";
import { MIGRATIONS } from "../../src/lib/db/schema";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
if (process.env.NODE_ENV === "production") {
  throw new Error("Refusing to migrate with NODE_ENV=production: this harness is staging-only.");
}
if (/supabase\.(co|com)|pooler\.supabase/i.test(url)) {
  throw new Error("Refusing to run against a hosted Supabase database: the staging cluster is loopback-only.");
}
const parsedHost = new URL(url).hostname;
if (!["127.0.0.1", "localhost", "::1"].includes(parsedHost)) {
  throw new Error(`Refusing to run against non-loopback host ${parsedHost}.`);
}

const only = (process.env.STAGING_ONLY ?? "")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);
const through = process.env.STAGING_THROUGH?.trim();
const force = process.env.STAGING_FORCE === "1";

let selected = MIGRATIONS;
if (only.length > 0) {
  const unknown = only.filter((name) => !MIGRATIONS.some((step) => step.name === name));
  if (unknown.length > 0) throw new Error(`Unknown migration name(s): ${unknown.join(", ")}`);
  selected = MIGRATIONS.filter((step) => only.includes(step.name));
} else if (through) {
  const index = MIGRATIONS.findIndex((step) => step.name === through);
  if (index === -1) throw new Error(`Unknown migration name: ${through}`);
  selected = MIGRATIONS.slice(0, index + 1);
}

/**
 * A server build without OpenSSL refuses the TLS handshake outright; the harness
 * still uses it for the pg_dump half, on loopback, with disposable data.
 */
async function connect(url: string) {
  const attempt = async (ssl: false | { rejectUnauthorized: boolean }) => {
    const client = new pg.Client({ connectionString: url, ssl });
    await client.connect();
    return client;
  };
  try {
    return await attempt({ rejectUnauthorized: false });
  } catch (error) {
    if (!/does not support SSL/i.test(String((error as Error).message))) throw error;
    return attempt(false);
  }
}

const client = await connect(url);

try {
  await client.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name text PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`,
  );
  const recorded = new Set(
    (await client.query("SELECT name FROM schema_migrations")).rows.map((row) => row.name),
  );

  const applied: string[] = [];
  const skipped: string[] = [];
  const reRun: string[] = [];

  for (const step of selected) {
    if (recorded.has(step.name) && !force) {
      skipped.push(step.name);
      continue;
    }
    await client.query("BEGIN");
    try {
      await client.query(step.sql);
      if (!recorded.has(step.name)) {
        await client.query(
          "INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING",
          [step.name],
        );
        recorded.add(step.name);
        applied.push(step.name);
      } else {
        reRun.push(step.name);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw new Error(`${step.name} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const ledger = (await client.query("SELECT name FROM schema_migrations ORDER BY name")).rows.map(
    (row) => row.name,
  );
  console.log(JSON.stringify({ applied, skipped, reRun, ledger, order: MIGRATIONS.map((s) => s.name) }));
} finally {
  await client.end();
}
