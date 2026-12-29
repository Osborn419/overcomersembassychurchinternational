/**
 * The reusable backup engine.
 *
 * Import-safe by construction: no top-level `main()`, no connection on import, no
 * production URL selection, no release or publication logic. A caller supplies the URLs
 * and the libpq environment, which is what lets the synthetic PostgreSQL 17 rehearsal
 * drive exactly the same dump → encrypt → authenticate → restore → compare code that
 * production runs, without inheriting production's identity guards or its publishing.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { finished } from "node:stream/promises";
import { pipeline } from "node:stream/promises";
import { authenticateArchive, encryptArchive, openVerifiedArchive } from "./archive";
import { PREPARE_ROLES_SQL, ROLE_ATTRIBUTES_SQL, assertLocalRestoreUrl, assertRoleAttributes, assertRolesPresent } from "./restore-prep";
import { CATALOG_SQL, compareCatalogs, type Catalog, type Difference } from "./remote";

export type Env = Record<string, string>;

export type CommandResult = { code: number; stdout: string; stderr: string };

/** A child process whose failure is a value, never an unhandled rejection. */
export async function runCommand(command: string, args: string[], env: Env = {}): Promise<CommandResult> {
  return await new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

/** Streaming digest: the archive is never read into memory. */
export async function sha256OfFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  await finished(createReadStream(path).on("data", (chunk) => hash.update(chunk)));
  return hash.digest("hex");
}

/** Reads the catalog both sides of a comparison are measured with. */
export async function collectCatalog(command: "psql", url: string, env: Env, label: string): Promise<Catalog> {
  const result = await runCommand(command, [url, "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", CATALOG_SQL], env);
  if (result.code !== 0) throw new Error(`reading the ${label} catalog failed: ${result.stderr.trim().slice(0, 400)}`);
  /* psql may wrap a long JSON value or print notices, so take the object itself rather
     than assuming the payload is exactly one clean line. */
  const text = result.stdout;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error(`the ${label} catalog was not valid JSON`);
  try {
    return JSON.parse(text.slice(start, end + 1)) as Catalog;
  } catch {
    throw new Error(`the ${label} catalog was not valid JSON`);
  }
}

/**
 * The archive on disk is ciphertext, so the TOC has to be read from the decrypted stream:
 * `pg_restore -l` reads the archive from stdin here rather than from the file.
 */
async function listArchiveToc(options: RestoreOptions): Promise<string> {
  const lister = spawn(options.pgRestore ?? "pg_restore", ["-l"], {
    env: { ...process.env, ...options.localEnv }, stdio: ["pipe", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  lister.stdout.on("data", (chunk) => (stdout += chunk));
  lister.stderr.on("data", (chunk) => (stderr += chunk));
  const exit = new Promise<number>((resolve, reject) => {
    lister.on("error", reject);
    lister.on("close", (code) => resolve(code ?? 1));
  });
  const { stream } = await openVerifiedArchive(options.archivePath, options.passphrase);

  /* pg_restore -l stops reading once it has the table of contents, which closes the pipe
     early. EPIPE is therefore normal here, and success is decided by its exit status. */
  let streamError: unknown;
  const piped = pipeline(stream, lister.stdin).catch((error) => { streamError = error; });
  const code = await exit;
  await piped;
  if (code !== 0) {
    throw new Error(`listing the archive TOC failed: ${stderr.trim().slice(0, 300) || String(streamError ?? "")}`);
  }
  if (!stdout.trim()) throw new Error("listing the archive TOC produced nothing");
  return stdout;
}

export type DumpOptions = {
  sourceUrl: string;
  env: Env;
  archivePath: string;
  passphrase: string;
  pgDump?: string;
};

/**
 * pg_dump streamed directly into the encrypting writer: a plaintext dump never touches a
 * disk, and a dump that fails cannot leave a publishable archive behind — the run throws
 * and the caller removes the partial file.
 */
export async function dumpAndEncrypt(options: DumpOptions): Promise<{ bytes: number; sha256: string; seconds: number }> {
  const started = Date.now();
  const dump = spawn(options.pgDump ?? "pg_dump", [
    "-Fc", "-Z1", "--schema=public", "--lock-wait-timeout=30000", options.sourceUrl,
  ], { env: { ...process.env, ...options.env }, stdio: ["ignore", "pipe", "pipe"] });

  let dumpError = "";
  dump.stderr.on("data", (chunk) => (dumpError += chunk));
  const dumpExit = new Promise<number>((resolve, reject) => {
    dump.on("error", reject);
    dump.on("close", (code) => resolve(code ?? 1));
  });

  try {
    await encryptArchive(dump.stdout, createWriteStream(options.archivePath, { mode: 0o600 }), options.passphrase);
    const code = await dumpExit;
    if (code !== 0) throw new Error(`pg_dump failed (exit ${code}): ${dumpError.trim().slice(0, 400)}`);
  } catch (error) {
    dump.kill("SIGTERM");
    await dumpExit.catch(() => 1);
    if (existsSync(options.archivePath)) unlinkSync(options.archivePath);
    throw error;
  }

  return {
    bytes: statSync(options.archivePath).size,
    sha256: await sha256OfFile(options.archivePath),
    seconds: (Date.now() - started) / 1000,
  };
}

/**
 * Comments out only the public schema's own definition entry. The ACL, owner and comment
 * entries are separate and stay in the list, so an explicit revoke still restores.
 */
function quoteIdent(name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_$]{0,62}$/.test(name)) throw new Error(`refusing to quote an unexpected role name: ${name}`);
  return `"${name}"`;
}

export function filterToc(toc: string): string {
  return toc
    .split("\n")
    .map((line) => (/^\d+;\s+\d+\s+\d+\s+SCHEMA\s+-\s+public\b/.test(line) ? `;${line}` : line))
    .join("\n");
}

/**
 * The owner of the public schema, taken from the archive's own TOC line
 * (`id; oid oid SCHEMA - public owner`). pg_dump carries the owner inside the schema entry,
 * which is the entry the restore has to skip, so it is re-applied from this value.
 */
export function publicSchemaOwnerFromToc(toc: string): string | null {
  for (const line of toc.split("\n")) {
    const match = line.match(/^\d+;\s+\d+\s+\d+\s+SCHEMA\s+-\s+public\s+(\S+)\s*$/);
    if (match) return match[1];
  }
  return null;
}

export type RestoreOptions = {
  archivePath: string;
  passphrase: string;
  restoreUrl: string;
  localEnv: Env;
  database: string;
  pgRestore?: string;
};

export type RestoreResult = { seconds: number; rolesValidated: boolean; ciphertextBytes: number };

/**
 * Authenticate, prepare the throwaway database, restore, and stop on any failure.
 * `assertLocalRestoreUrl` runs before `pg_authid` is read, so the role check can never be
 * pointed at production.
 */
export async function authenticateAndRestore(options: RestoreOptions): Promise<RestoreResult> {
  /* Authenticate before anything is written to the restore database. */
  const authenticated = await authenticateArchive(options.archivePath, options.passphrase);
  assertLocalRestoreUrl(options.restoreUrl);

  const started = Date.now();
  /* Empty the destination's public schema without destroying the schema itself: its
     standard ACL (owned by pg_database_owner, USAGE to PUBLIC) is part of what the restored
     database must have, and dropping it cannot be undone by the archive. */
  const EMPTY_PUBLIC_SCHEMA = `
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.relname, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','S','f')
  LOOP
    EXECUTE format('DROP %s public.%I CASCADE', CASE r.relkind
      WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'S' THEN 'SEQUENCE'
      WHEN 'f' THEN 'FOREIGN TABLE' ELSE 'TABLE' END, r.relname);
  END LOOP;
  FOR r IN SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS public.%I(%s) CASCADE', r.proname, r.args);
  END LOOP;
END $$;`;
  const reset = await runCommand("psql", [
    options.restoreUrl, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", EMPTY_PUBLIC_SCHEMA,
  ], options.localEnv);
  if (reset.code !== 0) throw new Error(`the throwaway public schema could not be prepared: ${reset.stderr.trim().slice(0, 300)}`);

  const prepare = await runCommand("psql", [options.restoreUrl, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", PREPARE_ROLES_SQL], options.localEnv);
  if (prepare.code !== 0) throw new Error(`the Supabase roles could not be prepared: ${prepare.stderr.trim().slice(0, 300)}`);

  const attributes = await runCommand("psql", [
    options.restoreUrl, "-X", "-q", "-A", "-t", "-F", "|", "-v", "ON_ERROR_STOP=1", "-c", ROLE_ATTRIBUTES_SQL,
  ], options.localEnv);
  if (attributes.code !== 0) throw new Error(`the restore roles could not be read back: ${attributes.stderr.trim().slice(0, 300)}`);

  const roleRows = attributes.stdout.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
    const [rolname, rolsuper, rolcanlogin, rolinherit, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, noPassword] = line.split("|");
    const yes = (value: string) => value === "t";
    return { rolname, rolsuper: yes(rolsuper), rolcanlogin: yes(rolcanlogin), rolinherit: yes(rolinherit),
      rolcreatedb: yes(rolcreatedb), rolcreaterole: yes(rolcreaterole), rolreplication: yes(rolreplication),
      rolbypassrls: yes(rolbypassrls), no_password: yes(noPassword) };
  });
  const present = assertRolesPresent(roleRows);
  if (!present.ok) throw new Error(`the restore database is missing required roles: ${present.missing.join(", ")}`);
  const validated = assertRoleAttributes(roleRows);
  if (!validated.ok) throw new Error(`the restore roles do not match production attributes: ${validated.problems.join("; ")}`);

  /* The destination keeps its own public schema, so only the archive's schema *definition*
     entry is skipped; its owner, comment and ACL entries stay in the list and are applied.
     The TOC is read from the decrypted stream — the file on disk is ciphertext. */
  const tocPath = `${options.archivePath}.toc`;
  const originalToc = await listArchiveToc(options);
  try {
    writeFileSync(tocPath, filterToc(originalToc), { mode: 0o600 });
  } catch (error) {
    if (existsSync(tocPath)) unlinkSync(tocPath);
    throw error;
  }
  try {

  const restore = spawn(options.pgRestore ?? "pg_restore", [
    "-L", tocPath, "-d", options.database, "-h", "127.0.0.1", "-p", "5432", "-U", "postgres", "--exit-on-error",
  ], { env: { ...process.env, ...options.localEnv }, stdio: ["pipe", "ignore", "pipe"] });

  let restoreError = "";
  restore.stderr.on("data", (chunk) => (restoreError += chunk));
  const restoreExit = new Promise<number>((resolve, reject) => {
    restore.on("error", reject);
    restore.on("close", (code) => resolve(code ?? 1));
  });

  const { stream } = await openVerifiedArchive(options.archivePath, options.passphrase);

  /* pipeline propagates errors from either side, including EPIPE on pg_restore's stdin,
     and waits for both the child's exit and the stream's completion. A failure here is
     never a partial success. */
  try {
    await pipeline(stream, restore.stdin);
  } catch (error) {
    restore.kill("SIGTERM");
    await restoreExit.catch(() => 1);
    throw new Error(`the decryption stream failed during restore: ${error instanceof Error ? error.message : String(error)}`);
  }

  const code = await restoreExit;
  if (code !== 0) throw new Error(`pg_restore failed (exit ${code}): ${restoreError.trim().slice(0, 400)}`);

  /* The skipped schema entry also carried the owner; re-apply exactly what the archive says. */
  const archiveOwner = publicSchemaOwnerFromToc(originalToc);
  if (archiveOwner && archiveOwner !== "pg_database_owner") {
    const owned = await runCommand("psql", [
      options.restoreUrl, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-c",
      `ALTER SCHEMA public OWNER TO ${quoteIdent(archiveOwner)}`,
    ], options.localEnv);
    if (owned.code !== 0) throw new Error(`the public schema owner could not be restored: ${owned.stderr.trim().slice(0, 200)}`);
  }

  return { seconds: (Date.now() - started) / 1000, rolesValidated: true, ciphertextBytes: authenticated.ciphertextBytes };
  } finally {
    /* The TOC is metadata, but it still describes the schema: it never survives the call. */
    if (existsSync(tocPath)) unlinkSync(tocPath);
  }
}

/** The name a caller gets when it does not care what the archive is called. */
export const DEFAULT_ARCHIVE_FILENAME = "backup.dump.enc";

/**
 * Where a round trip's archive will be written. The name comes from the caller, because
 * the caller is the only component that knows what the archive is for: production
 * publishes its own dated name, a rehearsal takes the default. The engine never asserts a
 * second name of its own — that is what made Run #16 upload a file it had not written.
 */
export function archivePathFor(workDir: string, fileName: string = DEFAULT_ARCHIVE_FILENAME): string {
  if (!fileName) throw new Error("the archive file name is empty");
  if (fileName !== fileName.split(/[\\/]/).at(-1)) {
    throw new Error(`the archive file name "${fileName}" contains a path separator; the working directory is the caller's choice, not part of the name`);
  }
  if (fileName === "." || fileName === ".." || fileName.startsWith(".")) {
    throw new Error(`the archive file name "${fileName}" is not a plain file name`);
  }
  return `${workDir}/${fileName}`;
}

export type RoundTripOptions = {
  sourceUrl: string;
  sourceEnv: Env;
  restoreUrl: string;
  localEnv: Env;
  database: string;
  workDir: string;
  passphrase: string;
  /**
   * The published archive's file name, when the caller has one. Whatever is used here is
   * what `RoundTripResult.archive.path` returns, and the caller is expected to publish
   * exactly that path rather than reconstructing a name of its own.
   */
  archiveFileName?: string;
};

export type RoundTripResult = {
  archive: { path: string; bytes: number; sha256: string; ciphertextBytes: number };
  dumpSeconds: number;
  restoreSeconds: number;
  compareSeconds: number;
  differences: Difference[];
  catalog: { tables: number; columns: number; constraints: number; indexes: number; policies: number; sequences: number };
};

/**
 * The whole pipeline, in the order that makes each failure visible:
 * dump → encrypt → authenticate → restore → compare.
 */
export async function runRoundTrip(options: RoundTripOptions): Promise<RoundTripResult> {
  mkdirSync(options.workDir, { recursive: true });
  const archivePath = archivePathFor(options.workDir, options.archiveFileName);

  const dump = await dumpAndEncrypt({ sourceUrl: options.sourceUrl, env: options.sourceEnv, archivePath, passphrase: options.passphrase });
  const restore = await authenticateAndRestore({
    archivePath, passphrase: options.passphrase, restoreUrl: options.restoreUrl,
    localEnv: options.localEnv, database: options.database,
  });

  const compareStart = Date.now();
  const [source, restored] = [
    await collectCatalog("psql", options.sourceUrl, options.sourceEnv, "source"),
    await collectCatalog("psql", options.restoreUrl, options.localEnv, "restored"),
  ];
  const differences = compareCatalogs(source, restored);

  return {
    archive: { path: archivePath, bytes: dump.bytes, sha256: dump.sha256, ciphertextBytes: restore.ciphertextBytes },
    dumpSeconds: dump.seconds,
    restoreSeconds: restore.seconds,
    compareSeconds: (Date.now() - compareStart) / 1000,
    differences,
    catalog: {
      tables: source.tables.length,
      columns: source.columns.length,
      constraints: source.constraints.length,
      indexes: source.indexes.length,
      policies: source.policies.length,
      sequences: source.sequences.length,
    },
  };
}
