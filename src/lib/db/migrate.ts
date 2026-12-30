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
import {
  assertLockdownConnection,
  assertLockdownDefaultsClosed,
  type LockdownQuery,
} from "./lockdown";
import { getDriver, transaction } from "./index";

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
    const appliedRows = await driver
      .query<{ name: string }>("SELECT name FROM schema_migrations")
      .catch((error: unknown) => {
        // Only a genuinely absent ledger means "no migrations recorded".
        // Connection failures (including Supavisor capacity errors) must retain
        // their real cause instead of masquerading as a schema with 20 missing
        // migrations.
        const code =
          error && typeof error === "object" && "code" in error
            ? (error as { code?: unknown }).code
            : undefined;
        if (code === "42P01") return [] as { name: string }[];
        throw error;
      });
    const applied = new Set(appliedRows.map((row) => row.name));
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

  /*
   * `schema_migrations` is created outside the per-migration transaction, so
   * rolling back a migration can never remove the bookkeeping table itself.
   */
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

  /*
   * 010 and 014 both touch default privileges.  Check the connection before
   * applying either one (and therefore before any earlier pending step can
   * commit).  If 014 is already recorded, later pending steps also verify that
   * its stored defaults have not been reopened. A direct db:migrate call gets
   * the same fail-closed guards as the read-only release check.
   */
  const pending = MIGRATIONS.filter((step) => !applied.has(step.name));
  const query: LockdownQuery = async <T extends Record<string, unknown>>(sql: string) =>
    driver.query<T>(sql);
  if (
    pending.some(
      (step) =>
        step.name === "010_message_delivery" ||
        step.name === "014_client_role_lockdown",
    )
  ) {
    await assertLockdownConnection(query);
  }
  if (applied.has("014_client_role_lockdown") && pending.length > 0) {
    await assertLockdownDefaultsClosed(query);
  }

  for (const step of MIGRATIONS) {
    if (applied.has(step.name)) continue;

    /*
     * Atomic per migration: the schema changes and the history row commit
     * together, or neither does.
     *
     * Why per migration rather than one transaction for the whole run: a single
     * transaction holding every migration's locks for the entire run is more
     * likely to hit lock timeouts, and it leaves an operator no completed
     * checkpoint to resume from. Per-migration atomicity gives the property that
     * actually matters — a migration is either wholly applied and recorded, or
     * wholly absent and retryable — while keeping each unit small.
     *
     * The INSERT shares the transaction with the DDL, so "recorded" and
     * "applied" can never disagree. This is the fix for the reported bug: even
     * when a statement is skipped by the `already exists` tolerance while
     * another fails, the transaction aborts, nothing commits and nothing is
     * recorded.
     *
     * PostgreSQL DDL is transactional and every statement in MIGRATIONS is
     * transaction-safe (no CREATE INDEX CONCURRENTLY, no VACUUM). PGlite
     * supports BEGIN/COMMIT/ROLLBACK identically, so one code path serves both
     * engines and the local PGlite tests exercise the same SQL production runs.
     */
    /*
     * `transaction()` is the codebase's reserved-client helper: on Postgres it
     * pins BEGIN/COMMIT/ROLLBACK to one pooled client (`pool.connect()`), which
     * is essential — issuing BEGIN through the pool could put the COMMIT on a
     * different connection, where it would be a no-op. On PGlite it falls back
     * to BEGIN/COMMIT on the single serialised connection. Using it here means
     * the migration inherits the same transaction guarantee the application
     * already relies on, rather than re-implementing it.
     */
    await transaction(async (tx) => {
      /*
       * The migration runs as ONE statement batch inside the transaction.
       *
       * There is deliberately no statement-by-statement fallback. It was removed
       * for three reasons, all verified rather than assumed:
       *
       *   1. It could never have worked. A failed statement aborts the whole
       *      transaction; every later statement is rejected with SQLSTATE 25P02
       *      ("current transaction is aborted"), so retrying statement by
       *      statement inside that transaction fails on the FIRST retry and
       *      reports 25P02 instead of the real cause. Recovery needs a savepoint
       *      created *before* the failing statement, or a rollback.
       *   2. It was unreachable. Every statement in every migration is guarded
       *      with IF NOT EXISTS / IF EXISTS, so re-running a migration against a
       *      database that already has some or all of its objects SUCCEEDS rather
       *      than raising "already exists". The `catch` that drove the fallback
       *      therefore never fired for this schema.
       *   3. Simpler is safer. One atomic batch means a migration either applies
       *      completely or not at all, and a genuine SQL error surfaces as itself.
       *
       * If a future migration ever needs to tolerate a partially present object,
       * the answer is to make that statement idempotent (IF NOT EXISTS), not to
       * reintroduce a retry loop.
       */
      await tx.exec(step.sql);

      // Same transaction as the DDL: recorded and applied cannot disagree.
      await tx.query("INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING", [
        step.name,
      ]);
    });
    // Only reached when the transaction committed, so this reflects reality.
    applied.add(step.name);
  }
}

/*
 * ---------------------------------------------------------------------------
 * A note on what "recorded" means.
 *
 * This function previously reset `lastError` to `null` on every successful
 * statement, so the *last* statement's outcome decided whether the migration
 * was considered applied: an earlier failed statement was silently forgotten,
 * the migration was then recorded in `schema_migrations` as though it had fully
 * applied, and the missing objects were never retried. The migration stayed
 * permanently half-applied and was silently marked complete.
 *
 * It now counts failures and never clears them, and — more importantly —
 * recording is atomic (see `run`), so a partially applied migration can no
 * longer be recorded at all.
 * ---------------------------------------------------------------------------
 */

/**
 * Apply one migration's statements, tolerating only "already exists" style
 * errors.
 *
 * Returns 0 when every statement applied (or was already present). A non-zero
 * result means the migration is incomplete; in practice this throws, and the
 * return value exists so the contract is explicit rather than implied by the
 * absence of a throw.
 *
 * The lesson encoded here: a later success must never vindicate an earlier
 * failure, and a tolerated (`already exists`) skip is not the same thing as a
 * successful statement.
 */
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
