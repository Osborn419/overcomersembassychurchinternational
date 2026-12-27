/**
 * Migration-runner safety tests.
 *
 * These are regression tests for two faults found in earlier versions of the
 * runner, both demonstrated against a real PostgreSQL-compatible engine
 * (in-memory PGlite) rather than a mock:
 *
 *   1. `applyStatementByStatement()` reset its `lastError` on every successful
 *      statement, so the *last* statement's outcome decided whether a migration
 *      counted as applied. An earlier failure was forgotten and the migration was
 *      recorded as though it had fully applied.
 *   2. A statement-by-statement fallback was added to tolerate a partially
 *      present schema. It could never have worked: a failed statement aborts the
 *      whole transaction, and recovery requires a savepoint created *before* the
 *      failing statement. It was also unreachable, because every migration
 *      statement is guarded with IF NOT EXISTS / IF EXISTS.
 *
 * The runner now executes each migration as one atomic batch. The tests below
 * pin the behaviours that matter: atomicity, accurate error reporting, correct
 * recording, retryability, and the fact that idempotent migrations re-run cleanly.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "./schema";
import type { Queryable } from "./index";

/**
 * A throwaway in-memory PGlite instance.
 *
 * `dataDir` is deliberately omitted so nothing is written to the filesystem and
 * no `data/pglite` directory is ever created by the test run.
 */
async function transientDb(): Promise<{ q: Queryable; close: () => Promise<void> }> {
  const db = await PGlite.create();
  /*
   * PGlite's `query()` resolves to a `Results` object (`{ rows, fields }`),
   * whereas the `Queryable` interface used across the app resolves to the rows
   * directly. This adapter bridges the two so the tests drive the same interface
   * the migration runner does.
   */
  const q: Queryable = {
    async query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]) {
      const result = await db.query<T>(sql, params as unknown[] | undefined);
      return result.rows as T[];
    },
    async exec(sql: string) {
      await db.exec(sql);
    },
  };
  return { q, close: async () => db.close() };
}

/** Mirror of the runner's per-migration transaction, for direct testing. */
async function applyAtomically(q: Queryable, sql: string, name: string): Promise<void> {
  await q.exec("BEGIN");
  try {
    await q.exec(sql);
    await q.query("INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING", [name]);
    await q.exec("COMMIT");
  } catch (error) {
    await q.exec("ROLLBACK").catch(() => undefined);
    throw error;
  }
}

/* ----------------------------- real transaction semantics (not mocked) */

test("an aborted transaction rejects later statements (the 25P02 hazard, proven)", async () => {
  /*
   * The fact that invalidated the removed fallback. Asserted against a real
   * PostgreSQL-compatible engine: after a failed statement the transaction is
   * aborted and EVERY subsequent statement is rejected, even a valid one.
   * This is why retrying statement-by-statement inside the transaction could
   * never work — and why the retry would have reported 25P02 rather than the
   * real cause.
   */
  const { q, close } = await transientDb();
  try {
    await q.exec("BEGIN");
    await assert.rejects(() => q.exec("CREATE TABLE broken (id integer, WAT nonsense);"));
    await assert.rejects(
      () => q.exec("CREATE TABLE perfectly_valid (id integer PRIMARY KEY);"),
      /current transaction is aborted|25P02/i,
      "an aborted transaction must reject even a valid statement",
    );
    await q.exec("ROLLBACK");
  } finally {
    await close();
  }
});

test("a savepoint created BEFORE the failure is the only way to recover", async () => {
  /*
   * Documents the remedy that would be required if a fallback were ever
   * reintroduced — and proves the ordering: the savepoint must exist first.
   * A savepoint cannot be created in an already-aborted transaction.
   */
  const { q, close } = await transientDb();
  try {
    await q.exec("BEGIN");
    await q.exec("SAVEPOINT sp");
    await assert.rejects(() => q.exec("CREATE TABLE broken (id integer, WAT nonsense);"));
    await q.exec("ROLLBACK TO SAVEPOINT sp");
    await q.exec("RELEASE SAVEPOINT sp");

    await q.exec("CREATE TABLE recovered (id integer PRIMARY KEY);");
    await q.exec("COMMIT");

    const ok = await q.query<{ ok: boolean }>(
      "SELECT to_regclass('public.recovered') IS NOT NULL AS ok",
    );
    assert.equal(ok[0]?.ok, true, "work after a savepoint rollback must commit");
  } finally {
    await close();
  }

  // And the ordering that made the old fallback impossible.
  const second = await transientDb();
  try {
    await second.q.exec("BEGIN");
    await assert.rejects(() => second.q.exec("CREATE TABLE b (id integer, WAT nonsense);"));
    await assert.rejects(
      () => second.q.exec("ROLLBACK TO SAVEPOINT never_created"),
      /does not exist/i,
      "rolling back to a savepoint that never existed cannot rescue the transaction",
    );
    await assert.rejects(
      () => second.q.exec("SAVEPOINT too_late"),
      /aborted/i,
      "a savepoint cannot be created in an aborted transaction",
    );
    await second.q.exec("ROLLBACK");
  } finally {
    await second.close();
  }
});

/* ------------------------------------------------------------ atomicity */

test("a failed migration commits nothing: neither schema nor history row", async () => {
  const { q, close } = await transientDb();
  try {
    await q.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());`);

    /*
     * The migration creates a table, then fails. Atomicity means the table and
     * the history row both disappear.
     */
    await assert.rejects(() =>
      applyAtomically(
        q,
        ["CREATE TABLE half_applied (id integer PRIMARY KEY);", "THIS IS NOT SQL;"].join("\n"),
        "test_step",
      ),
    );

    const table = await q.query<{ ok: boolean }>(
      "SELECT to_regclass('public.half_applied') IS NOT NULL AS ok",
    );
    assert.equal(table[0]?.ok, false, "the table created before the failure must be gone");

    const recorded = await q.query<{ name: string }>(
      "SELECT name FROM schema_migrations WHERE name = 'test_step'",
    );
    assert.equal(recorded.length, 0, "a failed migration must not be recorded as applied");
  } finally {
    await close();
  }
});

test("a genuine SQL error surfaces as itself, not as a transaction-aborted message", async () => {
  /*
   * The old fallback would have replaced the real cause with SQLSTATE 25P02.
   * Without it, the operator sees the actual failure.
   */
  const { q, close } = await transientDb();
  try {
    await q.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());`);

    await assert.rejects(
      () => applyAtomically(q, "CREATE TABLE t (id integer, NONSENSE);", "err_step"),
      (error: Error) => {
        assert.match(error.message, /does not exist|syntax error/i);
        assert.doesNotMatch(error.message, /current transaction is aborted/i);
        return true;
      },
      "the real SQL error must be reported",
    );
  } finally {
    await close();
  }
});

test("successful migrations are recorded exactly once", async () => {
  const { q, close } = await transientDb();
  try {
    await q.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());`);

    await applyAtomically(q, "CREATE TABLE t_a (id integer PRIMARY KEY);", "001_a");
    await applyAtomically(q, "CREATE TABLE t_b (id integer PRIMARY KEY);", "002_b");

    const rows = await q.query<{ name: string }>(
      "SELECT name FROM schema_migrations ORDER BY name",
    );
    assert.deepEqual(rows.map((r) => r.name), ["001_a", "002_b"]);

    // Re-recording must not duplicate: ON CONFLICT DO NOTHING keeps it stable.
    await q.query("INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING", [
      "001_a",
    ]);
    const after = await q.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM schema_migrations WHERE name = '001_a'",
    );
    assert.equal(after[0]?.n, 1, "re-recording must not duplicate the row");
  } finally {
    await close();
  }
});

test("a retry does not skip an incomplete migration", async () => {
  const { q, close } = await transientDb();
  try {
    await q.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());`);

    const stepName = "003_retry";

    // First attempt fails and records nothing.
    await assert.rejects(() =>
      applyAtomically(
        q,
        ["CREATE TABLE retry_target (id integer PRIMARY KEY);", "BROKEN SYNTAX HERE;"].join("\n"),
        stepName,
      ),
    );

    const pending = await q.query<{ name: string }>(
      "SELECT name FROM schema_migrations WHERE name = $1",
      [stepName],
    );
    assert.equal(pending.length, 0, "an incomplete migration must remain unrecorded, i.e. pending");

    /*
     * Because it is unrecorded, the runner's `applied.has(step.name)` guard does
     * not skip it — the second attempt runs in full.
     */
    await applyAtomically(q, "CREATE TABLE retry_target (id integer PRIMARY KEY);", stepName);

    const done = await q.query<{ name: string }>(
      "SELECT name FROM schema_migrations WHERE name = $1",
      [stepName],
    );
    assert.equal(done.length, 1, "the retry must apply and record the migration");

    const table = await q.query<{ ok: boolean }>(
      "SELECT to_regclass('public.retry_target') IS NOT NULL AS ok",
    );
    assert.equal(table[0]?.ok, true, "the retry must leave the schema in place");
  } finally {
    await close();
  }
});

/* --------------------------------------- the real migrations, not a fixture */

test("every real migration re-runs cleanly against an already-present schema", async () => {
  /*
   * This is the reason the statement-by-statement fallback was unnecessary.
   * Applying every migration twice must succeed: each statement is guarded with
   * IF NOT EXISTS / IF EXISTS, so the runner's whole-batch `exec` never raises
   * "already exists" and the removed fallback could never have been reached.
   */
  const { q, close } = await transientDb();
  try {
    await q.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());`);

    for (const step of MIGRATIONS) {
      await applyAtomically(q, step.sql, step.name);
    }

    // Second pass over the same, fully populated schema.
    for (const step of MIGRATIONS) {
      await q.exec("BEGIN");
      await q.exec(step.sql); // must not throw on an already-present schema
      await q.exec("ROLLBACK");
    }

    const tables = await q.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema='public'",
    );
    // 47 = the original 32, plus owner_recovery_codes (007), media_assets and
    // event_media (008), media_upload_sessions and media_upload_chunks (009),
    // contact_message_notes, contact_message_events, message_outbox and
    // contact_message_write_failures (010, the contact-message delivery path),
    // plus attendance_sessions, attendance_records, visitor_records,
    // visitor_visits, visitor_follow_ups, live_streams, faqs and giving_records
    // (012, church operations — the visit log and follow-up log are the two
    // tables the visitor register added), plus pastor_biography_facts,
    // pastor_biography_sections and pastor_biography_revisions (013, the Head
    // Pastor's biography), plus quiz_best_scores (016, authoritative best
    // score per participant and quiz; 015 is reserved for PR #30's audio migration).
    assert.equal(tables[0]?.n, 53, "the full schema is present");

    const recorded = await q.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM schema_migrations",
    );
    assert.equal(recorded[0]?.n, MIGRATIONS.length, "every migration is recorded once");
  } finally {
    await close();
  }
});

test("a partially present schema still migrates, because the DDL is idempotent", async () => {
  /*
   * The scenario the fallback was written for — and it is handled by the
   * IF NOT EXISTS guards in the SQL itself, not by a retry loop.
   * Drop one migration's history row while leaving its objects in place.
   */
  const { q, close } = await transientDb();
  try {
    await q.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());`);
    for (const step of MIGRATIONS) await applyAtomically(q, step.sql, step.name);

    await q.query("DELETE FROM schema_migrations WHERE name = '003_engagement'");

    const step = MIGRATIONS.find((m) => m.name === "003_engagement");
    assert.ok(step, "migration 003 must exist");

    // Re-applying the whole batch succeeds despite every object already existing.
    await applyAtomically(q, step.sql, "003_engagement");

    const recovered = await q.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM schema_migrations WHERE name='003_engagement'",
    );
    assert.equal(recovered[0]?.n, 1, "the migration is recorded again");
  } finally {
    await close();
  }
});
