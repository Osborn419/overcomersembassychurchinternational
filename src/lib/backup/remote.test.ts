import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compareCatalogs,
  decideVerdict,
  redactDatabaseUrl,
  renderReport,
  type Catalog,
  type Manifest,
} from "@/lib/backup/remote";

function catalog(overrides: Partial<Catalog> = {}): Catalog {
  return {
    tables: [
      { name: "profiles", owner: "postgres", rls: true, rls_forced: false },
      { name: "contact_messages", owner: "postgres", rls: true, rls_forced: false },
    ],
    columns: [
      { table_name: "profiles", column_name: "id", data_type: "uuid", is_nullable: "NO", column_default: "gen_random_uuid()", is_identity: "NO", identity_generation: null, is_generated: "NEVER", generation_expression: null },
      { table_name: "profiles", column_name: "full_name", data_type: "text", is_nullable: "NO", column_default: null, is_identity: "NO", identity_generation: null, is_generated: "NEVER", generation_expression: null },
    ],
    constraints: [
      { table_name: "profiles", name: "profiles_pkey", kind: "p", definition: "PRIMARY KEY (id)", validated: true },
      { table_name: "contact_messages", name: "contact_messages_profiles_fk", kind: "f", definition: "FOREIGN KEY (profile_id) REFERENCES profiles(id)", validated: true },
    ],
    indexes: [
      { table_name: "profiles", name: "profiles_pkey", definition: "CREATE UNIQUE INDEX profiles_pkey ON public.profiles USING btree (id)" },
    ],
    grants: [
      { schema_name: "public", table_name: "profiles", grantee: "anon", privileges: "SELECT" },
      { schema_name: "public", table_name: "profiles", grantee: "authenticated", privileges: "SELECT" },
    ],
    sequence_grants: [{ sequence_name: "contact_sequence", grantee: "anon", privileges: "USAGE" }],
    schema_grants: [{ schema_name: "public", owner: "postgres", privileges: "postgres=UC/postgres,anon=U/postgres" }],
    policies: [
      { table_name: "profiles", name: "own_profile", command: "r", roles: "authenticated", using_expression: "(auth_uid() = id)", with_check_expression: "" },
    ],
    sequences: [
      { name: "contact_sequence", data_type: "bigint", start_value: "1", increment_by: "1", max_value: "9223372036854775807", min_value: "1", cache_size: "1", cycle: false, last_value: "42", is_called: "true" },
    ],
    ledger: [{ name: "014_client_role_lockdown" }],
    counts: { profiles: 3, contact_messages: 13 },
    digests: { profiles: "aa", contact_messages: "bb" },
    ...overrides,
  };
}

const archive = (overrides: Partial<Manifest["archive"]> = {}): Manifest["archive"] => ({
  name: "oeci-production.dump.enc",
  bytes: 4096,
  sha256: "0".repeat(64),
  cipher: "AES-256-CBC (PBKDF2, 600000 iterations)",
  ...overrides,
});

test("a faithful restore has no differences and is verified", () => {
  const differences = compareCatalogs(catalog(), catalog());
  assert.deepEqual(differences, []);

  const decided = decideVerdict({ differences, archiveBytes: 4096, cipher: "AES-256-CBC", restoredTableCount: 2 });
  assert.equal(decided.verdict, "verified");
  assert.deepEqual(decided.reasons, []);
});

test("a lost table, a changed count and changed content are each named", () => {
  const restored = catalog({
    tables: [{ name: "profiles", owner: "postgres", rls: true, rls_forced: false }],
    counts: { profiles: 3 },
    digests: { profiles: "zz" },
  });
  const differences = compareCatalogs(catalog(), restored);
  const areas = differences.map((difference) => difference.area);

  assert.ok(areas.includes("tables"), "the missing table is reported");
  assert.ok(differences.some((d) => d.detail.includes("contact_messages")));
  assert.ok(areas.includes("row digests"), "changed content is reported even when the count matches");
  assert.ok(areas.includes("sequences") === false, "sequences match here");
});

test("a restore that loses the security posture fails comparison", () => {
  const restored = catalog({
    tables: [
      { name: "profiles", owner: "postgres", rls: false, rls_forced: false },
      { name: "contact_messages", owner: "postgres", rls: true, rls_forced: false },
    ],
    grants: [
      { schema_name: "public", table_name: "profiles", grantee: "anon", privileges: "DELETE,INSERT,SELECT,UPDATE" },
      { schema_name: "public", table_name: "profiles", grantee: "authenticated", privileges: "SELECT" },
    ],
    policies: [],
  });
  const differences = compareCatalogs(catalog(), restored);
  const areas = differences.map((difference) => difference.area);

  assert.ok(areas.includes("row level security"));
  assert.ok(areas.includes("grants"), "a widened or narrowed privilege set must be visible");
  assert.ok(areas.includes("policies"));
});

test("every extended category detects a meaningful difference", () => {
  const cases: [string, Partial<Catalog>][] = [
    ["columns", { columns: [{ table_name: "profiles", column_name: "id", data_type: "text", is_nullable: "YES", column_default: null, is_identity: "NO", identity_generation: null, is_generated: "NEVER", generation_expression: null }, ...catalog().columns.slice(1)] }],
    ["constraints", { constraints: [{ table_name: "profiles", name: "profiles_pkey", kind: "p", definition: "PRIMARY KEY (id)", validated: false }] }],
    ["indexes", { indexes: [{ table_name: "profiles", name: "profiles_pkey", definition: "CREATE INDEX profiles_pkey ON public.profiles USING btree (id)" }] }],
    ["grants", { grants: [{ schema_name: "public", table_name: "profiles", grantee: "anon", privileges: "SELECT,UPDATE" }] }],
    ["sequence grants", { sequence_grants: [] }],
    ["schema grants", { schema_grants: [{ schema_name: "public", owner: "anon", privileges: "anon=UC/anon" }] }],
    ["policies", { policies: [{ table_name: "profiles", name: "own_profile", command: "r", roles: "authenticated", using_expression: "(true)", with_check_expression: "" }] }],
    ["sequences", { sequences: [{ name: "contact_sequence", data_type: "bigint", start_value: "1", increment_by: "1", max_value: "9223372036854775807", min_value: "1", cache_size: "1", cycle: false, last_value: "43", is_called: "true" }] }],
    ["migration ledger", { ledger: [{ name: "013_pastor_biography" }] }],
  ];

  for (const [area, overrides] of cases) {
    const differences = compareCatalogs(catalog(), catalog(overrides));
    assert.ok(differences.some((d) => d.area === area), `${area} must be detected`);
  }
});

test("is_called is compared even when last_value is identical", () => {
  const same = catalog();
  const uncalled = catalog({
    sequences: [{ ...same.sequences[0], is_called: "false" }],
  });
  const differences = compareCatalogs(same, uncalled);
  assert.ok(differences.some((d) => d.area === "sequences"), "a nextval that has not been called yet is a real difference");
  assert.equal(differences.length, 1, "and it is the only difference");
});

test("a grant option, a schema privilege and a PUBLIC grant are each compared", () => {
  const grantOption = catalog({
    grants: [{ schema_name: "public", table_name: "profiles", grantee: "anon", privileges: "SELECT!" },
             { schema_name: "public", table_name: "profiles", grantee: "authenticated", privileges: "SELECT" }],
  });
  assert.ok(compareCatalogs(catalog(), grantOption).some((d) => d.area === "grants"), "WITH GRANT OPTION is visible");

  const schemaPrivilege = catalog({ schema_grants: [{ schema_name: "public", owner: "postgres", privileges: "postgres=UC/postgres" }] });
  assert.ok(compareCatalogs(catalog(), schemaPrivilege).some((d) => d.area === "schema grants"), "a USAGE/CREATE change is visible");

  const publicGrant = catalog({ sequence_grants: [{ sequence_name: "contact_sequence", grantee: "PUBLIC", privileges: "USAGE" }] });
  assert.ok(compareCatalogs(catalog(), publicGrant).some((d) => d.area === "sequence grants"), "a PUBLIC sequence grant is visible");
});

test("a WITH CHECK change is caught even when USING is identical", () => {
  const changed = catalog({
    policies: [{ table_name: "profiles", name: "own_profile", command: "r", roles: "authenticated", using_expression: "(auth_uid() = id)", with_check_expression: "(auth_uid() IS NOT NULL)" }],
  });
  const differences = compareCatalogs(catalog(), changed);
  assert.ok(differences.some((d) => d.area === "policies"));
});

test("the verdict refuses an archive that is not encrypted or too small", () => {
  const small = decideVerdict({ differences: [], archiveBytes: 12, cipher: "none", restoredTableCount: 2 });
  assert.equal(small.verdict, "failed");
  assert.ok(small.reasons.some((reason) => reason.includes("too small")));
  assert.ok(small.reasons.some((reason) => reason.includes("AES-256")));

  const empty = decideVerdict({ differences: [], archiveBytes: 4096, cipher: "AES-256-CBC", restoredTableCount: 0 });
  assert.equal(empty.verdict, "failed");
  assert.ok(empty.reasons.some((reason) => reason.includes("no tables")));
});

test("a connection URL is redacted for logs and never loses the host", () => {
  const redacted = redactDatabaseUrl(
    "postgresql://postgres.abcdefghij:sekrit-password@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full",
  );
  assert.ok(!redacted.includes("sekrit-password"));
  assert.ok(redacted.includes("postgres.abcdefghij"));
  assert.ok(redacted.includes("pooler.supabase.com"));
  assert.equal(redactDatabaseUrl(undefined), "(unset)");
});

test("the report carries the timings and states where the passphrase is not", () => {
  const manifest: Manifest = {
    schema: "oeci.remote-backup/1",
    startedAtUtc: "2026-12-27T00:00:00.000Z",
    finishedAtUtc: "2026-12-27T00:04:00.000Z",
    mode: "full",
    serverVersion: "17.6",
    pgDumpVersion: "pg_dump (PostgreSQL) 17.6",
    source: { host: "github-runner", database: "public schema", ssl: "verify-full", connections: 3 },
    archive: archive(),
    restore: { database: "oeci_verify_1", seconds: 41.2 },
    timings: { dumpSeconds: 12.4, encryptSeconds: 0, restoreSeconds: 41.2, compareSeconds: 3.1 },
    resources: { cpuSeconds: 22.5, peakMemoryMb: 96 },
    differences: [],
    verdict: "verified",
  };
  const report = renderReport(manifest, []);

  assert.match(report, /VERIFIED/);
  assert.match(report, /dump 12.4s/);
  assert.match(report, /verify-full/);
  assert.match(report, /passphrase .* not in this report/i);
  assert.doesNotMatch(report, /postgresql:\/\//, "no connection string in the report");
});
