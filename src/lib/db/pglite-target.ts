/**
 * Target safety for scripts that write to an embedded PGlite database.
 *
 * `scripts/publish-supplied-content.ts` publishes content by opening a PGlite data
 * directory directly. PGlite is an *embedded* Postgres: it opens files in a directory
 * and has no host, port, user or password. It cannot be pointed at a remote server,
 * because there is no connection string anywhere in its API and this script never
 * imports a network driver (`pg`). That is the structural reason the script cannot
 * write to a production database through an "unexpected connection configuration" —
 * not the name of the directory.
 *
 * The original guard was `if (/prod/i.test(dir)) throw`. That is the wrong shape in
 * both directions:
 *
 *   • It is a *substring* test, so it refuses ordinary local paths that merely
 *     contain the letters — `/home/prodriguez/dev/oeci-db`,
 *     `/srv/apps/product-tools/db`. A guard that cries wolf gets commented out.
 *   • It is a *negative* test only. It cannot tell you what the target actually is,
 *     so pointing it at a live Postgres cluster directory mounted at a neutral path
 *     (`/mnt/pgdata`) passes unchecked.
 *
 * This module replaces it with positive assertions: prove the target is a local,
 * embedded, PGlite-owned directory and nothing else, or refuse to run.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";

/** Thrown for every refusal, so callers can print one clear message. */
export class UnsafeDatabaseTarget extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeDatabaseTarget";
  }
}

/**
 * Path segments that unambiguously mean "this is production".
 *
 * Deliberately whole-segment and anchored, not `includes("prod")`: `production`,
 * `prod`, `live`, `prd`. A directory called `product-tools` or a user called
 * `prodriguez` is not a production database and must not be treated as one.
 */
const PRODUCTION_SEGMENTS = /^(prod|production|prd|live)$/i;

/** SQLite-style URIs PGlite accepts that are not a durable directory. */
const NON_DURABLE_SCHEMES = /^(memory|idb):\/\//i;

export type TargetKind = "filesystem" | "memory" | "idb";

export type ResolvedTarget = {
  kind: TargetKind;
  /** Absolute path for `filesystem`; the original string otherwise. */
  path: string;
};

/** Classify a `PGLITE_DATA_DIR` value without touching the filesystem. */
export function classifyTarget(raw: string): ResolvedTarget {
  const value = raw.trim();
  if (!value) throw new UnsafeDatabaseTarget("PGLITE_DATA_DIR is empty.");

  if (NON_DURABLE_SCHEMES.test(value)) {
    return { kind: value.toLowerCase().startsWith("memory") ? "memory" : "idb", path: value };
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    throw new UnsafeDatabaseTarget(
      `PGLITE_DATA_DIR looks like a URL (${value}). PGlite takes a directory, never a ` +
        `connection string. If you meant to reach a hosted Postgres, this script is the wrong ` +
        `tool: it has no network driver and will not write to a server.`,
    );
  }
  return { kind: "filesystem", path: resolve(value) };
}

/**
 * True when any path segment is exactly a production token.
 * Returns the offending segment so the error can name it.
 */
export function productionSegment(path: string): string | null {
  // Split on BOTH separators, never on `sep` alone: `sep` is the backslash on
  // Windows, so a path written with forward slashes — `C:/srv/prod/pgdata`,
  // exactly what an operator pastes into an env file — used to arrive as one
  // unsplit segment and slip past this guard. The check must see the same
  // segments on every platform.
  for (const segment of path.split(/[\\/]+/)) {
    if (PRODUCTION_SEGMENTS.test(segment)) return segment;
  }
  return null;
}

/**
 * A live Postgres cluster writes `postmaster.pid` whose **first line is the real
 * server PID**. PGlite also writes a `postmaster.pid`, but with a negative
 * placeholder (`-42`) because there is no server process.
 *
 * Returning a live PID therefore means "a real server is running on this
 * directory"; returning null covers both "no marker" and "embedded placeholder".
 */
export function liveServerPid(
  dir: string,
  probe?: Pick<NonNullable<GuardOptions["probe"]>, "exists" | "pidLine" | "isRunning">,
): number | null {
  const pidFile = `${dir}${sep}postmaster.pid`;

  const readLine =
    probe?.pidLine ??
    ((path: string) => {
      try {
        return readFileSync(path, "utf8").split("\n")[0]?.trim() ?? null;
      } catch {
        return null;
      }
    });

  const exists = probe?.exists ?? existsSync;
  if (!exists(pidFile) && !probe?.pidLine) return null;

  let firstLine = readLine(pidFile);
  if (firstLine === null) return null;
  firstLine = firstLine.trim();
  if (!firstLine) return null;

  const pid = Number.parseInt(firstLine, 10);
  // PGlite writes a negative placeholder (-42) because there is no server process.
  if (!Number.isFinite(pid) || pid <= 0) return null;

  if (probe?.isRunning) return probe.isRunning(pid) ? pid : null;

  try {
    process.kill(pid, 0);
    return pid; // signal 0 succeeded: the process exists and we may signal it
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // EPERM means it exists but belongs to another user — still a live server.
    return code === "EPERM" ? pid : null;
  }
}

/** Shape of a Postgres data directory, as written by initdb / PGlite. */
export function looksLikeDataDirectory(
  dir: string,
  exists: (path: string) => boolean = existsSync,
): boolean {
  return (
    exists(`${dir}${sep}PG_VERSION`) &&
    exists(`${dir}${sep}base`) &&
    exists(`${dir}${sep}global`)
  );
}

export type GuardOptions = {
  /** Environment to inspect. Defaults to `process.env`. */
  env?: NodeJS.ProcessEnv;
  /**
   * Filesystem probes, injectable so the rules can be tested without building a
   * database tree on disk. Every check below goes through this object; a guard that
   * half-consults the real filesystem cannot be tested, and an untested guard is one
   * that quietly stops working.
   */
  probe?: {
    exists?: (path: string) => boolean;
    isDirectory?: (path: string) => boolean;
    /** Reads the first line of a `postmaster.pid`, or null if there is none. */
    pidLine?: (dir: string) => string | null;
    /** Signal-0 liveness probe. Returns true when the pid is running. */
    isRunning?: (pid: number) => boolean;
  };
};

/**
 * Refuse unless the target is a local, embedded PGlite directory that is safe to
 * write to.
 *
 * Order matters: every check must fail loudly rather than proceed on an
 * assumption, and the message must say what the operator should do instead.
 */
export function assertSafePgliteTarget(raw: string | undefined, options: GuardOptions = {}): ResolvedTarget {
  const env = options.env ?? process.env;

  if (!raw || !raw.trim()) {
    throw new UnsafeDatabaseTarget(
      "PGLITE_DATA_DIR is required. This script only writes to an embedded PGlite directory.",
    );
  }

  const target = classifyTarget(raw);

  // A publishing run against a throwaway in-memory or browser store would appear to
  // succeed and leave nothing behind. Refuse rather than report a false success.
  if (target.kind !== "filesystem") {
    throw new UnsafeDatabaseTarget(
      `Refusing to publish into a "${target.kind}" store (${target.path}). ` +
        `Writes would not persist, so a successful run would be a lie. Point PGLITE_DATA_DIR ` +
        `at a real directory instead.`,
    );
  }

  const dir = target.path;

  const segment = productionSegment(dir);
  if (segment) {
    throw new UnsafeDatabaseTarget(
      `Refusing to run: "${segment}" in ${dir} is a production path segment. ` +
        `This script is for the demo/preview database only.`,
    );
  }

  /*
   * The decisive check. A PGlite directory and a live Postgres cluster directory
   * are both directories of Postgres files. The difference is that a cluster has a
   * server process holding its lock. If one is running here, this is somebody's
   * real database and PGlite must not open it.
   */
  const pid = liveServerPid(dir, options.probe);
  if (pid !== null) {
    throw new UnsafeDatabaseTarget(
      `Refusing to run: a live Postgres server (pid ${pid}) is running on ${dir}. ` +
        `That is a real database, not an embedded PGlite directory. Stop the server or choose ` +
        `a different PGLITE_DATA_DIR.`,
    );
  }

  // Positively identify PGlite before opening it, so a mistyped path cannot cause
  // PGlite to initialise a brand-new empty database and then "succeed".
  const exists = options.probe?.exists ?? existsSync;
  if (!exists(dir)) {
    throw new UnsafeDatabaseTarget(
      `Refusing to run: ${dir} does not exist. PGlite would create an empty database ` +
        `there and every write would land in a database with no schema, no users and no ` +
        `sermons. Create it with "npm run db:setup" and check the path.`,
    );
  }
  const isDirectory = options.probe?.isDirectory ?? ((path: string) => statSync(path).isDirectory());
  if (!isDirectory(dir)) {
    throw new UnsafeDatabaseTarget(`Refusing to run: ${dir} is not a directory.`);
  }
  if (!looksLikeDataDirectory(dir, exists)) {
    throw new UnsafeDatabaseTarget(
      `Refusing to run: ${dir} is not a Postgres data directory (no PG_VERSION, base/ and ` +
        `global/). Check PGLITE_DATA_DIR.`,
    );
  }

  /*
   * If a connection string is set, the operator may believe this script targets it.
   * It never does — there is no network driver here — so say so instead of silently
   * writing somewhere else and leaving them thinking production was updated.
   */
  const remote = ["DATABASE_URL", "POSTGRES_URL"]
    .filter((key) => (env[key] ?? "").trim().length > 0)
    .join(" and ");
  if (remote) {
    throw new UnsafeDatabaseTarget(
      `Refusing to run with ${remote} set. This script has no network driver and never ` +
        `connects to a hosted database — it would ignore that URL and write to the local ` +
        `PGlite directory instead, which is not what you asked for. Unset ${remote} for this ` +
        `command. To publish on a hosted database, use the admin screens.`,
    );
  }

  return { kind: "filesystem", path: dir };
}

/**
 * Confirm, from inside an open connection, that it really is embedded.
 *
 * `inet_server_addr()` returns NULL when there is no network server behind the
 * session — which is the case for PGlite and would not be for a remote Postgres.
 * This is the runtime counterpart to the path checks above: even if every path
 * check were fooled, a connection that has a server address is refused.
 */
export const EMBEDDED_PROOF_SQL =
  "SELECT inet_server_addr() IS NULL AS embedded, current_setting('server_version') AS version";

export type EmbeddedProofRow = { embedded: boolean; version: string };

/** Throws unless the query result proves the session is local and embedded. */
export function assertEmbeddedSession(row: EmbeddedProofRow | undefined, target: string): void {
  if (!row) {
    throw new UnsafeDatabaseTarget(`Refusing to write: could not verify the database at ${target}.`);
  }
  if (!row.embedded) {
    throw new UnsafeDatabaseTarget(
      `Refusing to write: ${target} answered over a network connection ` +
        `(inet_server_addr() was not NULL, server ${row.version}). This script must only write to ` +
        `an embedded PGlite database.`,
    );
  }
}
