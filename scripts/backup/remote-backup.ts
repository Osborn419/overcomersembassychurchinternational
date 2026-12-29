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
 *
 * One archive, one name. This file asks the engine for the archive under a single name
 * derived from the run's start time (`archiveNameFor`), keeps the path the engine
 * returned, and hands that path — never a reconstructed name — to the manifest, the
 * checksum, the upload, the asset listing, the read-back and the cleanup. Run #16 failed
 * because three modules each named the archive for themselves; `src/lib/backup/publication.ts`
 * now owns the rest of the path and refuses anything that disagrees with the file on disk.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import {
  archiveNameFor,
  publishArchive,
  removeRunArtifacts,
  runArtifacts,
} from "../../src/lib/backup/publication";
import {
  assertLedgerState,
  assertOeciProject,
  assertProductionUrl,
  localEnvironment,
  normalizeSupabaseRootCertificate,
  productionEnvironment,
  resolveReleaseRepo,
} from "../../src/lib/backup/production-connection";
import { archivePathFor, runCommand, runRoundTrip } from "../../src/lib/backup/engine";
import {
  ARCHIVE_CIPHER,
  buildManifest,
  decideVerdict,
  redactDatabaseUrl,
  renderReport,
} from "../../src/lib/backup/remote";

/* The runner's own temp directory: the same one the workflow empties afterwards. */
const WORK = join(process.env.RUNNER_TEMP ?? tmpdir(), `oeci-backup-${randomUUID()}`);
const REPORT = join(WORK, "backup-report.md");
const MANIFEST = join(WORK, "manifest.json");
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

/**
 * A failure is an exception, never an exit from the middle of the run: `process.exit()`
 * would skip the cleanup block, and the archive of a failed publication would be left in
 * the runner's temporary directory.
 */
class BackupError extends Error {
  readonly exitCode: number;
  readonly title: string;

  constructor(exitCode: number, title: string, message: string) {
    super(message);
    this.name = "BackupError";
    this.exitCode = exitCode;
    this.title = title;
  }
}

/** A verified run that could not be published, or a publication that did not verify. */
const fail = (message: string) => new BackupError(1, "Remote backup", message);
/** A preflight refusal: nothing was dumped, nothing was written. */
const refuse = (message: string) => new BackupError(2, "Remote backup preflight", message);

const run = runCommand;

async function main(): Promise<number> {
  /* ---------------------------------------------------------------- preflight *
   * Everything here runs before a single byte is written to the runner's disk. */
  const identity = assertOeciProject(sourceUrl);
  if (!identity.ok) throw refuse(identity.reason);
  const url = assertProductionUrl(sourceUrl);
  if (!url.ok) throw refuse(url.reason);
  if (passphrase.length < 20) throw refuse("BACKUP_PASSPHRASE must be at least 20 characters.");
  if (!existsSync(CA_SOURCE)) {
    throw refuse("the reviewed Supabase root CA file is missing from scripts/backup/certs/prod-ca-2021.crt");
  }
  const caInput = normalizeSupabaseRootCertificate(readFileSync(CA_SOURCE, "utf8"));
  if (!caInput.ok) throw refuse(`the checked-in Supabase root CA could not be loaded: ${caInput.reason}`);
  if (storage !== "github-release") {
    throw refuse(`the ${storage} adapter is not implemented end to end; only github-release is offered. Refusing rather than half-working.`);
  }
  const repo = resolveReleaseRepo(target);
  if (!repo.ok) throw refuse(repo.reason);

  /* The one name this run gives its archive. It is passed to the engine, so the file on
     disk carries it; every later step reads the name back off the path. */
  const archiveName = archiveNameFor(startedAt);

  mkdirSync(WORK, { recursive: true });
  writeFileSync(CA_PATH, caInput.pem, { mode: 0o600 });

  /* Anything the run creates is recorded as it is created, so the cleanup in `finally`
     knows the real paths even when a step throws halfway through. */
  let archivePath: string | null = null;
  let checksumPath: string | null = null;
  let readbackDir: string | null = null;
  let restoreDatabaseCreated = false;

  try {
    const caCheck = await run("openssl", ["x509", "-in", CA_PATH, "-noout", "-fingerprint", "-sha256"]);
    const caFingerprint = caCheck.stdout.trim().split("=").at(-1)?.toUpperCase();
    if (caCheck.code !== 0 || caFingerprint !== SUPABASE_ROOT_CA_SHA256) {
      throw refuse("the checked-in Supabase root CA failed X.509 parsing or did not match the reviewed SHA-256 fingerprint");
    }

    const prodEnv = productionEnvironment(CA_PATH);
    const version = await run("pg_dump", ["--version"]);
    const probe = await run(
      "psql",
      [sourceUrl, "-X", "-q", "-A", "-t", "-c",
        "select current_setting('server_version') || '|' || (select coalesce(ssl::text,'false') from pg_stat_ssl where pid = pg_backend_pid())"],
      prodEnv,
    );
    if (probe.code !== 0) throw fail(`the production probe failed: ${probe.stderr.trim().slice(0, 300)}`);
    const [serverVersion, ssl] = probe.stdout.trim().split("|");
    if (ssl !== "true") throw refuse(`the connection reports ssl=${ssl}; refusing to dump over an unencrypted link.`);
    const ledgerRows = await run("psql", [sourceUrl, "-X", "-q", "-A", "-t", "-c", "select name from public.schema_migrations order by name"], prodEnv);
    if (ledgerRows.code !== 0) throw fail(`the migration ledger could not be read: ${ledgerRows.stderr.trim().slice(0, 300)}`);
    const ledger = assertLedgerState(ledgerRows.stdout.split("\n").map((line) => line.trim()).filter(Boolean));
    if (!ledger.ok) throw refuse(`this is not a recognised OECI schema history: ${ledger.reason}`);
    log(`preflight ok: project ${identity.projectRef}, server ${serverVersion}, TLS verified against the bundled CA, ledger ${ledger.state}, ${redactDatabaseUrl(sourceUrl)}`);

    if (mode !== "full") {
      log("verify-only mode: connection, TLS and certificate verified; nothing was dumped, and no destination was written to.");
      return 0;
    }

    /* --------------------------------------------------------------------- dump *
     * The dump, encryption, authentication, restore and comparison run through the
     * shared engine, so production and the PostgreSQL 17 rehearsal exercise one
     * implementation. Everything production-specific — identity, TLS, ledger, private
     * destination, publication and read-back — stays in this file and has already run. */
    const created = await run("createdb", ["-h", "127.0.0.1", "-p", "5432", "-U", "postgres", RESTORE_DB], localEnvironment());
    if (created.code !== 0) throw fail(`createdb failed: ${created.stderr.trim().slice(0, 300)}`);
    restoreDatabaseCreated = true;

    /* The archive's path is resolved before the dump, by the same function the engine
       uses, so cleanup knows exactly what to remove even when the round trip fails after
       writing the archive (a restore that fails leaves a real file behind). */
    archivePath = archivePathFor(WORK, archiveName);

    const roundTrip = await runRoundTrip({
      sourceUrl,
      sourceEnv: prodEnv,
      restoreUrl,
      localEnv: localEnvironment(),
      database: RESTORE_DB,
      workDir: WORK,
      passphrase,
      archiveFileName: archiveName,
    }).catch((error: unknown) => {
      throw fail(`the backup round trip failed: ${error instanceof Error ? error.message : String(error)}`);
    });

    /* The archive the engine wrote. Not a name this file assembles: the path it returned,
       which has to be the path this run reserved. */
    const { archive, dumpSeconds, restoreSeconds, compareSeconds, differences } = roundTrip;
    if (archive.path !== archivePath) {
      throw fail(`the engine wrote its archive at ${archive.path} rather than ${archivePath}; refusing to publish a file this run did not ask for`);
    }
    archivePath = archive.path;
    const bytes = archive.bytes;
    const sha256 = archive.sha256;

    const decided = decideVerdict({
      differences,
      archiveBytes: bytes,
      cipher: ARCHIVE_CIPHER,
      restoredTableCount: roundTrip.catalog.tables,
    });

    const cpu = process.cpuUsage(cpuStart);
    const manifest = buildManifest({
      startedAtUtc: startedAt,
      finishedAtUtc: new Date().toISOString(),
      mode,
      serverVersion,
      pgDumpVersion: version.stdout.trim(),
      host: hostname(),
      database: url.database,
      connections: 3,
      archivePath,
      archiveBytes: bytes,
      archiveSha256: sha256,
      restoreDatabase: RESTORE_DB,
      timings: { dumpSeconds, encryptSeconds: 0, restoreSeconds, compareSeconds },
      cpuSeconds: Math.round(((cpu.user + cpu.system) / 1e6) * 10) / 10,
      peakMemoryMb: readPeakMemoryMb(),
      differences,
      verdict: decided.verdict,
    });

    const report = renderReport(manifest, decided.reasons);
    writeFileSync(REPORT, report);
    writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
    console.log(report);

    if (decided.verdict === "verified") {
      /* Publication is proven, not performed: the release is created, the archive and its
         checksum are uploaded, the assets are listed and compared, and the archive is
         downloaded again and digested. An empty release created here is removed again
         rather than left behind as evidence of a backup that does not exist. */
      const published = await publishArchive({
        run,
        repo: repo.repo,
        workDir: WORK,
        archivePath,
        archiveName,
        sha256,
        bytes,
        authenticatedBytes: archive.ciphertextBytes,
        startedAtUtc: startedAt,
        log,
      });
      if (!published.ok) {
        throw fail(`the verified archive was not published: ${published.reasons.join("; ")}`);
      }
      checksumPath = published.plan.checksumPath;
      readbackDir = published.plan.readbackDir;
      log(`read-back verified: the stored archive is ${published.remoteBytes} bytes with the same SHA-256, and the checksum asset names ${published.plan.archiveName}`);
      return 0;
    }

    log("::error title=Verification failed::nothing was published; the archive is removed with this run and was never sent to any destination.");
    throw fail(`verification failed: ${decided.reasons.join("; ")}`);
  } finally {
    await cleanUp({ archivePath, checksumPath, readbackDir, restoreDatabaseCreated });
  }
}

function readPeakMemoryMb(): number | null {
  try {
    const match = /VmHWM:\s+(\d+) kB/.exec(readFileSync("/proc/self/status", "utf8"));
    return match ? Math.round(Number(match[1]) / 1024) : null;
  } catch {
    return null;
  }
}

/**
 * Drops the restore database and removes every temporary file this run wrote, confirming
 * each one. The list is explicit — the archive the engine returned, its checksum, the
 * read-back directory, the certificate, the report and the manifest — so a file this run
 * did not write is never touched. `removeRunArtifacts` additionally refuses any path
 * outside this run's own working directory.
 */
async function cleanUp(input: {
  archivePath: string | null;
  checksumPath: string | null;
  readbackDir: string | null;
  restoreDatabaseCreated: boolean;
}) {
  if (input.restoreDatabaseCreated) {
    const dropped = await run(
      "dropdb",
      ["-h", "127.0.0.1", "-p", "5432", "-U", "postgres", "--if-exists", RESTORE_DB],
      localEnvironment(),
    );
    if (dropped.code !== 0) log(`::warning title=Cleanup::dropdb failed: ${dropped.stderr.trim().slice(0, 200)}`);
    else log(`temporary database ${RESTORE_DB} dropped`);
  }

  const result = removeRunArtifacts({
    workDir: WORK,
    paths: runArtifacts({
      paths: [input.archivePath, input.checksumPath, input.readbackDir, CA_PATH, REPORT, MANIFEST],
    }),
  });
  for (const error of result.errors) log(`::warning title=Cleanup::${error}`);
  if (result.errors.length === 0) {
    log(`temporary archive, checksum, certificate, report and manifest removed (${result.removed.length} path(s)); the runner is destroyed with this job.`);
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    if (error instanceof BackupError) {
      log(`::error title=${error.title}::${error.message}`);
      process.exit(error.exitCode);
    }
    log(`::error title=Remote backup::unexpected failure: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  },
);
