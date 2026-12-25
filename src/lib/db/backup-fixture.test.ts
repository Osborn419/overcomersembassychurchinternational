/**
 * The backup rehearsal fixture is part of the documented procedure
 * (docs/OPERATIONS.md, Stage 0), so it must stay executable. This runs it on a
 * real PostgreSQL engine and checks it produces the shape the drill expects.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const FIXTURE = "scripts/sql/backup-rehearsal-fixture.sql";

test("the backup rehearsal fixture loads on a plain PostgreSQL server", async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());

  const sql = readFileSync(FIXTURE, "utf8");
  await pg.exec(sql);

  const counts = await pg.query<{ notes: number; messages: number; prayers: number; profiles: number }>(
    `SELECT (SELECT count(*)::int FROM contact_message_notes) AS notes,
            (SELECT count(*)::int FROM contact_messages)      AS messages,
            (SELECT count(*)::int FROM prayer_requests)       AS prayers,
            (SELECT count(*)::int FROM profiles)              AS profiles`,
  );
  assert.deepEqual(counts.rows[0], { notes: 2, messages: 3, prayers: 3, profiles: 2 });

  const rls = await pg.query<{ relname: string; relrowsecurity: boolean }>(
    `SELECT c.relname, c.relrowsecurity
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
      ORDER BY c.relname`,
  );
  assert.deepEqual(
    rls.rows.map((row) => row.relname),
    ["contact_messages", "prayer_requests"],
    "the fixture keeps the two protected tables closed, like production after 010",
  );

  const wide = await pg.query<{ len: number; sample: string }>(
    `SELECT length(message)::int AS len, left(message, 12) AS sample
       FROM contact_messages WHERE reference = 'CCCCCCCCCCCCCCCCCCCC'`,
  );
  assert.equal(wide.rows[0]?.len, 20000, "a 20,000-character message is included");

  const unicode = await pg.query<{ sample: string }>(
    `SELECT message AS sample FROM contact_messages WHERE reference = 'AAAAAAAAAAAAAAAAAAAA'`,
  );
  assert.match(unicode.rows[0]!.sample, /ünïcode ✓ 🙂/, "non-ASCII text is included");

  /* Re-running it must be safe: the drill may be rehearsed more than once. */
  await pg.exec(sql);
  const again = await pg.query<{ messages: number }>("SELECT count(*)::int AS messages FROM contact_messages");
  assert.equal(again.rows[0]?.messages, 3, "the fixture is re-runnable without duplicating rows");
});

/*
 * The Stage 3 here-string in docs/OPERATIONS.md must stay valid SQL. A single
 * misplaced quote inside a PowerShell single-quoted here-string is silent until
 * the restore drill fails at the worst possible moment, so the block is read out
 * of the document and executed as-is.
 */
test("the Stage 3 role and schema block in the runbook is valid SQL", async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());

  const doc = readFileSync("docs/OPERATIONS.md", "utf8");
  const match = doc.match(
    /\n[ \t]*DO \$\$\r?\n[ \t]*BEGIN\r?\n[ \t]*IF NOT EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'anon'\)[\s\S]*?DROP SCHEMA public CASCADE;/,
  );
  assert.ok(match, "the Stage 3 block must still be present in docs/OPERATIONS.md");

  await pg.exec(match![0]);

  const roles = await pg.query<{ rolname: string }>(
    `SELECT rolname FROM pg_roles
      WHERE rolname IN ('anon', 'authenticated', 'service_role') ORDER BY rolname`,
  );
  assert.deepEqual(
    roles.rows.map((row) => row.rolname),
    ["anon", "authenticated", "service_role"],
    "ordinary string literals, not doubled quotes",
  );

  const publicSchema = await pg.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM pg_namespace WHERE nspname = 'public'",
  );
  assert.equal(publicSchema.rows[0]?.n, 0, "the block ends by dropping the template's public schema");
});
