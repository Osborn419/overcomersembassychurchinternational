/**
 * The controls that make a production backup trustworthy: whose commit runs, which
 * project it connects to, how the restore database is prepared, and whether what reached
 * storage is what was verified.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  assertApprovedCommit,
  isCommitSha,
  parseAllowList,
  workflowPinsCommit,
} from "@/lib/backup/ops-repository";
import {
  KNOWN_LEDGER_STATES,
  assertOeciProject,
  assertLedgerState,
  OECI_PROJECT_REF,
} from "@/lib/backup/production-connection";
import { RELEASE_MIGRATIONS } from "@/lib/db/release-check";
import { PREPARE_ROLES_SQL, REQUIRED_ROLES, ROLE_ATTRIBUTES_SQL, assertLocalRestoreUrl, assertRoleAttributes, assertRolesPresent } from "@/lib/backup/restore-prep";
import { verifyReadBack } from "@/lib/backup/remote";

const cleanRole = (rolname: string) => ({
  rolname, rolsuper: false, rolcanlogin: false, rolinherit: false, rolcreatedb: false,
  rolcreaterole: false, rolreplication: false, rolbypassrls: rolname === "service_role", no_password: true,
});

const SHA = "295791287544f2a4d0961515f7023aabb7b0a006";
const URL_OK =
  `postgresql://postgres.${OECI_PROJECT_REF}:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full`;

test("only a reviewed, full commit SHA may run against production", () => {
  assert.equal(assertApprovedCommit(SHA, SHA).ok, true);
  assert.equal(assertApprovedCommit("main", SHA).ok, false, "a branch can move");
  assert.equal(assertApprovedCommit("2957912", SHA).ok, false, "a short SHA is ambiguous");
  assert.equal(assertApprovedCommit(SHA.slice(0, 39) + "b", SHA).ok, false, "an unlisted commit is refused");
  assert.equal(assertApprovedCommit(SHA, "").ok, false, "an empty allow-list approves nothing");
  assert.equal(assertApprovedCommit("", SHA).ok, false);
  assert.equal(isCommitSha(SHA), true);
  assert.equal(isCommitSha("2957912"), false);
});

test("the allow-list tolerates comments and reports bad entries", () => {
  const parsed = parseAllowList(`# reviewed commits\n${SHA}   # 2026-12-03 backup hardening\nnot-a-sha\n`);
  assert.deepEqual(parsed.shas, [SHA]);
  assert.deepEqual(parsed.rejected, ["not-a-sha"]);
  assert.equal(assertApprovedCommit(SHA, `# header\n${SHA}  # note\n`).ok, true, "a trailing comment is not part of the SHA");
});

test("the operations workflow pins the commit and the environment", () => {
  const yaml = readFileSync(
    join(process.cwd(), "ops", "backup-repo", ".github", "workflows", "production-backup.yml"),
    "utf8",
  );
  const result = workflowPinsCommit(yaml);
  assert.deepEqual(result.reasons, []);
  assert.match(yaml, /ref: \$\{\{ needs\.guard\.outputs\.sha \}\}|ref: \$\{\{ inputs\.commit \}\}/);
  assert.match(yaml, /git rev-parse HEAD/, "the checkout is verified after the fact");
  assert.doesNotMatch(yaml, /paths-ignore|pull_request:/);
});

test("the backup refuses another Supabase project", () => {
  assert.equal(assertOeciProject(URL_OK).ok, true);

  assert.equal(assertOeciProject(URL_OK.replace(OECI_PROJECT_REF, "abcdefghijklmnopqrst")).ok, false, "another project ref");
  assert.equal(assertOeciProject(URL_OK.replace(`postgres.${OECI_PROJECT_REF}`, "postgres")).ok, false, "the wrong pooler username");
  assert.equal(assertOeciProject(URL_OK.replace("/postgres?", "/template1?")).ok, false, "another database");
  assert.equal(assertOeciProject(URL_OK.replace("aws-0-eu-west-1.pooler.supabase.com", "db.afgjvlxvcxezjbodyumo.supabase.co")).ok, false, "a direct host");
  assert.equal(assertOeciProject(URL_OK.replace(":5432", ":6543")).ok, false, "the transaction pooler");
  assert.equal(assertOeciProject(URL_OK.replace("verify-full", "require")).ok, false, "unverified TLS");
});

test("only the two recognised ledger states are accepted", () => {
  const before = ["002_core", "003_engagement", "004_addenda", "005_content_integrity", "006_prayer_privacy", "007_owner_recovery", "008_event_media", "009_media_upload_sessions", "011_programme_confirmation"];
  assert.equal(before.length, 9);
  assert.deepEqual(assertLedgerState(before), { ok: true, state: "9 migrations" });

  const after = [
    ...before,
    "010_message_delivery",
    "012_church_operations",
    "013_pastor_biography",
    "014_client_role_lockdown",
    "015_programme_promotion_audio",
    "016_academy_ai_and_best_scores",
    "017_announcement_revision",
  ];
  assert.equal(after.length, 16);
  assert.deepEqual(assertLedgerState(after), { ok: true, state: "16 migrations" });

  assert.equal(assertLedgerState([...before].sort()).ok, true, "order does not matter");
  assert.equal(assertLedgerState([...after].sort()).ok, true, "order does not matter");
});

test("the post-release allowlist is exactly the baseline plus the pending release", () => {
  /*
   * These two lists used to be maintained by hand in three places at once
   * (`release-check.ts`, the PG17 rehearsal, and here) and they drifted: 017 was
   * added to the release set but not to this allowlist, so a correctly released
   * database would have been refused as unrecognised. Derive the expectation from
   * the release set itself so they cannot disagree again.
   */
  const [baseline, postRelease] = KNOWN_LEDGER_STATES;
  assert.ok(baseline && postRelease, "both ledger states are defined");
  assert.deepEqual(
    [...postRelease].sort(),
    [...baseline, ...RELEASE_MIGRATIONS].sort(),
    "the post-release state must be the nine baseline migrations plus every pending one",
  );
  assert.equal(postRelease.length, 16);
  assert.equal(baseline.length, 9, "the production baseline is unchanged");
  assert.ok(postRelease.includes("017_announcement_revision"));
});

test("an empty, partial, unexpected or unknown-ledger database is refused", () => {
  assert.equal(assertLedgerState([]).ok, false);

  const partial = assertLedgerState(["002_core", "003_engagement", "004_addenda"]);
  assert.equal(partial.ok, false, "an incomplete ledger is not recognised");
  if (!partial.ok) assert.match(partial.reason, /not a recognised state/);

  const halfRelease = assertLedgerState([
    "002_core", "003_engagement", "004_addenda", "005_content_integrity", "006_prayer_privacy", "007_owner_recovery",
    "008_event_media", "009_media_upload_sessions", "011_programme_confirmation", "014_client_role_lockdown",
  ]);
  assert.equal(halfRelease.ok, false, "a partially applied release is refused");

  const foreign = assertLedgerState([
    "001_extensions", "002_core", "003_engagement", "004_addenda", "005_content_integrity", "006_prayer_privacy",
    "007_owner_recovery", "008_event_media", "009_media_upload_sessions", "011_programme_confirmation",
  ]);
  assert.equal(foreign.ok, false, "001_extensions is not one of this application's migrations");
  if (!foreign.ok) assert.match(foreign.reason, /001_extensions/);

  const unexpected = assertLedgerState([...["002_core", "003_engagement", "004_addenda", "005_content_integrity", "006_prayer_privacy", "007_owner_recovery", "008_event_media", "009_media_upload_sessions", "011_programme_confirmation"], "015_unknown"]);
  assert.equal(unexpected.ok, false);
  if (!unexpected.ok) assert.match(unexpected.reason, /015_unknown/);

  /*
   * The old post-release shape — everything but 017 — is now a *partial* release,
   * not a recognised state. Refusing it is the point: a database stopped partway
   * through the release must not be backed up as if it were finished.
   */
  const missing017 = assertLedgerState(KNOWN_LEDGER_STATES[1]!.filter((name) => name !== "017_announcement_revision"));
  assert.equal(missing017.ok, false, "a release stopped before 017 is refused");
  if (!missing017.ok) assert.match(missing017.reason, /not a recognised state/);
});

test("the restore is prepared with the Supabase roles before anything is restored", async (t) => {
  const pg = await PGlite.create();
  t.after(() => pg.close());

  const before = await pg.query<{ rolname: string }>(
    "SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')",
  );
  assert.equal(assertRolesPresent(before.rows).ok, false, "a bare container has none of them");

  await pg.exec(PREPARE_ROLES_SQL);
  await pg.exec(PREPARE_ROLES_SQL); // idempotent: running it twice is not an error

  const after = await pg.query<{
    rolname: string; rolsuper: boolean; rolcanlogin: boolean; rolinherit: boolean; rolcreatedb: boolean;
    rolcreaterole: boolean; rolreplication: boolean; rolbypassrls: boolean; no_password: boolean;
  }>(
    "SELECT rolname, rolsuper, rolcanlogin, rolinherit, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, (rolpassword IS NULL OR rolpassword IN ('', '********')) AS no_password FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')",
  );
  const present = assertRolesPresent(after.rows);
  assert.deepEqual(present, { ok: true });
  assert.deepEqual(assertRoleAttributes(after.rows), { ok: true });
  assert.equal(after.rows.length, REQUIRED_ROLES.length);

  const service = after.rows.find((row) => row.rolname === "service_role");
  assert.equal(service?.rolbypassrls, true, "service_role bypasses RLS in production too");
  const anon = after.rows.find((row) => row.rolname === "anon");
  assert.equal(anon?.rolbypassrls, false);
});

test("an incomplete restore database is refused", () => {
  assert.equal(assertRolesPresent([{ rolname: "anon" }]).ok, false);
  const incomplete = assertRolesPresent([{ rolname: "anon" }, { rolname: "authenticated" }]);
  assert.equal(incomplete.ok, false);
  if (!incomplete.ok) assert.deepEqual(incomplete.missing, ["service_role"]);

  const wrongAttributes = assertRoleAttributes([
    { ...cleanRole("anon"), rolbypassrls: true },
    { ...cleanRole("service_role"), rolbypassrls: false },
  ]);
  assert.equal(wrongAttributes.ok, false);
  if (!wrongAttributes.ok) assert.equal(wrongAttributes.problems.length, 2);

  /* Each attribute is checked on its own, so one mistake cannot hide behind another. */
  const misconfigurations: [keyof ReturnType<typeof cleanRole>, string][] = [
    ["rolsuper", "superuser"], ["rolcanlogin", "log in"], ["rolinherit", "inherit"],
    ["rolcreatedb", "create databases"], ["rolcreaterole", "create roles"],
    ["rolreplication", "replicate"], ["no_password", "no password"],
  ];
  for (const [field, wording] of misconfigurations) {
    const row = { ...cleanRole("anon"), [field]: field === "no_password" ? false : true };
    const result = assertRoleAttributes([row]);
    assert.equal(result.ok, false, `${String(field)} must be rejected`);
    if (!result.ok) {
      assert.ok(result.problems.some((problem) => problem.includes(wording)), `${String(field)} says "${wording}": ${result.problems.join("; ")}`);
    }
  }
});

test("the password check reads pg_authid, and only on a loopback restore database", () => {
  assert.match(ROLE_ATTRIBUTES_SQL, /FROM pg_authid/);
  assert.doesNotMatch(ROLE_ATTRIBUTES_SQL, /rolpassword\s*,/, "the hash itself is never selected");
  assert.match(ROLE_ATTRIBUTES_SQL, /\(rolpassword IS NULL\)/);

  assert.doesNotThrow(() => assertLocalRestoreUrl("postgresql://postgres@127.0.0.1:5432/oeci_verify_1"));
  assert.doesNotThrow(() => assertLocalRestoreUrl("postgresql://postgres@localhost:5432/oeci_verify_1"));
  assert.throws(() => assertLocalRestoreUrl("postgresql://postgres.x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"), /loopback/);
});

test("a read-back that differs is refused, and says which part", () => {
  const local = "a".repeat(64);
  assert.deepEqual(
    verifyReadBack({ localSha: local, localBytes: 4096, remoteSha: local, remoteBytes: 4096, checksumAssetSha: `${local}  archive.enc` }),
    { ok: true, reasons: [] },
  );

  const tampered = verifyReadBack({ localSha: local, localBytes: 4096, remoteSha: "b".repeat(64), remoteBytes: 4096, checksumAssetSha: local });
  assert.equal(tampered.ok, false);
  assert.ok(tampered.reasons.some((reason) => reason.includes("does not match the verified digest")));

  const short = verifyReadBack({ localSha: local, localBytes: 4096, remoteSha: local, remoteBytes: 2048, checksumAssetSha: local });
  assert.equal(short.ok, false);
  assert.ok(short.reasons.some((reason) => reason.includes("4096")));

  const noChecksum = verifyReadBack({ localSha: local, localBytes: 4096, remoteSha: local, remoteBytes: 4096, checksumAssetSha: null });
  assert.equal(noChecksum.ok, false);
  const wrongChecksum = verifyReadBack({ localSha: local, localBytes: 4096, remoteSha: local, remoteBytes: 4096, checksumAssetSha: `${"c".repeat(64)}  x` });
  assert.equal(wrongChecksum.ok, false);
});
