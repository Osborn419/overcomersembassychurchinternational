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
 * roles first, default privileges second, then the initial table-closing step
 * (010), followed by the additive steps and the whole-schema lockdown (014).
 */
async function openLikeSupabase(): Promise<PGlite> {
  const pg = await PGlite.create();

  await pg.exec(
    "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;",
  );

  /*
   * 010 must close the tables it creates. A table created later would be born exposed
   * to the Supabase roles unless that migration closes it too; the whole-schema
   * lockdown is separately provided by 014. 011 adds columns to `events` and creates no
   * table, so it is allowed after it — and is applied here to prove that.
   */
  const rlsIndex = MIGRATIONS.findIndex((migration) => migration.name === "010_message_delivery");
  assert.notEqual(rlsIndex, -1, "the initial table-closing migration (010_message_delivery) must exist");
  /*
   * A table-creating migration after 010 inherits Supabase's
   * default privileges, so it must close the table in the same step. This used to
   * be a blanket ban; 012_church_operations legitimately adds the attendance,
   * visitor, live, FAQ and giving tables, so the rule now checks the actual
   * requirement instead of the shape of the step: every such migration must
   * enable row level security and revoke the client roles itself. The next test
   * then proves the result against a Supabase-shaped database.
   */
  for (const migration of MIGRATIONS.slice(rlsIndex + 1)) {
    if (!/CREATE\s+TABLE/i.test(migration.sql)) continue;
    assert.match(
      migration.sql,
      /ENABLE ROW LEVEL SECURITY/i,
      `${migration.name} creates a table after 010, so it must enable row level security`,
    );
    assert.match(
      migration.sql,
      /REVOKE\s+ALL\s+ON[\s\S]*FROM\s+[\s\S]*anon[\s\S]*authenticated/i,
      `${migration.name} creates a table after 010, so it must revoke the client roles`,
    );
  }

  for (const migration of MIGRATIONS.slice(0, rlsIndex)) {
    await pg.exec(migration.sql);
  }

  /* Supabase's default privileges: existing tables and every table created later. */
  await pg.exec(
    "GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;",
  );
  await pg.exec(
    "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;",
  );
  await pg.exec(
    "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;",
  );
  await pg.exec(
    "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;",
  );

  for (const migration of MIGRATIONS.slice(rlsIndex)) {
    await pg.exec(migration.sql);
  }

  return pg;
}

/**
 * The same Supabase-shaped database, stopped at a chosen migration: everything up
 * to and including `name` is applied, with Supabase's default privileges in place
 * before the later steps. Used to build the state the lockdown finds — objects
 * that already exist and already carry the broad grants — before 014 runs.
 */
async function openThrough(name: string): Promise<PGlite> {
  const pg = await PGlite.create();

  await pg.exec(
    "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;",
  );

  const index = MIGRATIONS.findIndex((migration) => migration.name === name);
  assert.notEqual(index, -1, `${name} must exist`);

  for (const migration of MIGRATIONS.slice(0, index + 1)) {
    await pg.exec(migration.sql);
  }

  await pg.exec(
    "GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;",
  );
  await pg.exec(
    "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;",
  );
  await pg.exec(
    "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;",
  );
  await pg.exec(
    "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;",
  );

  return pg;
}

/** Read the ACL PostgreSQL stores for a public function. */
async function functionAcl(
  pg: PGlite,
  name: string,
): Promise<string> {
  const rows = await pg.query<{ acl: string | null }>(
    `SELECT array_to_string(p.proacl, ',') AS acl
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = $1`,
    [name],
  );
  return rows.rows[0]?.acl ?? "";
}

/**
 * Match a grantee in an ACL string. PUBLIC is stored with an empty grantee name
 * (`=X/postgres`), so it needs its own pattern; every other role is `role=privs`.
 */
function granteePattern(grantee: string): RegExp {
  return grantee === "PUBLIC" ? /(^|,)=/ : new RegExp(`(^|,)\\s*${grantee}=`);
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

/**
 * Every table created *after* 010 is still closed.
 *
 * This is the test that would catch a future migration adding a table and
 * forgetting the revoke: the database here has Supabase's default privileges
 * granting `anon` and `authenticated` everything on every new table.
 */
test("tables created after 010 are born closed, not exposed", async (t) => {
  const pg = await openLikeSupabase();
  t.after(() => pg.close());

  const rlsIndex = MIGRATIONS.findIndex((migration) => migration.name === "010_message_delivery");
  const created: string[] = [];
  for (const migration of MIGRATIONS.slice(rlsIndex + 1)) {
    for (const match of migration.sql.matchAll(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([a-z_]+)/gi)) {
      created.push(match[1]);
    }
  }
  assert.ok(created.length > 0, "this test is only meaningful if later steps add tables");

  const rels = await pg.query<{ relname: string; relrowsecurity: boolean; acl: string | null }>(
    `SELECT c.relname, c.relrowsecurity, array_to_string(c.relacl, ',') AS acl FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = ANY($1)`,
    [created],
  );
  assert.equal(rels.rows.length, created.length, "every later table exists");
  for (const row of rels.rows) {
    assert.equal(row.relrowsecurity, true, `${row.relname} must have RLS enabled`);
    for (const role of CLIENT_ROLES) {
      assert.equal(
        new RegExp(`(^|,)\\s*${role}=`).test(row.acl ?? ""),
        false,
        `${row.relname} must not carry a grant for ${role}`,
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

/*
 * The default-privilege half of the fix. Revoking on the five existing tables
 * only helps until the next migration creates a table, at which point Supabase's
 * default ACL hands it to `anon` and `authenticated` again. This proves the
 * ALTER DEFAULT PRIVILEGES statement in 010 closes that path, and that it did
 * not touch `service_role`.
 */
test("a table created after the migration is not born exposed", async (t) => {
  const pg = await openLikeSupabase();
  t.after(() => pg.close());

  await pg.exec("CREATE TABLE public.rls_default_probe (id integer PRIMARY KEY, note text)");
  await pg.exec("INSERT INTO public.rls_default_probe (id, note) VALUES (1, 'synthetic')");

  const probe = await pg.query<{ acl: string | null }>(
    `SELECT array_to_string(c.relacl, ',') AS acl
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'rls_default_probe'`,
  );
  const acl = probe.rows[0]?.acl ?? "";
  assert.ok(acl.length > 0, "the probe table carries an ACL, so the assertion below means something");

  for (const role of CLIENT_ROLES) {
    assert.equal(
      new RegExp(`(^|,)\\s*${role}=`).test(acl),
      false,
      `a new table must not carry a grant for ${role}`,
    );
  }
  assert.match(
    acl,
    /(^|,)\s*service_role=/,
    "service_role keeps its default privilege: only anon and authenticated were revoked",
  );

  await assertDenied(pg, "anon", "SELECT note FROM public.rls_default_probe", "future table read");
  await assertDenied(
    pg,
    "authenticated",
    "SELECT note FROM public.rls_default_probe",
    "future table read",
  );
  await assertDenied(
    pg,
    "anon",
    "INSERT INTO public.rls_default_probe (id, note) VALUES (2, 'x')",
    "future table write",
  );

  const owned = await pg.query<{ note: string }>("SELECT note FROM public.rls_default_probe");
  assert.equal(owned.rows[0]?.note, "synthetic", "the owner still reads the row normally");

  /* The stored defaults themselves no longer name either client role. */
  const defaults = await pg.query<{ acl: string | null }>(
    `SELECT array_to_string(defaclacl, ',') AS acl
       FROM pg_default_acl
      WHERE defaclobjtype = 'r'`,
  );
  assert.ok(defaults.rows.length > 0, "the service_role default is still recorded");
  for (const row of defaults.rows) {
    for (const role of CLIENT_ROLES) {
      assert.equal(
        new RegExp(`(^|,)\\s*${role}=`).test(row.acl ?? ""),
        false,
        `no default privilege may name ${role}`,
      );
    }
  }

  /*
   * The control. Put Supabase's default back, exactly as it was before 010, and
   * show that a new table then DOES carry the grant. Without this, the test above
   * could pass simply because the harness never granted anything.
   */
  await pg.exec(
    "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;",
  );
  await pg.exec("CREATE TABLE public.rls_default_control (id integer PRIMARY KEY)");
  const control = await pg.query<{ acl: string | null }>(
    `SELECT array_to_string(c.relacl, ',') AS acl
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'rls_default_control'`,
  );
  for (const role of CLIENT_ROLES) {
    assert.match(
      control.rows[0]?.acl ?? "",
      new RegExp(`(^|,)\\s*${role}=`),
      `control: with the default restored, a new table is exposed to ${role}`,
    );
  }

  await pg.exec("DROP TABLE public.rls_default_control");
  await pg.exec("DROP TABLE public.rls_default_probe");
});

/*
 * The whole-schema half of the fix (014).
 *
 * The staging rehearsal on a real PostgreSQL 19 server found thirty-four tables —
 * `profiles`, `sessions`, `owner_recovery_codes`, `giving_records` among them — still
 * granted to `anon` and `authenticated`. Only the tables whose own migration closed
 * them were protected; everything from 002–009 kept Supabase's default grants. 014
 * revokes across the schema, stops future tables inheriting the grants, and turns on
 * row level security everywhere. This test holds that to account.
 */
test("after every migration no table is reachable by the client roles", async (t) => {
  const pg = await openLikeSupabase();
  t.after(() => pg.close());

  const tables = await pg.query<{ name: string; acl: string | null; rls: boolean }>(
    `SELECT c.relname AS name,
            array_to_string(c.relacl, ',') AS acl,
            c.relrowsecurity AS rls
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY c.relname`,
  );

  assert.ok(tables.rows.length >= 49, `expected the full schema, found ${tables.rows.length} tables`);

  const exposed: string[] = [];
  const unprotected: string[] = [];
  for (const table of tables.rows) {
    for (const role of CLIENT_ROLES) {
      if (new RegExp(`(^|,)\\s*${role}=`).test(table.acl ?? "")) exposed.push(`${table.name} → ${role}`);
    }
    if (!table.rls) unprotected.push(table.name);
    assert.match(
      table.acl ?? "",
      /(^|,)\s*service_role=/,
      `${table.name} must retain its explicit service_role grant`,
    );
  }

  assert.deepEqual(exposed, [], `tables still granted to a client role: ${exposed.join(", ")}`);
  assert.deepEqual(unprotected, [], `tables without row level security: ${unprotected.join(", ")}`);

  /* And the roles are refused at the door, not merely filtered by a policy. */
  for (const table of ["profiles", "sessions", "giving_records", "attendance_records"]) {
    await assertDenied(pg, "anon", `SELECT count(*) FROM public.${table}`, `${table} read`);
    await assertDenied(pg, "authenticated", `SELECT count(*) FROM public.${table}`, `${table} read`);
  }

  /* The owner — the role the application actually connects as — is unaffected. */
  const owned = await pg.query<{ n: number }>("SELECT count(*)::int AS n FROM public.profiles");
  assert.equal(typeof owned.rows[0]?.n, "number", "the owner still reads every table");
});

/*
 * The function-execution half of the final security pass (014, hardened).
 *
 * PostgreSQL grants EXECUTE on functions to PUBLIC by default, so revoking from
 * `anon` and `authenticated` alone leaves the function path open: any role with no
 * grant of its own — which is every role, including the two client roles — can
 * still call a public function. The hardened 014 revokes from PUBLIC as well, on
 * existing functions and in the default privileges, and corrects the default
 * privileges of both object-creating roles (`postgres`, `supabase_admin`) in the
 * schema-specific and the global form.
 */

test("the lockdown revokes client-role and PUBLIC execution on existing functions", async (t) => {
  const pg = await openThrough("013_pastor_biography");
  t.after(() => pg.close());

  /* A function that exists before the lockdown, with the broad grants a fresh
     Supabase project hands out: the client roles and PUBLIC can all execute it. */
  await pg.exec(
    "CREATE FUNCTION public.lockdown_existing_probe() RETURNS integer " +
      "LANGUAGE sql IMMUTABLE AS 'SELECT 42'",
  );
  await pg.exec("GRANT EXECUTE ON FUNCTION public.lockdown_existing_probe() TO anon, authenticated;");
  await pg.exec("GRANT EXECUTE ON FUNCTION public.lockdown_existing_probe() TO PUBLIC;");

  const before = await pg.query<{ n: number }>("SELECT public.lockdown_existing_probe() AS n");
  assert.equal(before.rows[0]?.n, 42, "the owner can call the function before the lockdown");

  const beforeAcl = await functionAcl(pg, "lockdown_existing_probe");
  for (const grantee of ["anon", "authenticated", "PUBLIC"]) {
    assert.match(
      beforeAcl,
      granteePattern(grantee),
      `control: ${grantee} can execute the function before 014`,
    );
  }

  /* Apply the lockdown and everything that follows it. */
  const lockdownIndex = MIGRATIONS.findIndex((migration) => migration.name === "014_client_role_lockdown");
  assert.notEqual(lockdownIndex, -1, "014_client_role_lockdown must exist");
  for (const migration of MIGRATIONS.slice(lockdownIndex)) {
    await pg.exec(migration.sql);
  }

  const acl = await functionAcl(pg, "lockdown_existing_probe");
  for (const grantee of ["anon", "authenticated", "PUBLIC"]) {
    assert.equal(
      granteePattern(grantee).test(acl),
      false,
      `the function must no longer carry an execute grant for ${grantee}`,
    );
  }

  await assertDenied(pg, "anon", "SELECT public.lockdown_existing_probe()", "existing function call");
  await assertDenied(pg, "authenticated", "SELECT public.lockdown_existing_probe()", "existing function call");

  /* PUBLIC itself: a role with no grant of its own is refused, which is exactly
     what the PUBLIC revoke achieves. */
  await pg.exec("CREATE ROLE public_probe NOLOGIN;");
  await assertDenied(pg, "public_probe", "SELECT public.lockdown_existing_probe()", "PUBLIC execution");

  /* The owner — the application's server-side connection — still calls it. */
  const after = await pg.query<{ n: number }>("SELECT public.lockdown_existing_probe() AS n");
  assert.equal(after.rows[0]?.n, 42, "the owner still calls the function after the lockdown");
});

test("functions created after the lockdown are born closed", async (t) => {
  const pg = await openLikeSupabase();
  t.after(() => pg.close());

  await pg.exec(
    "CREATE FUNCTION public.lockdown_future_probe() RETURNS integer " +
      "LANGUAGE sql IMMUTABLE AS 'SELECT 7'",
  );

  /* The harness granted Supabase's function defaults before the migrations, so
     without 014's default-privilege revoke this function would carry anon=X and
     authenticated=X. It must carry neither, nor PUBLIC. */
  const acl = await functionAcl(pg, "lockdown_future_probe");
  for (const grantee of ["anon", "authenticated", "PUBLIC"]) {
    assert.equal(
      granteePattern(grantee).test(acl),
      false,
      `a new function must not carry an execute grant for ${grantee}`,
    );
  }
  assert.match(
    acl,
    /(^|,)\s*service_role=/,
    "service_role keeps its default function grant: only the client roles and PUBLIC were revoked",
  );

  await assertDenied(pg, "anon", "SELECT public.lockdown_future_probe()", "future function call");
  await assertDenied(pg, "authenticated", "SELECT public.lockdown_future_probe()", "future function call");
  await pg.exec("CREATE ROLE public_probe NOLOGIN;");
  await assertDenied(pg, "public_probe", "SELECT public.lockdown_future_probe()", "PUBLIC execution");

  const owned = await pg.query<{ n: number }>("SELECT public.lockdown_future_probe() AS n");
  assert.equal(owned.rows[0]?.n, 7, "the owner still calls the new function");
});

test("postgres defaults are corrected globally and in public; reserved Supabase defaults remain untouched", async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());

  await pg.exec(
    "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;" +
      " CREATE ROLE supabase_admin NOLOGIN; CREATE ROLE public_probe NOLOGIN;" +
      " GRANT CREATE ON SCHEMA public TO supabase_admin;",
  );

  /* Simulate grants handed out to application objects created by postgres. */
  await pg.exec(
    "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT ALL ON TABLES TO anon, authenticated;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT ALL ON FUNCTIONS TO anon, authenticated;",
  );
  /* Hosted Supabase protects this role's ACLs. No object is owned by it in public. */
  await pg.exec(
    "ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;",
  );

  for (const migration of MIGRATIONS) {
    await pg.exec(migration.sql);
  }

  await pg.exec(
    "CREATE TABLE public.postgres_born_probe (id integer PRIMARY KEY);" +
      " CREATE FUNCTION public.postgres_born_fn() RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 1';" +
      " CREATE SCHEMA other;" +
      " CREATE TABLE other.global_probe (id integer);" +
      " CREATE FUNCTION other.global_fn() RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 2';",
  );

  const tableAcl = async (schema: string, table: string) => {
    const rows = await pg.query<{ acl: string | null }>(
      `SELECT array_to_string(c.relacl, ',') AS acl
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1 AND c.relname = $2`,
      [schema, table],
    );
    return rows.rows[0]?.acl ?? "";
  };
  for (const [schema, table] of [
    ["public", "postgres_born_probe"],
    ["other", "global_probe"],
  ] as const) {
    const acl = await tableAcl(schema, table);
    for (const role of CLIENT_ROLES) {
      assert.equal(
        new RegExp(`(^|,)\\s*${role}=`).test(acl),
        false,
        `${schema}.${table} (created after 014) must not carry a grant for ${role}`,
      );
    }
  }

  const fnRows = await pg.query<{ acl: string | null; schema_name: string; name: string }>(
    `SELECT p.proacl::text AS acl, n.nspname AS schema_name, p.proname AS name
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE (n.nspname, p.proname) IN (('public', 'postgres_born_fn'), ('other', 'global_fn'))`,
  );
  assert.equal(fnRows.rows.length, 2);
  for (const row of fnRows.rows) {
    const acl = row.acl ?? "";
    for (const grantee of ["anon", "authenticated", "PUBLIC"]) {
      assert.equal(
        granteePattern(grantee).test(acl),
        false,
        `${row.schema_name}.${row.name} must not grant execution to ${grantee}`,
      );
    }
  }

  /* The protected role defaults have not been changed, but no public object is
     owned by that role, so they cannot create an exposed object in this schema. */
  const adminDefaults = await pg.query<{ acl: string | null }>(
    `SELECT d.defaclacl::text AS acl
       FROM pg_default_acl d
       JOIN pg_roles r ON r.oid = d.defaclrole
       JOIN pg_namespace n ON n.oid = d.defaclnamespace
      WHERE r.rolname = 'supabase_admin' AND n.nspname = 'public'`,
  );
  assert.ok(adminDefaults.rows.some((row) => /anon=|authenticated=/.test(row.acl ?? "")));
  const adminOwned = await pg.query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_roles r ON r.oid = c.relowner
      WHERE n.nspname = 'public' AND r.rolname = 'supabase_admin'`,
  );
  assert.equal(adminOwned.rows[0]?.n, 0);

  /* Restore a known unsafe postgres default as a control: the next table is exposed. */
  await pg.exec(
    "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon;",
  );
  await pg.exec("CREATE TABLE public.schema_specific_control (id integer PRIMARY KEY)");
  assert.match(await tableAcl("public", "schema_specific_control"), /(^|,)\\s*anon=/);

  const ownedTable = await pg.query<{ id: number }>("SELECT id FROM public.postgres_born_probe");
  assert.equal(ownedTable.rows.length, 0, "the owner still reads the table it created");
  const ownedFn = await pg.query<{ n: number }>("SELECT public.postgres_born_fn() AS n");
  assert.equal(ownedFn.rows[0]?.n, 1, "the owner still calls the function it created");
});

test("014 pins postgres function defaults even when no service_role default exists", async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());

  await pg.exec(
    "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN; CREATE ROLE public_probe NOLOGIN;",
  );
  await pg.exec("CREATE SCHEMA other; GRANT USAGE ON SCHEMA other TO public_probe;");
  /* Deliberately leave service_role out. A revoked final function grant must
     not remove the default ACL row and silently restore PUBLIC EXECUTE. */
  await pg.exec(
    "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT ALL ON FUNCTIONS TO anon, authenticated;",
  );

  const lockdown = MIGRATIONS.find((migration) => migration.name === "014_client_role_lockdown");
  assert.ok(lockdown);
  await pg.exec(lockdown.sql);

  await pg.exec(
    "CREATE FUNCTION public.no_service_role_public_fn() RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 1';" +
      " CREATE FUNCTION other.no_service_role_global_fn() RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 2';",
  );

  for (const [schema, name] of [
    ["public", "no_service_role_public_fn"],
    ["other", "no_service_role_global_fn"],
  ] as const) {
    const rows = await pg.query<{ acl: string | null }>(
      `SELECT p.proacl::text AS acl
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = $1 AND p.proname = $2`,
      [schema, name],
    );
    const acl = rows.rows[0]?.acl ?? "";
    assert.ok(acl.length > 0, `${schema}.${name} must have an explicit safe ACL`);
    for (const grantee of ["anon", "authenticated", "PUBLIC"]) {
      assert.equal(
        granteePattern(grantee).test(acl),
        false,
        `${schema}.${name} must not carry ${grantee} execution`,
      );
    }
  }

  await assertDenied(pg, "public_probe", "SELECT public.no_service_role_public_fn()", "PUBLIC execute");
  await assertDenied(pg, "public_probe", "SELECT other.no_service_role_global_fn()", "PUBLIC execute");
});

test("014 succeeds for a non-superuser inheriting postgres without supabase_admin membership", async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());

  await pg.exec(
    "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;" +
      " CREATE ROLE supabase_admin NOLOGIN; CREATE ROLE migration_runner NOLOGIN NOSUPERUSER;" +
      " GRANT postgres TO migration_runner;" +
      " CREATE TABLE public.member_runner_existing (id integer PRIMARY KEY);" +
      " GRANT ALL ON public.member_runner_existing TO anon, authenticated;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE migration_runner IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE migration_runner IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated;",
  );
  await pg.exec("SET ROLE migration_runner");
  const identity = await pg.query<{ superuser: boolean; postgres_usage: boolean; admin_exists: boolean }>(
    `SELECT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS superuser,
            pg_has_role(current_user, 'postgres', 'USAGE') AS postgres_usage,
            EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin') AS admin_exists`,
  );
  assert.deepEqual(identity.rows[0], {
    superuser: false,
    postgres_usage: true,
    admin_exists: true,
  });

  const lockdown = MIGRATIONS.find((migration) => migration.name === "014_client_role_lockdown");
  assert.ok(lockdown);
  await pg.exec(lockdown.sql);
  await pg.exec("RESET ROLE");

  const existing = await pg.query<{ acl: string | null }>(
    "SELECT relacl::text AS acl FROM pg_class WHERE relname = 'member_runner_existing'",
  );
  assert.doesNotMatch(existing.rows[0]?.acl ?? "", /(^|,)\\s*(anon|authenticated)=/);

  await pg.exec("SET ROLE migration_runner");
  await pg.exec(
    "CREATE TABLE public.member_runner_future (id integer PRIMARY KEY);" +
      " CREATE FUNCTION public.member_runner_future_fn() RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 1';",
  );
  await pg.exec("RESET ROLE");
  const future = await pg.query<{ table_acl: string | null; function_acl: string | null }>(
    `SELECT (SELECT relacl::text FROM pg_class WHERE relname = 'member_runner_future') AS table_acl,
            (SELECT proacl::text FROM pg_proc WHERE proname = 'member_runner_future_fn') AS function_acl`,
  );
  for (const acl of [future.rows[0]?.table_acl ?? "", future.rows[0]?.function_acl ?? ""]) {
    assert.doesNotMatch(acl, /(^|,)\\s*(anon|authenticated)=/);
    assert.doesNotMatch(acl, /(^|,)=/);
  }
});

, async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());

  await pg.exec(
    "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;" +
      " CREATE ROLE supabase_admin NOLOGIN; CREATE ROLE migration_runner NOLOGIN NOSUPERUSER;" +
      " GRANT postgres TO supabase_admin; GRANT postgres TO migration_runner;" +
      " GRANT supabase_admin TO migration_runner; GRANT CREATE ON SCHEMA public TO supabase_admin;" +
      " CREATE TABLE public.member_runner_existing (id integer PRIMARY KEY);" +
      " GRANT ALL ON public.member_runner_existing TO anon, authenticated;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;" +
      " ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated;",
  );
  await pg.exec("SET ROLE migration_runner");
  const identity = await pg.query<{ superuser: boolean; postgres_usage: boolean; admin_usage: boolean }>(
    `SELECT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS superuser,
            pg_has_role(current_user, 'postgres', 'USAGE') AS postgres_usage,
            pg_has_role(current_user, 'supabase_admin', 'USAGE') AS admin_usage`,
  );
  assert.deepEqual(identity.rows[0], {
    superuser: false,
    postgres_usage: true,
    admin_usage: true,
  });

  const lockdown = MIGRATIONS.find((migration) => migration.name === "014_client_role_lockdown");
  assert.ok(lockdown);
  await pg.exec(lockdown.sql);
  await pg.exec("RESET ROLE");

  const existing = await pg.query<{ acl: string | null }>(
    "SELECT relacl::text AS acl FROM pg_class WHERE relname = 'member_runner_existing'",
  );
  assert.doesNotMatch(existing.rows[0]?.acl ?? "", /(^|,)\\s*(anon|authenticated)=/);

  await pg.exec("SET ROLE supabase_admin");
  await pg.exec("CREATE TABLE public.member_runner_future (id integer PRIMARY KEY)");
  await pg.exec(
    "CREATE FUNCTION public.member_runner_future_fn() RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 1'",
  );
  await pg.exec("RESET ROLE");
  const future = await pg.query<{ table_acl: string | null; function_acl: string | null }>(
    `SELECT (SELECT relacl::text FROM pg_class WHERE relname = 'member_runner_future') AS table_acl,
            (SELECT proacl::text FROM pg_proc WHERE proname = 'member_runner_future_fn') AS function_acl`,
  );
  for (const acl of [future.rows[0]?.table_acl ?? "", future.rows[0]?.function_acl ?? ""]) {
    assert.doesNotMatch(acl, /(^|,)\\s*(anon|authenticated)=/);
    assert.doesNotMatch(acl, /(^|,)=/);
  }
});
