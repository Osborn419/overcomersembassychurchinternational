/**
 * Idempotent migration runner. Executes each step once and records it.
 *
 * ---------------------------------------------------------------------------
 * Two entry points, deliberately different.
 *
 *   ensureMigrated()  — request path. Never applies schema changes.
 *                         · during `next build`: a complete no-op; the driver
 *                           is never opened.
 *                         · in production at request time: verifies that every
 *                           migration is already recorded and throws an
 *                           actionable error if not.
 *                         · in development: applies migrations, so a fresh
 *                           checkout works.
 *
 *   migrateExplicitly() — the ONLY function that applies schema changes.
 *                       Called by `npm run db:migrate` and never by a page.
 *
 * Why: a production build must not open a database to migrate it, modify
 * schemas, seed content, or write application data. Migrations belong to an
 * explicit, separately controlled command — see the "Migrations" section of
 * docs/OPERATIONS.md.
 * ---------------------------------------------------------------------------
 */
import { MIGRATIONS } from "./schema";
import { getDriver, q } from "./index";

/**
 * True while `next build` is executing.
 *
 * `NEXT_PHASE=phase-production-build` is set by the Next.js build worker. On the
 * main build process it is not reliable, so the command line of the current
 * process is inspected as a second signal. `NEXT_RUNTIME` is only present at
 * request time, which keeps this from firing during `next dev`.
 */
export function isBuildPhase(): boolean {
  if (process.env.NEXT_PHASE === "phase-production-build") return true;
  if (process.env.NEXT_RUNTIME) return false;
  return process.argv.some((arg) => arg.includes("next") && process.argv.includes("build"));
}

/** Migrations are refused in a build step and in production, always. */
export function migrationsBlockedReason(): string | null {
  if (isBuildPhase()) return "build";
  if (process.env.NODE_ENV === "production") return "production";
  return null;
}

/** Errors that mean "the schema is not there yet", used to explain failures. */
export const MISSING_SCHEMA_HINT =
  "The database schema is missing or out of date. Run `npm run db:migrate` " +
  "before starting the application. Schema changes are never applied automatically.";

let migrationPromise: Promise<void> | null = null;

/**
 * Request-path guard. Never applies schema changes.
 *
 * In a build or in production this only verifies that the recorded migrations
 * are present; if they are not, it throws MISSING_SCHEMA_HINT. In development it
 * still applies migrations so a fresh checkout works, but that is a
 * development-only convenience and is refused everywhere else.
 */
export async function ensureMigrated(): Promise<void> {
  if (!migrationPromise) {
    migrationPromise = guard().catch((error) => {
      migrationPromise = null;
      throw error;
    });
  }
  return migrationPromise;
}

async function guard(): Promise<void> {
  /*
   * During `next build` this is a complete no-op: the driver is never opened.
   * A build must not open a database, migrate, seed or write application data.
   * Every route that reads the database is dynamic (the (site) layout reads the
   * session cookie), so Next.js bails out of prerendering instead of baking
   * empty content into a static page.
   */
  if (isBuildPhase()) return;

  const blocked = migrationsBlockedReason();

  if (blocked) {
    // Read-only verification: is every migration already recorded?
    const driver = await getDriver();
    const applied = new Set(
      (
        await driver
          .query<{ name: string }>(
            "SELECT name FROM schema_migrations",
          )
          .catch(() => [] as { name: string }[])
      ).map((row) => row.name),
    );
    const missing = MIGRATIONS.filter((step) => !applied.has(step.name));
    if (missing.length > 0) {
      throw new Error(
        `${MISSING_SCHEMA_HINT} Missing: ${missing.map((m) => m.name).join(", ")}.`,
      );
    }
    return;
  }

  await migrateExplicitly();
}

/**
 * Apply pending migrations. The only function in the codebase permitted to
 * change schema. Used by `npm run db:migrate` and by the development-only path.
 */
export async function migrateExplicitly(): Promise<void> {
  if (!migrationPromise) {
    migrationPromise = run().catch(async (error) => {
      // Supabase pools may briefly race on DDL; retry once after a short pause.
      if (/already exists|duplicate key/i.test(String(error))) {
        try {
          await run();
          return;
        } catch (retryError) {
          migrationPromise = null;
          throw retryError;
        }
      }
      migrationPromise = null;
      throw error;
    });
  }
  return migrationPromise;
}

async function run(): Promise<void> {
  const driver = await getDriver();
  await driver.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name text PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     );`,
  );
  const applied = new Set(
    (await driver.query<{ name: string }>("SELECT name FROM schema_migrations")).map(
      (row) => row.name,
    ),
  );

  for (const step of MIGRATIONS) {
    if (applied.has(step.name)) continue;
    try {
      await driver.exec(step.sql);
    } catch (error) {
      // Some statements (generated columns, extension creation) are not idempotent
      // on re-run after a partial failure. Re-apply statement by statement.
      await applyStatementByStatement(driver, step.sql, error);
    }
    await q("INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING", [
      step.name,
    ]);
  }
}

async function applyStatementByStatement(
  driver: Awaited<ReturnType<typeof getDriver>>,
  sql: string,
  originalError: unknown,
): Promise<void> {
  const statements = splitStatements(sql);
  let lastError: unknown = originalError;
  let failures = 0;
  for (const statement of statements) {
    try {
      await driver.exec(statement);
      lastError = null;
    } catch (error) {
      const message = String(error);
      if (/already exists|duplicate key|duplicate column/i.test(message)) continue;
      failures += 1;
      lastError = error;
      console.error("[db] migration statement failed:", message.slice(0, 400));
    }
  }
  if (failures > 0 && lastError) throw lastError;
}

/** Split SQL on top-level semicolons (ignores those inside $$ ... $$ blocks). */
export function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inDollarQuote = false;
  for (let i = 0; i < sql.length; i += 1) {
    const char = sql[i];
    if (char === "$" && sql[i + 1] === "$") {
      inDollarQuote = !inDollarQuote;
      current += "$$";
      i += 1;
      continue;
    }
    if (char === ";" && !inDollarQuote) {
      if (current.trim()) statements.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

/** Used by the CLI migration script to report progress. */
export async function migrationStatus(): Promise<{ name: string; applied: boolean }[]> {
  let applied = new Set<string>();
  try {
    const driver = await getDriver();
    applied = new Set(
      (await driver.query<{ name: string }>("SELECT name FROM schema_migrations")).map((row) => row.name),
    );
  } catch {
    applied = new Set();
  }
  return MIGRATIONS.map((step) => ({ name: step.name, applied: applied.has(step.name) }));
}
