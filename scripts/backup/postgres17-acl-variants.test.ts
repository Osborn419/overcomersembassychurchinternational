/** Guards for the ACL variant harness. The real behaviour is exercised in the workflow. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { VARIANTS, assertSameSchemaOid, parseSchemaState, SCHEMA_IDENTITY_SQL, SCHEMA_STATE_SQL } from "./postgres17-acl-variants";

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
  assert.ok(owner.setup.some((s) => /ALTER SCHEMA public OWNER TO oeci_variant_owner/.test(s)));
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
