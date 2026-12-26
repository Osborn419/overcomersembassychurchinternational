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
      { name: "profiles", rls: true, rls_forced: false, owner: "postgres" },
      { name: "attendance_records", rls: true, rls_forced: false, owner: "postgres" },
    ],
    grants: [
      { table_name: "profiles", grantee: "anon", privileges: "SELECT" },
      { table_name: "profiles", grantee: "authenticated", privileges: "SELECT" },
    ],
    policies: [{ table_name: "profiles", name: "own_profile", command: "r" }],
    constraints: [{ table_name: "profiles", name: "profiles_pkey", kind: "p" }],
    sequences: [],
    ledger: [{ name: "014_client_role_lockdown" }],
    counts: { profiles: 3, attendance_records: 13 },
    digests: { profiles: "aa", attendance_records: "bb" },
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
    tables: [{ name: "profiles", rls: true, rls_forced: false, owner: "postgres" }],
    counts: { profiles: 3 },
    digests: { profiles: "zz" },
  });
  const differences = compareCatalogs(catalog(), restored);
  const areas = differences.map((difference) => difference.area);

  assert.ok(areas.includes("tables"), "the missing table is reported");
  assert.ok(differences.some((d) => d.detail.includes("attendance_records")));
  assert.ok(areas.includes("row digests"), "changed content is reported even when the count matches");
  assert.ok(areas.includes("sequences") === false, "sequences match here");
});

test("a restore that loses the security posture fails comparison", () => {
  const restored = catalog({
    tables: [
      { name: "profiles", rls: false, rls_forced: false, owner: "postgres" },
      { name: "attendance_records", rls: true, rls_forced: false, owner: "postgres" },
    ],
    grants: [
      { table_name: "profiles", grantee: "anon", privileges: "DELETE,INSERT,SELECT,UPDATE" },
      { table_name: "profiles", grantee: "authenticated", privileges: "SELECT" },
    ],
    policies: [],
  });
  const differences = compareCatalogs(catalog(), restored);
  const areas = differences.map((difference) => difference.area);

  assert.ok(areas.includes("row level security"));
  assert.ok(areas.includes("grants"), "a widened or narrowed privilege set must be visible");
  assert.ok(areas.includes("policies"));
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
