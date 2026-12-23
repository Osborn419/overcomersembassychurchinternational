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
