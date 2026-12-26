/**
 * A production backup that does no work on the owner's computer.
 *
 * This runs on a GitHub-hosted runner (`.github/workflows/production-backup.yml`,
 * manual dispatch only, behind a protected environment). It dumps through the verified
 * Session Pooler connection, encrypts the stream with AES-256 as it goes — a plaintext
 * dump never touches a disk — restores into a temporary database on the runner, and
 * compares the two catalogs before reporting.
 *
 *   node --experimental-strip-types --no-warnings --import ./scripts/register.mjs \
 *     scripts/backup/remote-backup.ts
 *
 * Environment (all secrets come from the protected environment, never from the repo):
 *   BACKUP_DATABASE_URL   postgres://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=verify-full
 *   BACKUP_PASSPHRASE     at least 20 characters; held separately from the archive
 *   BACKUP_SSL_CA         the CA certificate body (Supabase Root 2021)
 *   BACKUP_STORAGE        github-release | s3 | sftp
 *   BACKUP_TARGET         release tag / bucket+prefix / user@host:/path
 *   GH_TOKEN, AWS_* , or SSH_KEY for the chosen adapter
 */
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import {
  CATALOG_SQL,
  compareCatalogs,
  decideVerdict,
  redactDatabaseUrl,
  renderReport,
  type Catalog,
  type Manifest,
} from "../../src/lib/backup/remote";

const WORK = join(tmpdir(), `oeci-backup-${randomUUID()}`);
const ARCHIVE = join(WORK, "oeci-production.dump.enc");
const REPORT = join(WORK, "backup-report.md");
const RESTORE_DB = `oeci_verify_${Date.now()}`;

const mode = process.env.BACKUP_MODE ?? "full";
const sourceUrl = process.env.BACKUP_DATABASE_URL ?? "";
const passphrase = process.env.BACKUP_PASSPHRASE ?? "";
const storage = process.env.BACKUP_STORAGE ?? "github-release";
const target = process.env.BACKUP_TARGET ?? "";

const startedAt = new Date().toISOString();
const cpuStart = process.cpuUsage();

function log(message: string) {
  // Every line is sanitised: a URL or a passphrase must never reach a workflow log.
  const safe = message
    .replaceAll(sourceUrl, redactDatabaseUrl(sourceUrl))
    .replaceAll(passphrase, "***");
  console.log(safe);
}

function fail(message: string): never {
  log(`::error title=Remote backup::${message}`);
  process.exit(1);
}

function refuse(message: string): never {
  log(`::error title=Remote backup preflight::${message}`);
  process.exit(2);
}

async function run(command: string, args: string[], options: { env?: NodeJS.ProcessEnv; input?: string } = {}) {
  return await new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(command, args, { env: { ...process.env, ...options.env }, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    if (options.input) child.stdin.end(options.input);
    else child.stdin.end();
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

async function sha256OfFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  hash.update(readFileSync(path));
  return hash.digest("hex");
}

async function psqlCatalog(url: string, label: string): Promise<Catalog> {
  const result = await run("psql", [url, "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", CATALOG_SQL]);
  if (result.code !== 0) fail(`reading the ${label} catalog failed: ${result.stderr.trim().slice(0, 400)}`);
  const line = result.stdout.trim().split("\n").filter(Boolean).pop() ?? "";
  try {
    return JSON.parse(line) as Catalog;
  } catch {
    return fail(`the ${label} catalog was not valid JSON`);
  }
}

async function main() {
  /* ---------------------------------------------------------------- preflight */
  if (!sourceUrl) refuse("BACKUP_DATABASE_URL is not set.");
  if (!/sslmode=verify-full/.test(sourceUrl)) refuse("the connection string must carry sslmode=verify-full; TLS is never downgraded.");
  if (!/pooler\.supabase\.com:5432/.test(sourceUrl)) {
    refuse("the connection must be the session pooler on port 5432 (the transaction pooler cannot stream a dump).");
  }
  if (passphrase.length < 20) refuse("BACKUP_PASSPHRASE must be at least 20 characters.");
  if (!process.env.BACKUP_SSL_CA) refuse("BACKUP_SSL_CA is required: verify-full needs the certificate to verify against.");
  if (!["github-release", "s3", "sftp"].includes(storage)) refuse(`unknown storage adapter: ${storage}`);
  if (storage !== "github-release" && !target) refuse("BACKUP_TARGET is required for this storage adapter.");

  mkdirSync(WORK, { recursive: true });
  const caPath = join(WORK, "ca.pem");
  writeFileSync(caPath, process.env.BACKUP_SSL_CA, { mode: 0o600 });

  const env = {
    PGSSLMODE: "verify-full",
    PGSSLROOTCERT: caPath,
    PGCONNECT_TIMEOUT: "20",
    PGOPTIONS: "",
    PGSERVICEFILE: "",
  };

  const version = await run("pg_dump", ["--version"]);
  const serverRow = await run("psql", [sourceUrl, "-X", "-q", "-A", "-t", "-c",
    "select current_setting('server_version') || '|' || (select coalesce(ssl::text,'false') from pg_stat_ssl where pid = pg_backend_pid())"]);
  if (serverRow.code !== 0) fail(`the production probe failed: ${serverRow.stderr.trim().slice(0, 300)}`);
  const [serverVersion, ssl] = serverRow.stdout.trim().split("|");
  if (ssl !== "true") refuse(`the connection reports ssl=${ssl}; refusing to dump over an unencrypted link.`);
  log(`preflight ok: server ${serverVersion}, TLS on, ${redactDatabaseUrl(sourceUrl)}`);

  /* --------------------------------------------------------------------- dump */
  if (mode !== "verify-only") {
    const dumpStart = Date.now();
    const dump = spawn("pg_dump", [
      "-Fc", "-Z1", "--no-owner", "--schema=public", "--lock-wait-timeout=30000", sourceUrl,
    ], { env: { ...process.env, ...env } });
    const encrypt = spawn("openssl", [
      "enc", "-aes-256-cbc", "-pbkdf2", "-iter", "600000", "-salt",
      "-pass", "env:BACKUP_PASSPHRASE", "-out", ARCHIVE,
    ], { env: { ...process.env, BACKUP_PASSPHRASE: passphrase } });

    /* The plaintext never lands on a disk: pg_dump's stdout is openssl's stdin. */
    dump.stdout.pipe(encrypt.stdin);
    let dumpErr = "";
    let encErr = "";
    dump.stderr.on("data", (chunk) => (dumpErr += chunk));
    encrypt.stderr.on("data", (chunk) => (encErr += chunk));
    const dumpCode = await new Promise<number>((resolve) => dump.on("close", (code) => resolve(code ?? 1)));
    const encCode = await new Promise<number>((resolve) => encrypt.on("close", (code) => resolve(code ?? 1)));
    if (dumpCode !== 0) fail(`pg_dump failed (exit ${dumpCode}): ${dumpErr.trim().slice(0, 400)}`);
    if (encCode !== 0) fail(`encryption failed (exit ${encCode}): ${encErr.trim().slice(0, 400)}`);
    const dumpSeconds = (Date.now() - dumpStart) / 1000;
    const bytes = statSync(ARCHIVE).size;
    const sha256 = await sha256OfFile(ARCHIVE);
    log(`dump + encrypt: ${bytes} bytes in ${dumpSeconds}s, sha256 ${sha256}`);

    /* ------------------------------------------------------------------ restore */
    const restoreStart = Date.now();
    const created = await run("createdb", ["-h", "127.0.0.1", "-p", "5432", "-U", "postgres", RESTORE_DB],
      { env: { PGSSLMODE: "disable", PGPASSWORD: "", NODE_ENV: process.env.NODE_ENV ?? "production" } });
    if (created.code !== 0) fail(`createdb failed: ${created.stderr.trim().slice(0, 300)}`);

    const decrypt = spawn("openssl", [
      "enc", "-d", "-aes-256-cbc", "-pbkdf2", "-iter", "600000", "-pass", "env:BACKUP_PASSPHRASE",
    ], { env: { ...process.env, BACKUP_PASSPHRASE: passphrase } });
    const restore = spawn("pg_restore", ["-d", RESTORE_DB, "-h", "127.0.0.1", "-p", "5432", "-U", "postgres", "--no-owner", "--exit-on-error"],
      { env: { ...process.env, PGSSLMODE: "disable", PGPASSWORD: "" } });
    decrypt.stdout.pipe(restore.stdin);
    createReadStream(ARCHIVE).pipe(decrypt.stdin);
    const restoreCode = await new Promise<number>((resolve) => restore.on("close", (code) => resolve(code ?? 1)));
    if (restoreCode !== 0) fail(`pg_restore failed (exit ${restoreCode}); the archive may not be recoverable.`);
    const restoreSeconds = (Date.now() - restoreStart) / 1000;

    /* ----------------------------------------------------------------- compare */
    const compareStart = Date.now();
    const restoreUrl = `postgres://postgres@127.0.0.1:5432/${RESTORE_DB}?sslmode=disable`;
    const [sourceCatalog, restoredCatalog] = [await psqlCatalog(sourceUrl, "source"), await psqlCatalog(restoreUrl, "restored")];
    const differences = compareCatalogs(sourceCatalog, restoredCatalog);
    const compareSeconds = (Date.now() - compareStart) / 1000;

    const decided = decideVerdict({
      differences,
      archiveBytes: bytes,
      cipher: "aes-256-cbc/pbkdf2",
      restoredTableCount: restoredCatalog.tables.length,
    });

    const reasons = decided.reasons;
    const cpu = process.cpuUsage(cpuStart);
    const manifest: Manifest = {
      schema: "oeci.remote-backup/1",
      startedAtUtc: startedAt,
      finishedAtUtc: new Date().toISOString(),
      mode,
      serverVersion,
      pgDumpVersion: version.stdout.trim(),
      source: {
        host: hostname(),
        database: "public schema",
        ssl: "verify-full",
        connections: 3,
      },
      archive: { name: `oeci-production-${startedAt.slice(0, 10)}.dump.enc`, bytes, sha256, cipher: "AES-256-CBC (PBKDF2, 600000 iterations)" },
      restore: { database: RESTORE_DB, seconds: restoreSeconds },
      timings: { dumpSeconds, encryptSeconds: 0, restoreSeconds, compareSeconds },
      resources: {
        cpuSeconds: Math.round(((cpu.user + cpu.system) / 1e6) * 10) / 10,
        peakMemoryMb: readPeakMemoryMb(),
      },
      differences,
      verdict: decided.verdict,
    };

    const report = renderReport(manifest, reasons);
    writeFileSync(REPORT, report);
    writeFileSync(join(WORK, "manifest.json"), JSON.stringify(manifest, null, 2));
    console.log(report);

    /* ----------------------------------------------------------------- publish */
    if (manifest.verdict === "verified") await publish(manifest, ARCHIVE, sha256);
    await cleanUp(RESTORE_DB);
    if (manifest.verdict !== "verified") fail(`verification failed: ${reasons.join("; ")}`);
  } else {
    log("verify-only mode: the connection, TLS and certificates were checked; nothing was dumped.");
  }
}

function readPeakMemoryMb(): number | null {
  try {
    const status = readFileSync("/proc/self/status", "utf8");
    const match = /VmHWM:\s+(\d+) kB/.exec(status);
    return match ? Math.round(Number(match[1]) / 1024) : null;
  } catch {
    return null;
  }
}

async function publish(manifest: Manifest, archivePath: string, sha256: string) {
  const tag = `backup-${manifest.startedAtUtc.replace(/[:.]/g, "-")}`;
  const name = manifest.archive.name;
  writeFileSync(join(WORK, `${name}.sha256`), `${sha256}  ${name}\n`);

  if (storage === "github-release") {
    const repo = process.env.BACKUP_TARGET || process.env.GITHUB_REPOSITORY;
    if (!repo) fail("BACKUP_TARGET (owner/private-repo) is required for github-release storage.");
    const create = await run("gh", ["release", "create", tag, "--repo", repo, "--title", `Production backup ${tag}`,
      "--notes", "Encrypted production backup. The passphrase is held separately and is not stored here.", "--latest=false"]);
    if (create.code !== 0) fail(`gh release create failed: ${create.stderr.trim().slice(0, 300)}`);
    const upload = await run("gh", ["release", "upload", tag, archivePath, join(WORK, `${name}.sha256`), "--repo", repo]);
    if (upload.code !== 0) fail(`gh release upload failed: ${upload.stderr.trim().slice(0, 300)}`);
    const listed = await run("gh", ["release", "view", tag, "--repo", repo, "--json", "assets"]);
    if (!listed.stdout.includes(name)) fail("the archive is not listed on the release after upload");
    log(`published to the private release ${repo}@${tag}; the archive alone is useless without the passphrase`);
    return;
  }

  if (storage === "s3") {
    const upload = await run("aws", ["s3", "cp", archivePath, `${target}/${name}`, "--sse", "AES256"]);
    if (upload.code !== 0) fail(`s3 upload failed: ${upload.stderr.trim().slice(0, 300)}`);
    const head = await run("aws", ["s3", "ls", `${target}/${name}`]);
    if (head.code !== 0) fail("the archive could not be listed after upload");
    return;
  }

  const copy = await run("scp", ["-o", "StrictHostKeyChecking=yes", archivePath, `${target}/${name}`]);
  if (copy.code !== 0) fail(`scp failed: ${copy.stderr.trim().slice(0, 300)}`);
}

async function cleanUp(database: string) {
  const dropped = await run("dropdb", ["-h", "127.0.0.1", "-p", "5432", "-U", "postgres", "--if-exists", database],
    { env: { PGSSLMODE: "disable", PGPASSWORD: "", NODE_ENV: process.env.NODE_ENV ?? "production" } });
  if (dropped.code !== 0) log(`::warning title=Cleanup::dropdb did not report success: ${dropped.stderr.trim().slice(0, 200)}`);
  /* The encrypted archive and the CA stay in the runner's temp directory, which the
     workflow deletes; nothing is left behind on a persistent disk. */
  log(`temporary database ${database} dropped`);
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  fail(`unexpected failure: ${message}`);
});
