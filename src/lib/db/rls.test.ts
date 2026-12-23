/**
 * Security tests — client roles must not reach private contact data.
 *
 * Production reality this reproduces (see docs/security/contact-message-rls.md):
 *
 *   - The application connects with DATABASE_URL as the database role
 *     `postgres`, which owns the tables and therefore is not subject to RLS.
 *   - Supabase's Data API speaks to the same schema as `anon` (the publishable
 *     key) and `authenticated` (a signed-in end user), and the project's default
 *     privileges grant those roles broad table rights on `public`.
 *
 * These tests apply the real migrations to a real PostgreSQL engine (PGlite) in
 * the order Supabase would: the client roles exist first, and the default
 * privileges are in place BEFORE the tables are created. That is the only way to
 * prove the migration itself removes the access, rather than the test never
 * having granted it.
 *
 * Nothing here touches a real database, and every row is synthetic.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "@/lib/db/schema";

/** Tables that hold private contact data and must be closed to client roles. */
const PROTECTED_TABLES = [
  "contact_messages",
  "contact_message_notes",
  "contact_message_events",
  "message_outbox",
  "contact_message_write_failures",
] as const;

/** Roles the Supabase Data API uses. Both must be denied. */
const CLIENT_ROLES = ["anon", "authenticated"] as const;

/**
 * Build a database shaped like a Supabase project:
 * roles first, default privileges second, then every migration from 002 to 010.
 */
async function openLikeSupabase(): Promise<PGlite> {
  const pg = await PGlite.create();

  await pg.exec("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;");

  const last = MIGRATIONS[MIGRATIONS.length - 1];
  assert.equal(last?.name, "010_message_delivery", "010 must remain the last migration");

  for (const migration of MIGRATIONS.slice(0, -1)) {
    await pg.exec(migration.sql);
  }

  /* Supabase's default privileges: existing tables and every table created later. */
  await pg.exec("GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;");
  await pg.exec("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;");

  await pg.exec(last!.sql);

  return pg;
}

/** Run one statement as a client role, always returning to the owner afterwards. */
async function asRole<T extends Record<string, unknown>>(
  pg: PGlite,
  role: string,
  sql: string,
): Promise<T[]> {
  await pg.exec(`SET ROLE ${role}`);
  try {
    const result = await pg.query<T>(sql);
    return result.rows;
  } finally {
    await pg.exec("RESET ROLE");
  }
}

async function assertDenied(pg: PGlite, role: string, sql: string, label: string): Promise<void> {
  await assert.rejects(
    () => asRole(pg, role, sql),
    /permission denied/i,
    `${label}: ${role} must be refused`,
  );
}

test("the migration removes the role grants Supabase would have created", async (t) => {
  const pg = await openLikeSupabase();
  t.after(() => pg.close());

  const acl = await pg.query<{ table_name: string; acl: string | null }>(
    `SELECT c.relname AS table_name,
            array_to_string(c.relacl, ',') AS acl
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = ANY($1)
      ORDER BY c.relname`,
    [PROTECTED_TABLES as unknown as string[]],
  );

  assert.equal(acl.rows.length, PROTECTED_TABLES.length, "every protected table exists");
  for (const row of acl.rows) {
    const aclText = row.acl ?? "";
    for (const role of CLIENT_ROLES) {
      assert.equal(
        new RegExp(`(^|,)\\s*${role}=`).test(aclText),
        false,
        `${row.table_name} must not carry a grant for ${role}`,
      );
    }
  }
});

test("every protected table has RLS enabled and no policy at all", async (t) => {
  const pg = await openLikeSupabase();
  t.after(() => pg.close());

  const rels = await pg.query<{ relname: string; relrowsecurity: boolean }>(
    `SELECT c.relname, c.relrowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = ANY($1)
      ORDER BY c.relname`,
    [PROTECTED_TABLES as unknown as string[]],
  );

  assert.equal(rels.rows.length, PROTECTED_TABLES.length);
  for (const row of rels.rows) {
    assert.equal(row.relrowsecurity, true, `${row.relname} must have RLS enabled`);
  }

  const policies = await pg.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM pg_policies
      WHERE schemaname = 'public' AND tablename = ANY($1)`,
    [PROTECTED_TABLES as unknown as string[]],
  );
  assert.equal(policies.rows[0]!.n, 0, "no policy may exist: deny by default");
});

test("anon and authenticated cannot read or write private contact data", async (t) => {
  const pg = await openLikeSupabase();
  t.after(() => pg.close());

  await pg.query(
    `INSERT INTO contact_messages (full_name, email, phone, subject, message, status)
     VALUES ('Synthetic Sender', 'synthetic@example.test', NULL, 'General enquiry',
             'A synthetic message for the RLS test.', 'new')`,
  );

  for (const role of CLIENT_ROLES) {
    await assertDenied(pg, role, "SELECT * FROM contact_messages", "contact_messages");
    await assertDenied(pg, role, "SELECT * FROM contact_message_notes", "contact_message_notes");
    await assertDenied(pg, role, "SELECT * FROM contact_message_events", "contact_message_events");
    await assertDenied(pg, role, "SELECT * FROM message_outbox", "message_outbox");
    await assertDenied(
      pg,
      role,
      "SELECT * FROM contact_message_write_failures",
      "contact_message_write_failures",
    );
  }

  /* Writes are refused too: reading is not the only risk. */
  await assertDenied(
    pg,
    "anon",
    `INSERT INTO contact_messages (full_name, email, subject, message, status)
     VALUES ('Synthetic Attacker', 'attacker@example.test', 'x', 'x', 'new')`,
    "anon insert into contact_messages",
  );
  await assertDenied(pg, "authenticated", "DELETE FROM contact_messages", "authenticated delete");
  await assertDenied(
    pg,
    "authenticated",
    `INSERT INTO message_outbox (message_id, recipient, dedupe_key, kind, channel)
     VALUES (NULL, 'x@example.test', 'x', 'notification', 'email')`,
    "authenticated insert into message_outbox",
  );
});

test("RLS still hides every row if a SELECT grant is re-added", async (t) => {
  const pg = await openLikeSupabase();
  t.after(() => pg.close());

  await pg.query(
    `INSERT INTO contact_messages (full_name, email, phone, subject, message, status)
     VALUES ('Synthetic Sender', 'synthetic@example.test', NULL, 'General enquiry',
             'Another synthetic message.', 'new')`,
  );

  /* The worst case: an operator re-grants by hand. RLS is the second barrier. */
  await pg.exec("GRANT SELECT ON contact_messages TO anon;");

  const asAnon = await asRole<{ n: number }>(pg, "anon", "SELECT count(*)::int AS n FROM contact_messages");
  assert.equal(asAnon[0]!.n, 0, "anon sees zero rows even with SELECT granted");

  const asOwner = await pg.query<{ n: number }>("SELECT count(*)::int AS n FROM contact_messages");
  assert.equal(asOwner.rows[0]!.n, 1, "the owner still sees the row");

  await pg.exec("REVOKE SELECT ON contact_messages FROM anon;");
});

test("the application role keeps working after the hardening", async (t) => {
  const pg = await openLikeSupabase();
  t.after(() => pg.close());

  /* The application's own insert path: a 20-character (80-bit) reference. */
  const inserted = await pg.query<{ id: string; reference: string }>(
    `INSERT INTO contact_messages (full_name, email, phone, subject, message, status, reference)
     VALUES ('Synthetic Sender', 'synthetic@example.test', NULL, 'General enquiry',
             'The application writes as the table owner.', 'new', 'ABCDEF0123456789ABCD')
     RETURNING id, reference`,
  );
  const id = inserted.rows[0]!.id;
  assert.match(inserted.rows[0]!.reference, /^[0-9A-F]{20}$/, "the 80-bit reference is retained");

  await pg.query(
    `INSERT INTO contact_message_notes (message_id, body) VALUES ($1, 'internal note')`,
    [id],
  );
  await pg.query(
    `INSERT INTO contact_message_events (message_id, action, detail) VALUES ($1, 'created', 'test')`,
    [id],
  );
  await pg.query(
    `INSERT INTO message_outbox (message_id, recipient, dedupe_key, kind, channel)
     VALUES ($1, 'office@example.test', 'dedupe-1', 'notification', 'email')`,
    [id],
  );
  await pg.query(
    `INSERT INTO contact_message_write_failures (message_id, reference, kind, detail)
     VALUES ($1, 'ABCDEF0123456789ABCD', 'timeline', 'synthetic failure')`,
    [id],
  );

  const counts = await pg.query<{ messages: number; notes: number; events: number; outbox: number; failures: number }>(
    `SELECT (SELECT count(*)::int FROM contact_messages) AS messages,
            (SELECT count(*)::int FROM contact_message_notes) AS notes,
            (SELECT count(*)::int FROM contact_message_events) AS events,
            (SELECT count(*)::int FROM message_outbox) AS outbox,
            (SELECT count(*)::int FROM contact_message_write_failures) AS failures`,
  );
  assert.deepEqual(counts.rows[0], { messages: 1, notes: 1, events: 1, outbox: 1, failures: 1 });
});
