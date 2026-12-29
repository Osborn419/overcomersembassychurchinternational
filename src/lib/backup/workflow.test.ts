/**
 * The workflow files are the safety envelope around a production dump. A single edit —
 * adding `push:` to the trigger, dropping the environment, uploading `*.enc` as an
 * artifact — would quietly weaken it, so the envelope is asserted, not remembered.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";
import { spawnSync } from "node:child_process";

const read = (name: string) => readFileSync(join(process.cwd(), ".github", "workflows", name), "utf8");
const backup = () => readFileSync(join(process.cwd(), "ops", "backup-repo", ".github", "workflows", "production-backup.yml"), "utf8");
const appBackup = () => read("production-backup.yml");
const evidence = () => readFileSync(join(process.cwd(), "ops", "backup-repo", ".github", "workflows", "security-evidence.yml"), "utf8");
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
  assert.match(yaml, /concurrency:\s*\n\s+group: /);
  assert.match(yaml, /cancel-in-progress: false/);
  assert.match(yaml, /timeout-minutes:/);
});

test("the archive is never a workflow artifact", () => {
  const yaml = backup();
  const upload = yaml.slice(yaml.indexOf("upload-artifact"));
  const start = upload.indexOf("path:");
  const pathBlock = start >= 0 ? upload.slice(start, upload.indexOf("retention-days:")) : "";
  assert.ok(pathBlock.length > 0, "the report is uploaded");
  assert.match(pathBlock, /backup\.log/, "only the log is attached");
  assert.doesNotMatch(pathBlock, /\.enc\b/, "an encrypted archive must not be an artifact");
  assert.doesNotMatch(pathBlock, /oeci-backup-/, "the working directory must not be an artifact");
});

test("only the implemented adapter is used", () => {
  const yaml = backup();
  assert.match(yaml, /BACKUP_STORAGE: github-release/);
  assert.doesNotMatch(yaml, /storage: s3|storage: sftp/);
});

test("write permission is scoped to the backup job, and the token cannot reach the application", () => {
  const yaml = backup();
  const workflowLevel = yaml.slice(yaml.indexOf("permissions:"), yaml.indexOf("jobs:"));
  assert.match(workflowLevel, /contents: read/, "the workflow itself is read-only");
  assert.doesNotMatch(workflowLevel, /contents: write/);

  const backupJob = yaml.slice(yaml.indexOf("  backup:"), yaml.indexOf("steps:", yaml.indexOf("  backup:")));
  assert.match(backupJob, /permissions:\s*\n\s+contents: write/, "the backup job may create releases");

  const guardJob = yaml.slice(yaml.indexOf("  guard:"), yaml.indexOf("  backup:"));
  assert.doesNotMatch(guardJob, /contents: write/, "the guard stays read-only");

  assert.match(yaml, /repository: Osborn419\/overcomersembassychurchinternational/);
  assert.match(yaml, /secrets\.OECI_READ_TOKEN/, "the application checkout uses a read-only token");
  assert.doesNotMatch(yaml, /gh api repos\/Osborn419/);

  const evidenceYaml = evidence();
  const evidencePermissions = evidenceYaml.slice(evidenceYaml.indexOf("permissions:"), evidenceYaml.indexOf("jobs:"));
  assert.match(evidencePermissions, /contents: read/);
  assert.doesNotMatch(evidencePermissions, /write/);
});

test("the script requires a private destination and refuses without one", () => {
  const script = backupScript();
  const publication = readFileSync(join(process.cwd(), "src", "lib", "backup", "publication.ts"), "utf8");
  assert.match(publication, /isPrivateRepository/, "privacy is established before anything is created");
  assert.match(script, /resolveReleaseRepo/);
  assert.doesNotMatch(script, /GITHUB_REPOSITORY/, "the destination is never inferred from the running repository");
  assert.match(publication, /"api",\s*`repos\/\$\{options\.repo\}`/, "privacy is read from the API, not assumed");
  assert.match(script, /await publishArchive\(\{[\s\S]*?repo: repo\.repo/, "the script hands the checked destination to the publication");
});

test("the script authenticates before restoring and publishes after verifying", () => {
  const script = backupScript();
  const engineAuth = readFileSync(join(process.cwd(), "src", "lib", "backup", "engine.ts"), "utf8").indexOf("authenticateArchive");
  const restore = script.indexOf("pg_restore");
  const publish = script.indexOf("await publish");
  const verdict = script.indexOf('verdict === "verified"');

  assert.ok(engineAuth > 0, "the engine authenticates before it restores");
  assert.match(readFileSync(join(process.cwd(), "src", "lib", "backup", "engine.ts"), "utf8"), /await authenticateArchive[\s\S]*?pg_restore/, "authentication precedes pg_restore in the engine");
  assert.ok(verdict > 0 && publish > verdict, "publishing happens only inside the verified branch");
  const engine = readFileSync(join(process.cwd(), "src", "lib", "backup", "engine.ts"), "utf8");
  assert.match(engine, /createHash\("sha256"\)/, "the digest lives in the shared engine");
  assert.match(script, /runRoundTrip\(/, "the production CLI runs the shared engine");
  assert.match(readFileSync(join(process.cwd(), "src", "lib", "backup", "engine.ts"), "utf8"), /createReadStream\(path\)/, "the checksum streams the file instead of reading it whole");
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
  assert.match(yaml, /PRIVATE|private repository/i, "the snapshot is only attached in a private repository");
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

/* ------------------------------------------------------------------ *
 * The same envelope, on the application repository's own copy.
 * docs/runbooks/remote-backup.md names this path, and after PR #22 merges it is the one
 * the owner will dispatch. Before the merge the operations repository runs the copy
 * above, because GitHub only offers workflow_dispatch for a workflow that exists on the
 * default branch. Both copies have to hold the line, so both are asserted here.
 * ------------------------------------------------------------------ */

test("the application copy is manual dispatch only", () => {
  const on = triggers(appBackup());
  assert.match(on, /workflow_dispatch:/);
  for (const trigger of ["push", "pull_request", "schedule", "release", "workflow_run", "repository_dispatch"]) {
    assert.doesNotMatch(on, new RegExp(`^\\s+${trigger}:`, "m"), `${trigger} must not trigger a production dump`);
  }
});

test("the application copy sits behind the protected environment and a typed confirmation", () => {
  const yaml = appBackup();
  assert.match(yaml, /environment:\s*\n\s+name: production-backup/, "the dump job must run in the protected environment");
  assert.match(yaml, /confirm:/, "a real dump must need a typed confirmation");
  assert.match(yaml, /if: inputs\.confirm == 'backup production'/, "the dump job must be conditional on that confirmation");
});

test("the application copy refuses when mandatory owner configuration is missing", () => {
  const yaml = appBackup();
  assert.match(yaml, /Refuse when a mandatory secret is missing/, "the run must name the missing secret instead of failing later");
  for (const secret of ["BACKUP_DATABASE_URL", "BACKUP_PASSPHRASE", "BACKUP_SSL_CA", "BACKUP_PUBLISH_TOKEN"]) {
    assert.match(yaml, new RegExp(secret), `${secret} must be part of the mandatory set`);
  }
  assert.match(yaml, /exit 2/, "a preflight refusal exits 2, the code the runbook documents");
  assert.match(yaml, /Require the protected environment/, "a named environment that nobody has protected approves nothing");
});

test("the application copy publishes only to a named private destination", () => {
  const yaml = appBackup();
  assert.match(yaml, /BACKUP_TARGET: \$\{\{ inputs\.target \}\}/, "the destination comes from the operator, never from the repository");
  assert.match(yaml, /options: \[github-release\]/, "only the adapter that is implemented end to end may be offered");
  assert.doesNotMatch(yaml, /storage: s3|storage: sftp/);
  assert.match(yaml, /Require the destination repository to be private/, "privacy is established before the dump, not after");
  assert.match(yaml, /GH_TOKEN: \$\{\{ secrets\.BACKUP_PUBLISH_TOKEN \}\}/, "the publish token is the owner's scoped fine-grained token");
  assert.doesNotMatch(yaml, /github\.token/, "the workflow's own token cannot reach another repository and must not be tried");
});

test("the application copy restores into a disposable PostgreSQL 17", () => {
  const yaml = appBackup();
  assert.match(yaml, /image: postgres:17/, "the comparison target is a real PostgreSQL 17, not the runner's 16");
  assert.match(yaml, /POSTGRES_HOST_AUTH_METHOD: trust/, "the throwaway server needs no credential of any kind");
  assert.match(yaml, /5432:5432/, "scripts/backup/remote-backup.ts restores into 127.0.0.1:5432");
  assert.match(yaml, /postgresql-client-17/, "the client must match the server it dumps");
  assert.match(yaml, /\/usr\/lib\/postgresql\/17\/bin/, "and be first on PATH, or a 16 client is used silently");
});

test("the application copy is read-only and leaves nothing behind", () => {
  const yaml = appBackup();
  const workflowLevel = yaml.slice(yaml.indexOf("permissions:"), yaml.indexOf("jobs:"));
  assert.match(workflowLevel, /contents: read/);
  assert.doesNotMatch(workflowLevel, /contents: write/, "this repository holds no backup releases, so it needs no write access");

  const upload = yaml.slice(yaml.indexOf("upload-artifact"));
  const start = upload.indexOf("path:");
  const pathBlock = upload.slice(start, upload.indexOf("retention-days:"));
  assert.match(pathBlock, /backup\.log/, "only the log is attached");
  assert.doesNotMatch(pathBlock, /\.enc\b/, "an encrypted archive must not be an artifact");
  assert.doesNotMatch(pathBlock, /oeci-backup-/, "the working directory must not be an artifact");

  assert.match(yaml, /Prove nothing was left behind/, "the run ends by checking that the archive and the certificate are gone");
  assert.match(yaml, /Empty the temporary directory/, "and by emptying the temporary directory on every path");
});

test("the operations copy also provides the disposable PostgreSQL 17 the script needs", () => {
  const yaml = backup();
  assert.match(yaml, /image: postgres:17/, "the script restores into 127.0.0.1:5432, so a copy without a server cannot verify anything");
  assert.match(yaml, /\/usr\/lib\/postgresql\/17\/bin/, "and its client has to be the 17 one");
});

/* ------------------------------------------------------------------ *
 * Run #16. The archive was written as `backup.dump.enc` by the engine, uploaded as
 * `oeci-production.dump.enc` by the script and described as
 * `oeci-production-<date>.dump.enc` by the manifest. Three names, one archive, and the
 * release was created before anybody noticed. `src/lib/backup/publication.ts` now derives
 * every later name from the file's own path, and these guards keep the split from
 * coming back through a stray constant.
 * ------------------------------------------------------------------ */

test("the production run publishes the archive the engine wrote, under one name", () => {
  const script = backupScript();
  assert.doesNotMatch(script, /const ARCHIVE\b/, "the script must not keep an archive path of its own");
  assert.doesNotMatch(script, /"oeci-production\.dump\.enc"/, "the abandoned name must not be constructed anywhere");
  assert.match(script, /archiveFileName: archiveName/, "the run's one name is passed into the engine");
  assert.match(script, /archivePath = archive\.path/, "the path is read back from the engine, not rebuilt");
  assert.match(script, /await publishArchive\(\{/, "publication goes through the plan-and-verify module");
  assert.match(
    script,
    /archivePath = archive\.path[\s\S]*?publishArchive\(\{[\s\S]*?archivePath,[\s\S]*?archiveName,/,
    "the engine's own path and name are what gets published",
  );
  assert.match(script, /removeRunArtifacts\(/, "cleanup is driven by the same recorded paths");

  /* A restore that fails throws after the archive has been written, so the path has to be
     reserved before the dump or the cleanup has nothing to remove. */
  const reserved = script.indexOf("archivePath = archivePathFor(WORK, archiveName)");
  const dump = script.indexOf("await runRoundTrip(");
  assert.ok(reserved > 0 && reserved < dump, "the archive path is resolved before the engine runs");
  assert.match(script, /archive\.path !== archivePath/, "a path the run did not reserve is refused rather than published");
});

test("the archive's name is constructed in exactly one module", () => {
  const root = process.cwd();
  const offenders: string[] = [];
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (["node_modules", ".next", ".git"].includes(entry.name)) continue;
        walk(path);
        continue;
      }
      if (!/\.(ts|mjs)$/.test(entry.name) || /\.test\.(ts|mjs)$/.test(entry.name)) continue;
      if (readFileSync(path, "utf8").includes("oeci-production-")) {
        offenders.push(path.slice(root.length + 1).split(sep).join("/"));
      }
    }
  };
  walk(join(root, "src"));
  walk(join(root, "scripts"));
  assert.deepEqual(
    offenders,
    ["src/lib/backup/publication.ts"],
    "only the publication decides what a production archive is called",
  );
});

test("the production backup entrypoint loads under Node's strip-only runtime before preflight", () => {
  /* Run the exact Node loader used by production with a deliberately invalid,
     non-production URL. The entrypoint must parse and reach its safe identity refusal;
     it must not open a network connection or need any production credentials. */
  const env = {
    ...process.env,
    BACKUP_DATABASE_URL: "postgresql://postgres.fake:synthetic@invalid.example:5432/postgres?sslmode=verify-full",
    BACKUP_PASSPHRASE: "synthetic-preflight-only-passphrase",
    BACKUP_TARGET: "Osborn419/oeci-backups",
    BACKUP_STORAGE: "github-release",
    BACKUP_MODE: "full",
    GH_TOKEN: "",
  };
  const result = spawnSync(
    process.execPath,
    [
      "--experimental-strip-types",
      "--no-warnings",
      "--import",
      "./scripts/register.mjs",
      "scripts/backup/remote-backup.ts",
    ],
    { cwd: process.cwd(), env, encoding: "utf8" },
  );
  assert.equal(result.error, undefined, result.error?.message);
  const output = `${result.stdout ?? ""}\\n${result.stderr ?? ""}`;
  assert.equal(result.status, 2, `the intentionally invalid URL must be refused at preflight, not later: ${output}`);
  assert.match(output, /the host must be the Supabase pooler/);
  assert.doesNotMatch(output, /ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX/);
});
