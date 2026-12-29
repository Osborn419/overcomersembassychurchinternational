/**
 * A production backup that does no work on the owner's computer.
 *
 * Runs on a GitHub-hosted runner (`.github/workflows/production-backup.yml`, manual
 * dispatch, protected environment). It dumps through the verified Session Pooler,
 * encrypt-then-MACs the stream as it goes — a plaintext dump never touches a disk —
 * authenticates the archive, restores it into a throwaway database, compares the two
 * catalogs, and only then publishes to a private destination.
 *
 *   node --experimental-strip-types --no-warnings --import ./scripts/register.mjs \
 *     scripts/backup/remote-backup.ts
 *
 * Environment (secrets come from the protected environment, never from the repo):
 *   BACKUP_DATABASE_URL   session pooler URL with ?sslmode=verify-full
 *   BACKUP_PASSPHRASE     at least 20 characters, held separately from the archive
 *   Supabase TLS trust     reviewed public CA at scripts/backup/certs/prod-ca-2021.crt
 *   BACKUP_TARGET         the dedicated PRIVATE backup repository, owner/repo
 *   BACKUP_STORAGE        github-release (the only adapter implemented end to end)
 *   GH_TOKEN              a fine-grained token with Contents:write on BACKUP_TARGET only
 */
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { finished } from "node:stream/promises";
import { authenticateArchive, encryptArchive, openVerifiedArchive } from "../../src/lib/backup/archive";
import {
  assertLedgerState,
  assertOeciProject,
  assertProductionUrl,
  isPrivateRepository,
  localEnvironment,
  normalizeSupabaseRootCertificate,
  productionEnvironment,
  resolveReleaseRepo,
} from "../../src/lib/backup/production-connection";
import { collectCatalog, runCommand, runRoundTrip, sha256OfFile } from "../../src/lib/backup/engine";
import { PREPARE_ROLES_SQL, ROLE_ATTRIBUTES_SQL, assertLocalRestoreUrl, assertRoleAttributes, assertRolesPresent } from "../../src/lib/backup/restore-prep";
import {
  CATALOG_SQL,
  compareCatalogs,
  decideVerdict,
  redactDatabaseUrl,
  renderReport,
  verifyReadBack,
  type Catalog,
  type Manifest,
} from "../../src/lib/backup/remote";

/* The runner's own temp directory: the same one the workflow empties afterwards. */
const WORK = join(process.env.RUNNER_TEMP ?? tmpdir(), `oeci-backup-${randomUUID()}`);
const ARCHIVE = join(WORK, "oeci-production.dump.enc");
const REPORT = join(WORK, "backup-report.md");
const CA_PATH = join(WORK, "ca.pem");
const CA_SOURCE = join(process.cwd(), "scripts", "backup", "certs", "prod-ca-2021.crt");
const SUPABASE_ROOT_CA_SHA256 = "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA";
const RESTORE_DB = `oeci_verify_${Date.now()}`;

const mode = process.env.BACKUP_MODE ?? "verify-only";
const sourceUrl = process.env.BACKUP_DATABASE_URL ?? "";
const passphrase = process.env.BACKUP_PASSPHRASE ?? "";
const storage = process.env.BACKUP_STORAGE ?? "github-release";
const target = process.env.BACKUP_TARGET ?? "";
const restoreUrl = `postgresql://postgres@127.0.0.1:5432/${RESTORE_DB}`;

const startedAt = new Date().toISOString();
const cpuStart = process.cpuUsage();

function log(message: string) {
  console.log(message.replaceAll(sourceUrl, redactDatabaseUrl(sourceUrl)).replaceAll(passphrase, "***"));
}

function fail(message: string): never {
  log(`::error title=Remote backup::${message}`);
  process.exit(1);
}

function refuse(message: string): never {
  log(`::error title=Remote backup preflight::${message}`);
  process.exit(2);
}

const run = runCommand;

async function catalog(url: string, label: "source" | "restored"): Promise<Catalog> {
  const env = label === "source" ? productionEnvironment(CA_PATH) : localEnvironment();
  return await collectCatalog("psql", url, env, label);
}

async function main() {
  /* ---------------------------------------------------------------- preflight */
  const identity = assertOeciProject(sourceUrl);
  if (!identity.ok) refuse(identity.reason);
  const url = assertProductionUrl(sourceUrl);
  if (!url.ok) refuse(url.reason);
  if (passphrase.length < 20) refuse("BACKUP_PASSPHRASE must be at least 20 characters.");
  if (!existsSync(CA_SOURCE)) {
    refuse("the reviewed Supabase root CA file is missing from scripts/backup/certs/prod-ca-2021.crt");
  }
  const caInput = normalizeSupabaseRootCertificate(readFileSync(CA_SOURCE, "utf8"));
  if (!caInput.ok) refuse(`the checked-in Supabase root CA could not be loaded: ${caInput.reason}`);
  if (storage !== "github-release") {
    refuse(`the ${storage} adapter is not implemented end to end; only github-release is offered. Refusing rather than half-working.`);
  }
  const repo = resolveReleaseRepo(target);
  if (!repo.ok) refuse(repo.reason);

  mkdirSync(WORK, { recursive: true });
  writeFileSync(CA_PATH, caInput.pem, { mode: 0o600 });
  const caCheck = await run("openssl", ["x509", "-in", CA_PATH, "-noout", "-fingerprint", "-sha256"]);
  const caFingerprint = caCheck.stdout.trim().split("=").at(-1)?.toUpperCase();
  if (caCheck.code !== 0 || caFingerprint !== SUPABASE_ROOT_CA_SHA256) {
    refuse("the checked-in Supabase root CA failed X.509 parsing or did not match the reviewed SHA-256 fingerprint");
  }

  const prodEnv = productionEnvironment(CA_PATH);
  const version = await run("pg_dump", ["--version"]);
  const probe = await run(
    "psql",
    [sourceUrl, "-X", "-q", "-A", "-t", "-c",
      "select current_setting('server_version') || '|' || (select coalesce(ssl::text,'false') from pg_stat_ssl where pid = pg_backend_pid())"],
    prodEnv,
  );
  if (probe.code !== 0) fail(`the production probe failed: ${probe.stderr.trim().slice(0, 300)}`);
  const [serverVersion, ssl] = probe.stdout.trim().split("|");
  if (ssl !== "true") refuse(`the connection reports ssl=${ssl}; refusing to dump over an unencrypted link.`);
  const ledgerRows = await run("psql", [sourceUrl, "-X", "-q", "-A", "-t", "-c", "select name from public.schema_migrations order by name"], prodEnv);
  if (ledgerRows.code !== 0) fail(`the migration ledger could not be read: ${ledgerRows.stderr.trim().slice(0, 300)}`);
  const ledger = assertLedgerState(ledgerRows.stdout.split("\n").map((line) => line.trim()).filter(Boolean));
  if (!ledger.ok) refuse(`this is not a recognised OECI schema history: ${ledger.reason}`);
  log(`preflight ok: project ${identity.projectRef}, server ${serverVersion}, TLS verified against the bundled CA, ledger ${ledger.state}, ${redactDatabaseUrl(sourceUrl)}`);

  if (mode !== "full") {
    log("verify-only mode: connection, TLS and certificate verified; nothing was dumped, and no destination was written to.");
    return;
  }

  /* --------------------------------------------------------------------- dump *
   * The dump, encryption, authentication, restore and comparison run through the
   * shared engine, so production and the PostgreSQL 17 rehearsal exercise one
   * implementation. Everything production-specific — identity, TLS, ledger, private
   * destination, publication and read-back — stays in this file and has already run. */
  const created = await run("createdb", ["-h", "127.0.0.1", "-p", "5432", "-U", "postgres", RESTORE_DB], localEnvironment());
  if (created.code !== 0) fail(`createdb failed: ${created.stderr.trim().slice(0, 300)}`);

  let roundTrip;
  try {
    roundTrip = await runRoundTrip({
      sourceUrl,
      sourceEnv: prodEnv,
      restoreUrl,
      localEnv: localEnvironment(),
      database: RESTORE_DB,
      workDir: WORK,
      passphrase,
    });
  } catch (error) {
    await cleanUp();
    fail(`the backup round trip failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  const { archive, dumpSeconds, restoreSeconds, compareSeconds, differences } = roundTrip;
  const bytes = archive.bytes;
  const sha256 = archive.sha256;

  const decided = decideVerdict({
    differences,
    archiveBytes: bytes,
    cipher: "aes-256-cbc + hmac-sha256 (encrypt-then-MAC)",
    restoredTableCount: roundTrip.catalog.tables,
  });

  const cpu = process.cpuUsage(cpuStart);
  const manifest: Manifest = {
    schema: "oeci.remote-backup/1",
    startedAtUtc: startedAt,
    finishedAtUtc: new Date().toISOString(),
    mode,
    serverVersion,
    pgDumpVersion: version.stdout.trim(),
    source: { host: hostname(), database: url.database, ssl: "verify-full", connections: 3 },
    archive: {
      name: `oeci-production-${startedAt.slice(0, 10)}.dump.enc`,
      bytes,
      sha256,
      cipher: "AES-256-CBC + HMAC-SHA256 (encrypt-then-MAC, separate keys)",
    },
    restore: { database: RESTORE_DB, seconds: restoreSeconds },
    timings: { dumpSeconds, encryptSeconds: 0, restoreSeconds, compareSeconds },
    resources: { cpuSeconds: Math.round(((cpu.user + cpu.system) / 1e6) * 10) / 10, peakMemoryMb: readPeakMemoryMb() },
    differences,
    verdict: decided.verdict,
  };

  const report = renderReport(manifest, decided.reasons);
  writeFileSync(REPORT, report);
  writeFileSync(join(WORK, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(report);

  if (decided.verdict === "verified") await publish(manifest, sha256, repo.repo, roundTrip.archive.ciphertextBytes);
  else log("::error title=Verification failed::nothing was published; the archive stays on the runner, which is destroyed with this job.");

  await cleanUp();

  if (decided.verdict !== "verified") fail(`verification failed: ${decided.reasons.join("; ")}`);
}

function readPeakMemoryMb(): number | null {
  try {
    const match = /VmHWM:\s+(\d+) kB/.exec(readFileSync("/proc/self/status", "utf8"));
    return match ? Math.round(Number(match[1]) / 1024) : null;
  } catch {
    return null;
  }
}

async function publish(manifest: Manifest, sha256: string, repo: string, authenticatedBytes: number) {
  /* The destination must be private, and we ask rather than assume. */
  const metadata = await run("gh", ["api", `repos/${repo}`]);
  if (metadata.code !== 0) {
    fail(`the destination ${repo} could not be read; refusing to publish to a repository whose privacy cannot be established`);
  }
  let parsed: { private?: unknown } = {};
  try {
    parsed = JSON.parse(metadata.stdout) as { private?: unknown };
  } catch {
    fail(`the destination ${repo} returned unreadable metadata; refusing to publish`);
  }
  if (!isPrivateRepository(parsed)) {
    fail(`the destination ${repo} is not private; an encrypted backup is still not for public storage`);
  }

  const tag = `backup-${manifest.startedAtUtc.replace(/[:.]/g, "-")}`;
  const name = manifest.archive.name;
  const checksumPath = join(WORK, `${name}.sha256`);
  writeFileSync(checksumPath, `${sha256}  ${name}  (authenticated ciphertext ${authenticatedBytes} bytes)\n`);

  const create = await run("gh", ["release", "create", tag, "--repo", repo, "--title", `Production backup ${tag}`,
    "--notes", "Encrypted production backup. The passphrase is held separately and is not stored here.", "--latest=false"]);
  if (create.code !== 0) fail(`gh release create failed: ${create.stderr.trim().slice(0, 300)}`);

  const upload = await run("gh", ["release", "upload", tag, ARCHIVE, checksumPath, "--repo", repo]);
  if (upload.code !== 0) fail(`gh release upload failed: ${upload.stderr.trim().slice(0, 300)}`);

  const listed = await run("gh", ["release", "view", tag, "--repo", repo, "--json", "assets"]);
  if (listed.code !== 0 || !listed.stdout.includes(name)) fail("the archive is not listed on the release after upload");

  /* Creating a release proves a release exists, not that it holds the right bytes. */
  const readBackDir = join(WORK, "readback");
  mkdirSync(readBackDir, { recursive: true });
  const downloaded = await run("gh", ["release", "download", tag, "--repo", repo, "--pattern", name, "--dir", readBackDir]);
  if (downloaded.code !== 0) fail(`the archive could not be downloaded again for verification: ${downloaded.stderr.trim().slice(0, 300)}`);
  const readBackPath = join(readBackDir, name);
  const remoteSha = await sha256OfFile(readBackPath);
  const remoteBytes = statSync(readBackPath).size;
  const checksumDownload = await run("gh", ["release", "download", tag, "--repo", repo, "--pattern", `${name}.sha256`, "--dir", readBackDir]);
  let checksumAssetSha: string | null = null;
  if (checksumDownload.code === 0 && existsSync(join(readBackDir, `${name}.sha256`))) {
    checksumAssetSha = readFileSync(join(readBackDir, `${name}.sha256`), "utf8");
  }
  const readBack = verifyReadBack({ localSha: sha256, localBytes: manifest.archive.bytes, remoteSha, remoteBytes, checksumAssetSha });
  if (!readBack.ok) fail(`the published archive did not verify on read-back: ${readBack.reasons.join("; ")}`);
  log(`read-back verified: the stored archive is ${remoteBytes} bytes with the same SHA-256, and the checksum asset agrees`);
}

/** Drops the restore database and removes every temporary file, confirming each one. */
async function cleanUp() {
  const dropped = await run(
    "dropdb",
    ["-h", "127.0.0.1", "-p", "5432", "-U", "postgres", "--if-exists", RESTORE_DB],
    localEnvironment(),
  );
  if (dropped.code !== 0) log(`::warning title=Cleanup::dropdb failed: ${dropped.stderr.trim().slice(0, 200)}`);
  else log(`temporary database ${RESTORE_DB} dropped`);

  for (const path of [ARCHIVE, CA_PATH, REPORT, join(WORK, "manifest.json")]) {
    try {
      if (existsSync(path)) unlinkSync(path);
    } catch (error) {
      log(`::warning title=Cleanup::could not remove ${path}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (existsSync(path)) log(`::warning title=Cleanup::${path} still exists`);
  }
  log("temporary archive, certificate and report removed; the runner is destroyed with this job.");
}

void main().catch((error: unknown) => {
  fail(`unexpected failure: ${error instanceof Error ? error.message : String(error)}`);
});
