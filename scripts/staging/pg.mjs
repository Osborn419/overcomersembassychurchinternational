/**
 * Staging database harness: a real PostgreSQL cluster in a temporary directory.
 *
 * Everything here is disposable and local. The cluster lives under `/tmp`, listens
 * on loopback only, uses a throwaway self-signed certificate, and is deleted at the
 * end of a run. No production credential is read, no remote host is contacted, and
 * every row the rehearsal writes is synthetic.
 *
 * Why a real server rather than PGlite: the tests in `src/lib/db` already run the
 * migrations on PGlite, but PGlite has no roles, no `pg_dump`, and no notion of a
 * separate database. The questions this harness has to answer — can the production
 * schema be recreated from nothing, can it be upgraded from the exact state
 * production is in, do Supabase's `anon`/`authenticated` roles stay locked out, does
 * a `pg_dump` restore faithfully — need a real PostgreSQL 16 server and its client
 * tools.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";

const run = promisify(execFile);

const CANDIDATE_BIN_DIRS = [
  process.env.STAGING_PG_BIN,
  // npm's embedded PostgreSQL 19: server binaries only, but built WITH OpenSSL, so
  // the application's TLS-only driver can connect to it.
  join(process.cwd(), "node_modules/@embedded-postgres/linux-x64/native/bin"),
  // A local PostgreSQL 16 install that ships every client tool, including pg_dump,
  // but is compiled without OpenSSL — fine for SQL, unusable for the app's driver.
  "/tmp/pgenv/lib/python3.11/site-packages/pgserver/pginstall/bin",
].filter((value) => Boolean(value));

/** Every usable `bin` directory, in preference order, with the tools each offers. */
export function postgresBinDirs() {
  const usable = CANDIDATE_BIN_DIRS.filter(
    (dir) => dir && existsSync(join(dir, "initdb")) && existsSync(join(dir, "postgres")),
  );
  if (usable.length === 0) {
    throw new Error(
      "No PostgreSQL server binaries found. Set STAGING_PG_BIN to a directory containing initdb " +
        "and postgres (macOS: /opt/homebrew/opt/postgresql@16/bin, Debian: /usr/lib/postgresql/16/bin, " +
        "or `npm i --no-save embedded-postgres` for a local copy).",
    );
  }
  const withDump = usable.find(
    (dir) => existsSync(join(dir, "pg_dump")) && existsSync(join(dir, "pg_restore")),
  );
  return { usable, withDump: withDump ?? null };
}

/** The PostgreSQL `bin` directory this run will use for its main server. */
export function postgresBinDir() {
  return postgresBinDirs().usable[0];
}

export function toolExists(name, binDir = postgresBinDir()) {
  return existsSync(join(binDir, name));
}

/** Run one PostgreSQL tool, returning its stdout. */
export async function pgTool(name, args, options = {}) {
  const bin = options.binDir ?? postgresBinDir();
  const { stdout } = await run(join(bin, name), args, {
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...(options.env ?? {}) },
  });
  return stdout;
}

/**
 * A cluster with TLS on.
 *
 * TLS is not optional: the application's Postgres driver refuses plaintext in every
 * environment (`src/lib/env.ts`). So the staging server presents a self-signed
 * certificate and the rehearsal connects with `DB_SSL_NO_VERIFY=true`, which
 * `env.ts` honours only for a local, non-deployment process — exactly this case.
 */
export async function startCluster({ dir, port, logPath, binDir = postgresBinDir(), tryTls = true }) {
  const bin = binDir;
  const dataDir = join(dir, "pgdata");
  const certPath = join(dir, "server.crt");
  const keyPath = join(dir, "server.key");

  await mkdir(dataDir, { recursive: true });

  await run("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes",
    "-keyout", keyPath, "-out", certPath,
    "-days", "1", "-subj", "/CN=localhost",
    "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
  ]);
  await run("chmod", ["600", keyPath]);

  await run(join(bin, "initdb"), [
    "-D", dataDir, "-U", "postgres", "--auth=trust", "--no-sync", "--encoding=UTF8",
  ]);

  const base = [
    `port = ${port}`,
    "listen_addresses = '127.0.0.1'",
    `unix_socket_directories = '${dir}'`,
    "log_min_messages = warning",
    "fsync = off",
    "full_page_writes = off",
    "max_connections = 40",
  ];
  const tls = tryTls
    ? ["ssl = on", `ssl_cert_file = '${certPath}'`, `ssl_key_file = '${keyPath}'`]
    : [];

  const appendConfig = (lines) =>
    run("sh", ["-c", `cat >> '${join(dataDir, "postgresql.conf")}' <<'CONF'\n${lines.join("\n")}\nCONF`]);

  await appendConfig([...base, ...tls]);
  try {
    await run(join(bin, "pg_ctl"), ["-D", dataDir, "-l", logPath, "-w", "-t", "60", "start"]);
    return { dataDir, port, ssl: tls.length > 0 };
  } catch (error) {
    if (tls.length === 0) throw error;
    /*
     * Some builds are compiled without OpenSSL and refuse `ssl = on` outright. The
     * rehearsal still needs a server, so it falls back to plaintext on loopback and
     * says so; the phases that need TLS (the application's driver) are skipped
     * rather than pretended.
     */
    await appendConfig(base);
    await run("sh", [
      "-c",
      `grep -v -E "^(ssl|ssl_cert_file|ssl_key_file)" '${join(dataDir, "postgresql.conf")}' > '${join(dataDir, "pg.conf.tmp")}' && mv '${join(dataDir, "pg.conf.tmp")}' '${join(dataDir, "postgresql.conf")}'`,
    ]);
    await run(join(bin, "pg_ctl"), ["-D", dataDir, "-l", logPath, "-w", "-t", "60", "start"]);
    console.warn(`[staging] ${bin} has no SSL support; the cluster is running without TLS`);
    return { dataDir, port, ssl: false };
  }
}

export async function stopCluster(dataDir, binDir = postgresBinDir()) {
  try {
    await pgTool("pg_ctl", ["-D", dataDir, "-m", "fast", "-w", "-t", "60", "stop"], { binDir });
  } catch (error) {
    // A failed stop must not hide the rehearsal result; the cluster is disposable.
    console.warn(`[staging] pg_ctl stop reported: ${error.message.split("\n")[0]}`);
  }
}

export function adminUrl(port) {
  return `postgres://postgres@127.0.0.1:${port}/postgres`;
}

export function databaseUrl(port, database) {
  return `postgres://postgres@127.0.0.1:${port}/${database}`;
}

/** Run a query as the owner, over TLS with the staging certificate. */
/**
 * Ports whose server build has no OpenSSL.
 *
 * The TLS-capable server and the pg_dump-capable server are not the same binary on
 * this machine, so the harness keeps both running and remembers which one refuses a
 * TLS handshake. It is loopback-only and disposable either way.
 */
const noSslPorts = new Set();

async function connect(port, database) {
  const attempt = async (ssl) => {
    const client = new pg.Client({ connectionString: databaseUrl(port, database), ssl });
    await client.connect();
    return client;
  };
  if (noSslPorts.has(port)) return attempt(false);
  try {
    return await attempt({ rejectUnauthorized: false });
  } catch (error) {
    if (!/does not support SSL/i.test(error.message)) throw error;
    noSslPorts.add(port);
    return attempt(false);
  }
}

export async function query(port, database, sql, params = []) {
  const client = await connect(port, database);
  try {
    const result = await client.query(sql, params);
    return result;
  } finally {
    await client.end();
  }
}

export async function rows(port, database, sql, params = []) {
  return (await query(port, database, sql, params)).rows;
}

/** Run SQL as one of Supabase's client roles, returning to the owner afterwards. */
export async function asRole(port, database, role, sql) {
  const client = await connect(port, database);
  try {
    await client.query(`SET ROLE ${role}`);
    try {
      return await client.query(sql);
    } finally {
      await client.query("RESET ROLE");
    }
  } finally {
    await client.end();
  }
}

export async function createDatabase(port, name) {
  await query(port, "postgres", `CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8'`);
}

export async function dropDatabase(port, name) {
  await query(port, "postgres", `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
}

/** Tables in the application schema, excluding the migration ledger. */
export async function tableNames(port, database) {
  const result = await rows(
    port,
    database,
    `SELECT c.relname AS name
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> 'schema_migrations'
      ORDER BY c.relname`,
  );
  return result.map((row) => row.name);
}

/** A deterministic fingerprint of one table's contents: count and ordered digest. */
export async function tableFingerprint(port, database, table) {
  const [row] = await rows(
    port,
    database,
    `SELECT count(*)::int AS n,
            coalesce(md5(string_agg(t::text, E'\n' ORDER BY t::text)), 'empty') AS digest
       FROM public."${table}" t`,
  );
  return { table, rows: row.n, digest: row.digest };
}

/** Every table's fingerprint, plus the migration ledger, as one comparable object. */
export async function fingerprintDatabase(port, database) {
  const tables = await tableNames(port, database);
  const fingerprints = [];
  for (const table of tables) fingerprints.push(await tableFingerprint(port, database, table));
  const ledger = (
    await rows(port, database, "SELECT name FROM schema_migrations ORDER BY name")
  ).map((row) => row.name);
  const rls = await rows(
    port,
    database,
    `SELECT c.relname AS name, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname`,
  );
  const policies = await rows(
    port,
    database,
    `SELECT tablename, policyname, cmd, roles::text AS roles, qual, with_check
       FROM pg_policies WHERE schemaname = 'public'
      ORDER BY tablename, policyname`,
  );
  const grants = await rows(
    port,
    database,
    `SELECT c.relname AS name, coalesce(array_to_string(c.relacl, ','), '') AS acl
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname`,
  );
  const constraints = await rows(
    port,
    database,
    `SELECT c.relname AS table_name, con.conname AS name, pg_get_constraintdef(con.oid) AS def,
            con.convalidated AS validated, con.contype AS type
       FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid
       JOIN pg_namespace n ON n.oid = con.connamespace
      WHERE n.nspname = 'public' ORDER BY c.relname, con.conname`,
  );
  return { tables, fingerprints, ledger, rls, policies, grants, constraints };
}

/** Read a file produced by a child process, tolerating a missing file. */
export async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null;
  }
}
