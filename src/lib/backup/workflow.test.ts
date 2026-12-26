/**
 * The workflow files are the safety envelope around a production dump. A single edit —
 * adding `push:` to the trigger, dropping the environment, uploading `*.enc` as an
 * artifact — would quietly weaken it, so the envelope is asserted, not remembered.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (name: string) => readFileSync(join(process.cwd(), ".github", "workflows", name), "utf8");
const backup = () => read("production-backup.yml");
const evidence = () => read("production-security-evidence.yml");
const backupScript = () => readFileSync(join(process.cwd(), "scripts", "backup", "remote-backup.ts"), "utf8");

/** The `on:` block, so a trigger cannot hide further down the file. */
function triggers(yaml: string): string {
  const start = yaml.indexOf("\non:");
  const end = yaml.indexOf("\npermissions:");
  assert.ok(start >= 0 && end > start, "the workflow has an `on:` block before `permissions:`");
  return yaml.slice(start, end);
}

test("the backup workflow is manual dispatch only", () => {
  const on = triggers(backup());
  assert.match(on, /workflow_dispatch:/);
  for (const trigger of ["push", "pull_request", "schedule", "release", "workflow_run", "repository_dispatch"]) {
    assert.doesNotMatch(on, new RegExp(`^\\s+${trigger}:`, "m"), `${trigger} must not trigger a production dump`);
  }
});

test("it runs behind the protected production-backup environment", () => {
  const yaml = backup();
  assert.match(yaml, /environment:\s*\n\s+name: production-backup/);
});

test("a real dump needs an explicit typed confirmation", () => {
  const yaml = backup();
  assert.match(yaml, /confirm:/);
  assert.match(yaml, /if: inputs\.confirm == 'backup production'/);
});

test("runs are serialised and bounded", () => {
  const yaml = backup();
  assert.match(yaml, /concurrency:\s*\n\s+group: production-backup/);
  assert.match(yaml, /cancel-in-progress: false/);
  assert.match(yaml, /timeout-minutes:/);
});

test("the archive is never a workflow artifact", () => {
  const yaml = backup();
  const upload = yaml.slice(yaml.indexOf("upload-artifact"));
  const pathBlock = upload.slice(upload.indexOf("path: |"), upload.indexOf("retention-days:"));
  assert.ok(pathBlock.length > 0, "the report is uploaded");
  assert.match(pathBlock, /backup\.log/, "only the log is attached");
  assert.doesNotMatch(pathBlock, /\.enc\b/, "an encrypted archive must not be an artifact");
  assert.doesNotMatch(pathBlock, /oeci-backup-/, "the working directory must not be an artifact");
});

test("only adapters that work end to end are offered", () => {
  const yaml = backup();
  const storageInput = yaml.slice(yaml.indexOf("storage:"), yaml.indexOf("target:"));
  const choices = /options:\s*\[([^\]]*)\]/.exec(storageInput);
  assert.ok(choices, "the storage input lists its options");
  const offered = choices[1].split(",").map((value) => value.trim());
  assert.deepEqual(offered, ["github-release"], "s3 and sftp are not implemented end to end and must not be offered");
});

test("the script requires a private destination and refuses without one", () => {
  const script = backupScript();
  assert.match(script, /isPrivateRepository/);
  assert.match(script, /resolveReleaseRepo/);
  assert.doesNotMatch(script, /GITHUB_REPOSITORY/, "the destination is never inferred from the running repository");
  assert.match(script, /"api",\s*`repos\/\$\{repo\}`/, "privacy is read from the API, not assumed");
});

test("the script authenticates before restoring and publishes after verifying", () => {
  const script = backupScript();
  const auth = script.indexOf("openVerifiedArchive");
  const restore = script.indexOf("pg_restore");
  const publish = script.indexOf("await publish");
  const verdict = script.indexOf('verdict === "verified"');

  assert.ok(auth > 0 && restore > auth, "authentication precedes the restore");
  assert.ok(verdict > 0 && publish > verdict, "publishing happens only inside the verified branch");
  assert.match(script, /createHash\("sha256"\)/);
  assert.match(script, /createReadStream\(path\)/, "the checksum streams the file instead of reading it whole");
  assert.doesNotMatch(script, /readFileSync\(ARCHIVE\)/, "the archive is never read into memory");
});

test("the evidence workflow is manual, read-only and protected", () => {
  const yaml = evidence();
  const on = triggers(yaml);
  assert.match(on, /workflow_dispatch:/);
  for (const trigger of ["push", "pull_request", "schedule"]) {
    assert.doesNotMatch(on, new RegExp(`^\\s+${trigger}:`, "m"));
  }
  assert.match(yaml, /environment:\s*\n\s+name: production-backup/);
  assert.match(yaml, /security:exposure/);
  assert.match(yaml, /sha256/i, "the snapshot hash is reported");
});

test("the evidence script cannot write to the database", () => {
  const source = readFileSync(join(process.cwd(), "scripts", "security", "exposure-snapshot.ts"), "utf8");
  /* Comments and quoted strings are stripped first: the script legitimately names
     'INSERT' as a privilege it reports on, which is not a statement it runs. */
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/`(?:[^`\\]|\\.)*`/g, "``");

  for (const statement of ["INSERT", "UPDATE", "DELETE", "ALTER", "DROP", "GRANT", "REVOKE", "TRUNCATE"]) {
    assert.ok(
      !new RegExp(`\\b${statement}\\b`, "i").test(code),
      `the evidence snapshot must not run ${statement}`,
    );
  }
});
