/**
 * The migration inventory has to stay true.
 *
 * A rehearsal is only evidence if it describes the migrations that exist. These
 * checks fail when a migration is added, removed or reordered without regenerating
 * `docs/reviews/staging/MIGRATION-INVENTORY.md`, and they pin the two properties the
 * staging run depends on: the names are the ledger's identity, and the last migration
 * is the one that closes the Supabase client roles across the whole schema.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { MIGRATIONS } from "./schema";

const ROOT = process.cwd();
const INVENTORY = readFileSync(join(ROOT, "docs/reviews/staging/MIGRATION-INVENTORY.md"), "utf8");

test("migration names are unique, numbered and in ascending order", () => {
  const names = MIGRATIONS.map((migration) => migration.name);
  assert.equal(new Set(names).size, names.length, "two migrations share a name — the ledger would collide");

  for (const name of names) {
    assert.match(name, /^\d{3}_[a-z0-9_]+$/, `${name} is not of the form 002_core`);
  }

  const numbers = names.map((name) => Number(name.slice(0, 3)));
  assert.equal(new Set(numbers).size, numbers.length, "two migrations share a numeric prefix — collision detected");
  const sorted = [...numbers].sort((a, b) => a - b);
  assert.deepEqual(numbers, sorted, "the array must be in ascending numeric order");
  assert.equal(numbers[0], 2, "the ledger starts at 002; 001 never existed");
});

test("the inventory document lists every migration, in the same order", () => {
  const documented = [...INVENTORY.matchAll(/^\| \d+ \| `([a-z0-9_]+)`/gm)].map((match) => match[1]);
  assert.deepEqual(
    documented,
    MIGRATIONS.map((migration) => migration.name),
    "docs/reviews/staging/MIGRATION-INVENTORY.md is stale — regenerate it with npm run staging:report",
  );
});

test("the whole-schema lockdown is present and later table migrations close themselves", () => {
  const lockdownIndex = MIGRATIONS.findIndex((migration) => migration.name === "014_client_role_lockdown");
  assert.notEqual(lockdownIndex, -1, "014_client_role_lockdown must be present");
  const lockdown = MIGRATIONS[lockdownIndex];
  assert.match(lockdown?.sql ?? "", /REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated/);
  assert.match(
    lockdown?.sql ?? "",
    /ALTER DEFAULT PRIVILEGES FOR ROLE %I%s REVOKE ALL ON TABLES/,
    "014 must generate default-privilege revokes for each creator and scope",
  );
  assert.match(lockdown?.sql ?? "", /ENABLE ROW LEVEL SECURITY/);

  /*
   * Final security pass: the lockdown must also close the function-execution
   * path. PostgreSQL grants EXECUTE on functions to PUBLIC by default, so the
   * revoke has to name PUBLIC alongside the client roles, on existing functions
   * and in the default privileges, and the defaults of both object-creating
   * app object creator — postgres — and the connected migration role have to
   * be corrected in the schema-specific and the global form. Hosted Supabase
   * reserves supabase_admin, so 014 blocks if it owns any object in public.
   */
  assert.match(
    lockdown?.sql ?? "",
    /REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated, PUBLIC/,
    "014 must revoke function execution from the client roles and PUBLIC",
  );
  assert.match(
    lockdown?.sql ?? "",
    /ALTER DEFAULT PRIVILEGES FOR ROLE %I%s REVOKE ALL ON FUNCTIONS FROM anon, authenticated, PUBLIC/,
    "014 must withdraw the function default privileges from the client roles and PUBLIC",
  );
  assert.match(
    lockdown?.sql ?? "",
    /ARRAY\['postgres', current_user\]/,
    "014 must correct postgres and the connected migration creator's defaults",
  );
  assert.match(
    lockdown?.sql ?? "",
    /owner_role\.rolname = 'supabase_admin'/,
    "014 must refuse protected Supabase-owned objects in public rather than pretend it can revoke their defaults",
  );
  assert.match(
    lockdown?.sql ?? "",
    /ARRAY\['global', 'public'\]/,
    "014 must correct both global and public-specific defaults",
  );
  assert.match(
    lockdown?.sql ?? "",
    /GRANT EXECUTE ON FUNCTIONS TO %I/,
    "014 must pin an explicit owner-only function default instead of restoring PUBLIC EXECUTE",
  );
  assert.match(
    lockdown?.sql ?? "",
    /pg_default_acl/,
    "014 must verify the stored default ACLs before committing",
  );

  /*
   * 014 stays the whole-schema lockdown. 015 (programme promotion and audio) and
   * 016 (academy AI and best scores) were written after it, so each has to close
   * its own tables the way 012 and 013 do — otherwise they would be born with
   * Supabase's default grants. Asserted as a rule over every later migration
   * rather than by name, so the next one cannot quietly skip it.
   */
  const later = MIGRATIONS.slice(lockdownIndex + 1);
  assert.ok(later.length >= 2, "015 and 016 follow the lockdown");
  for (const migration of later) {
    if (!/CREATE TABLE/i.test(migration.sql)) continue;
    assert.match(migration.sql, /ENABLE ROW LEVEL SECURITY/i, `${migration.name} creates a table without RLS`);
    assert.match(migration.sql, /REVOKE ALL ON [\s\S]{0,400}FROM anon, authenticated/i, `${migration.name} creates a table without revoking client roles`);
  }
});

test("every table-creating migration after 010 closes its own tables", () => {
  const rlsIndex = MIGRATIONS.findIndex((migration) => migration.name === "010_message_delivery");
  assert.notEqual(rlsIndex, -1);
  for (const migration of MIGRATIONS.slice(rlsIndex + 1)) {
    if (!/CREATE TABLE/i.test(migration.sql)) continue;
    assert.match(migration.sql, /ENABLE ROW LEVEL SECURITY/i, `${migration.name} creates a table without RLS`);
  }
});
