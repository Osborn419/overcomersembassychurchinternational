/** Guards for the ACL variant harness. The real behaviour is exercised in the workflow. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { VARIANTS, assertDatabaseAvailable, assertSameSchemaOid, cleanupVariantResources, databaseOwnedAfterCreate, parseSchemaState, roleOwnedAfterCreate, SCHEMA_IDENTITY_SQL, SCHEMA_STATE_SQL, variantRoleName } from "./postgres17-acl-variants";

test("the variant set covers the required public-schema properties", () => {
  const names = VARIANTS.map((v) => v.name);
  for (const required of ["standard", "public-usage-revoked", "non-default-owner", "schema-comment", "explicit-grants"]) {
    assert.ok(names.includes(required), `${required} must be exercised`);
  }
});

test("the revoked variant really revokes USAGE from PUBLIC", () => {
  const revoked = VARIANTS.find((v) => v.name === "public-usage-revoked")!;
  assert.ok(revoked.setup.some((s) => /REVOKE USAGE ON SCHEMA public FROM PUBLIC/.test(s)));
});

test("the owner variant changes the owner to a non-default role", () => {
  const owner = VARIANTS.find((v) => v.name === "non-default-owner")!;
  assert.ok(owner.setup.some((s) => /ALTER SCHEMA public OWNER TO \{\{role\}\}/.test(s)));
});

test("schema state is read from the catalog, including the default ACL", () => {
  assert.match(SCHEMA_STATE_SQL, /acldefault\('n'/, "a NULL acl must expand to the real default");
  const state = parseSchemaState("pg_database_owner|rehearsal schema comment|PUBLIC=USAGE,anon=USAGE\n");
  assert.deepEqual(state, { owner: "pg_database_owner", comment: "rehearsal schema comment", acl: "PUBLIC=USAGE,anon=USAGE" });
  assert.throws(() => parseSchemaState("\n"), /could not be read/);
});

test("the destination schema identity is checked by OID", () => {
  assert.match(SCHEMA_IDENTITY_SQL, /SELECT oid FROM pg_namespace WHERE nspname = 'public'/);
  assert.equal(assertSameSchemaOid("16386\n", "16386", "standard"), "16386");
  assert.throws(() => assertSameSchemaOid("16386", "16400", "standard"), /was replaced/);
  assert.throws(() => assertSameSchemaOid("", "16400", "standard"), /could not be read/);
});

test("the variant role name is per-run and validated", () => {
  const role = variantRoleName("abc123");
  assert.equal(role, "oeci_variant_abc123");
  assert.throws(() => variantRoleName("Bad-Id"), /unsafe/);
  assert.throws(() => variantRoleName("x".repeat(20)), /unsafe/);
});

test("a role this run did not create is never dropped", async () => {
  const executed: string[] = [];
  const report = await cleanupVariantResources({ databases: ["oeci_acl_src_a"], role: null }, async (sql) => {
    executed.push(sql);
    return sql.startsWith("SELECT 1 FROM pg_database") ? { code: 0, stdout: "", stderr: "" } : { code: 0, stdout: "", stderr: "" };
  });
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.droppedDatabases, ["oeci_acl_src_a"]);
  assert.equal(executed.some((sql) => /DROP ROLE/.test(sql)), false, "no role is touched");
});

test("an owned role is dropped only after both databases are gone", async () => {
  const executed: string[] = [];
  const report = await cleanupVariantResources({ databases: ["oeci_acl_src_a", "oeci_acl_dst_a"], role: "oeci_variant_abc123" }, async (sql) => {
    executed.push(sql);
    return { code: 0, stdout: "", stderr: "" };
  });
  assert.deepEqual(report.errors, []);
  assert.equal(report.droppedRole, "oeci_variant_abc123");
  const roleIndex = executed.findIndex((sql) => /DROP ROLE/.test(sql));
  const lastDbIndex = executed.map((sql) => /DROP DATABASE/.test(sql)).lastIndexOf(true);
  assert.ok(roleIndex > lastDbIndex, "databases are dropped first");
  assert.ok(executed.some((sql) => /FROM pg_roles WHERE rolname/.test(sql)), "the role's absence is confirmed");
});

test("a surviving database keeps the role and fails the cleanup", async () => {
  const executed: string[] = [];
  const report = await cleanupVariantResources({ databases: ["oeci_acl_src_a"], role: "oeci_variant_abc123" }, async (sql) => {
    executed.push(sql);
    if (sql.startsWith("DROP DATABASE")) return { code: 1, stdout: "", stderr: "is being accessed by other users" };
    return { code: 0, stdout: "", stderr: "" };
  });
  assert.ok(report.errors.some((e) => /could not be dropped/.test(e.message)));
  assert.equal(report.droppedRole, null);
  assert.equal(executed.some((sql) => /DROP ROLE/.test(sql)), false, "the role is kept");
});

test("a failed role drop is reported, not ignored", async () => {
  const report = await cleanupVariantResources({ databases: ["oeci_acl_src_a"], role: "oeci_variant_abc123" }, async (sql) => {
    if (sql.startsWith("DROP ROLE")) return { code: 1, stdout: "", stderr: "cannot be dropped" };
    return { code: 0, stdout: "", stderr: "" };
  });
  assert.equal(report.droppedRole, null);
  assert.ok(report.errors.some((e) => /dropping the role failed/.test(e.message)));
});

test("a role outside this run's naming scheme is refused", async () => {
  const report = await cleanupVariantResources({ databases: ["oeci_acl_src_a"], role: "postgres" }, async () => ({ code: 0, stdout: "", stderr: "" }));
  assert.ok(report.errors.some((e) => /does not own/.test(e.message)));
});

test("a role created by a failed CREATE is never owned, so a race cannot delete it", async () => {
  /* The role appeared between the existence check and the create: CREATE ROLE exits 1. */
  const owned = roleOwnedAfterCreate('CREATE ROLE "oeci_variant_race" NOLOGIN', 1, false);
  assert.equal(owned, false);

  const executed: string[] = [];
  const report = await cleanupVariantResources({ databases: ["oeci_acl_src_race"], role: owned ? "oeci_variant_race" : null }, async (sql) => {
    executed.push(sql);
    return { code: 0, stdout: "", stderr: "" };
  });
  assert.deepEqual(report.errors, []);
  assert.equal(report.droppedRole, null);
  assert.equal(executed.some((sql) => /DROP ROLE/.test(sql)), false, "the raced role is left untouched");

  /* And a successful create does confer ownership. */
  assert.equal(roleOwnedAfterCreate('CREATE ROLE "oeci_variant_race" NOLOGIN', 0, false), true);
  assert.equal(roleOwnedAfterCreate("GRANT USAGE ON SCHEMA public TO anon", 0, false), false, "other statements confer nothing");
});

test("a failed CREATE DATABASE owns nothing, so nothing is dropped", async () => {
  const owned: string[] = [];
  if (databaseOwnedAfterCreate(1, false)) owned.push("oeci_acl_src_x");
  const executed: string[] = [];
  /* A role can only be owned if a database was created, so nothing is owned here at all. */
  const report = await cleanupVariantResources({ databases: owned, role: null }, async (sql) => {
    executed.push(sql);
    return { code: 0, stdout: "", stderr: "" };
  });
  assert.deepEqual(owned, []);
  assert.deepEqual(executed, [], "nothing is dropped and the role is untouched");
  assert.deepEqual(report.errors, []);
});

test("only the owned database is dropped when the second create fails", async () => {
  const owned: string[] = [];
  for (const [name, code] of [["oeci_acl_src_x", 0], ["oeci_acl_dst_x", 1]] as const) {
    if (databaseOwnedAfterCreate(code, false)) owned.push(name);
  }
  const executed: string[] = [];
  await cleanupVariantResources({ databases: owned, role: null }, async (sql) => {
    executed.push(sql);
    return { code: 0, stdout: "", stderr: "" };
  });
  assert.deepEqual(owned, ["oeci_acl_src_x"]);
  assert.ok(executed.some((sql) => sql.includes("oeci_acl_src_x")));
  assert.equal(executed.some((sql) => sql.includes("oeci_acl_dst_x")), false, "the unowned database is never touched");
});

test("a pre-existing database is refused before it can be adopted", () => {
  assert.throws(() => assertDatabaseAvailable("oeci_acl_src_x", "1\n"), /refusing to adopt/);
  assert.doesNotThrow(() => assertDatabaseAvailable("oeci_acl_src_x", "\n"));
});

test("an owned role is kept while an expected database remains", async () => {
  const executed: string[] = [];
  const report = await cleanupVariantResources(
    { databases: ["oeci_acl_src_x", "oeci_acl_dst_x"], role: "oeci_variant_x" },
    async (sql) => {
      executed.push(sql);
      if (sql.includes("oeci_acl_dst_x") && sql.startsWith("DROP DATABASE")) return { code: 1, stdout: "", stderr: "busy" };
      return { code: 0, stdout: "", stderr: "" };
    },
  );
  assert.equal(report.droppedRole, null);
  assert.equal(executed.some((sql) => /DROP ROLE/.test(sql)), false);
  assert.ok(report.errors.some((e) => /kept because/.test(e.message)));
});
