/**
 * Connection-identity verification for the production migration runner.
 *
 * Why this module exists
 * ----------------------
 * An earlier version of `scripts/migrate-supabase.ps1` required PostgreSQL's
 * `current_user` to contain the Supabase project reference:
 *
 *     if ($dbIdentity.usr -notlike "*$ExpectedProjectRef*") { fail }
 *
 * That was wrong, and it would have aborted a correct connection. Supabase's
 * shared pooler encodes the project in the *login user* so it can route the
 * connection (`postgres.afgjvlxvcxezjbodyumo`), but PostgreSQL reports
 * `current_user` as the database role behind that pooler — normally plain
 * `postgres`. Verified against a real PostgreSQL-compatible engine:
 *
 *     current_user = "postgres"
 *
 * So there are two distinct identities, and conflating them is the bug:
 *
 *   1. ROUTING identity — from the connection string (user, host, port, db).
 *      This is what selects the Supabase project. Checked offline, exactly.
 *   2. CONNECTION identity — from the server (current_user, current_database,
 *      server version). This describes the session we actually got.
 *
 * `current_user` must NEVER be treated as proof of the project. It is a session
 * fact; the project is established by the host and login user, and confirmed
 * separately when a project reference can be derived from the host.
 */

/** SSL query parameters that must never appear in `DATABASE_URL`. */
export const FORBIDDEN_URL_SSL_PARAMS = [
  "sslmode",
  "ssl",
  "sslnegotiation",
  "sslrootcert",
  "sslkey",
  "sslcert",
] as const;

export type ExpectedConnection = {
  /** Full login user, e.g. `postgres.afgjvlxvcxezjbodyumo`. */
  user: string;
  /** Pooler host, e.g. `aws-0-eu-west-1.pooler.supabase.com`. */
  host: string;
  /** Port as a number; 0 means "not specified". */
  port: number;
  /** Database name, e.g. `postgres`. */
  database: string;
  /** Supabase project ref this connection must route to. */
  projectRef: string;
};

export type RoutingIdentity = {
  user: string;
  host: string;
  port: number;
  database: string;
  /** The project ref named by the login user, if it names one at all. */
  userProjectRef: string | null;
  /** The project ref derivable from the host (`db.<ref>.supabase.co`), if any. */
  hostProjectRef: string | null;
};

export type VerificationCheck = {
  name: string;
  ok: boolean;
  detail: string;
};

export type RoutingVerification = {
  ok: boolean;
  checks: VerificationCheck[];
  identity: RoutingIdentity | null;
};

/**
 * Extract a Supabase project ref from a login user.
 *
 * The shared pooler names users `<role>.<project-ref>`; a direct connection uses
 * a plain role. Returns the ref only when it looks like a Supabase ref
 * (20 lowercase alphanumerics), so a normal role never masquerades as one.
 */
export function projectRefFromUser(user: string): string | null {
  const parts = user.split(".");
  if (parts.length < 2) return null;
  const ref = parts[parts.length - 1];
  return /^[a-z0-9]{20}$/.test(ref) ? ref : null;
}

/**
 * Extract a Supabase project ref from a host, for direct (non-pooler)
 * connections of the form `db.<project-ref>.supabase.co`.
 */
export function projectRefFromHost(host: string): string | null {
  const match = /^db\.([a-z0-9]{20})\.supabase\.(?:co|net)$/i.exec(host);
  return match ? match[1].toLowerCase() : null;
}

function lower(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Verify the ROUTING identity: the exact user, host, port and database the
 * connection string targets.
 *
 * This — not `current_user` — is what establishes which Supabase project is
 * being addressed, because the pooler routes on the host and the project ref
 * embedded in the login user.
 *
 * `expected.port` of 0 accepts any explicit port but rejects a missing one.
 */
export function verifyRouting(
  connectionString: string,
  expected: ExpectedConnection,
): RoutingVerification {
  const checks: VerificationCheck[] = [];
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });

  let parsed: URL | null = null;
  try {
    parsed = new URL(connectionString);
  } catch {
    add("connection string", false, "not a valid URL");
    return { ok: false, checks, identity: null };
  }

  /* -------------------------------------------------- forbidden SSL params */
  const params = [...parsed.searchParams.keys()].map(lower);
  const forbidden = params.filter((key) =>
    (FORBIDDEN_URL_SSL_PARAMS as readonly string[]).includes(key),
  );
  add(
    "no ssl parameters in the URL",
    forbidden.length === 0,
    forbidden.length === 0
      ? "none present; TLS is controlled by the application"
      : `found ${forbidden.join(", ")} — these would override the CA`,
  );

  /* ------------------------------------------------------------- protocol */
  const protocolOk = /^postgres(ql)?:$/.test(parsed.protocol);
  add("protocol", protocolOk, parsed.protocol.replace(":", ""));

  /* --------------------------------------------------------------- user */
  const user = decodeURIComponent(parsed.username);
  const userOk = user === expected.user;
  add("user", userOk, userOk ? user : `expected ${expected.user}, got ${user || "(empty)"}`);

  /* --------------------------------------------------------------- host */
  const host = parsed.hostname;
  const hostOk = lower(host) === lower(expected.host);
  add("host", hostOk, hostOk ? host : `expected ${expected.host}, got ${host || "(empty)"}`);

  /* --------------------------------------------------------------- port */
  const port = parsed.port === "" ? 0 : Number(parsed.port);
  const portOk = expected.port === 0 ? port > 0 : port === expected.port;
  add(
    "port",
    portOk,
    portOk ? String(port) : `expected ${expected.port}, got ${port || "(default)"}`,
  );

  /* ----------------------------------------------------------- database */
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  const dbOk = database === expected.database;
  add(
    "database",
    dbOk,
    dbOk ? database : `expected ${expected.database}, got ${database || "(empty)"}`,
  );

  /* --------------------------------------------- project routing (user) */
  const userProjectRef = projectRefFromUser(user);
  const userRefOk = userProjectRef === expected.projectRef;
  add(
    "project ref in login user",
    userRefOk,
    userProjectRef
      ? userRefOk
        ? `${userProjectRef} (pooler routes this connection to the project)`
        : `expected ${expected.projectRef}, login user names ${userProjectRef}`
      : `no project ref in "${user}" — a direct connection cannot route via pooler`,
  );

  const hostProjectRef = projectRefFromHost(host);
  if (hostProjectRef !== null) {
    const hostRefOk = hostProjectRef === expected.projectRef;
    add(
      "project ref in host",
      hostRefOk,
      hostRefOk ? hostProjectRef : `expected ${expected.projectRef}, host names ${hostProjectRef}`,
    );
  }

  return {
    ok: checks.every((check) => check.ok),
    checks,
    identity: { user, host, port, database, userProjectRef, hostProjectRef },
  };
}

/** What the server reports about the session we actually obtained. */
export type ServerIdentity = {
  currentUser: string;
  currentDatabase: string;
  serverVersion: string;
  /** IP the server sees, when the pooler exposes it. Often null. */
  serverAddress?: string | null;
};

export type ExpectedServerIdentity = {
  /**
   * The database role `current_user` should report. For a Supabase shared
   * pooler this is `postgres` — NOT the pooler login name.
   */
  currentUser: string;
  /** `current_database()` should equal the database in the connection string. */
  currentDatabase: string;
};

function firstString(row: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return "";
}

/**
 * Normalise the raw row returned by the identity query.
 *
 * Kept separate from verification so the labelling cannot accidentally imply
 * that the server confirms the project.
 */
export function readServerIdentity(row: Record<string, unknown> | undefined): ServerIdentity {
  const source = row ?? {};
  return {
    currentUser: firstString(source, "current_user", "currentUser", "usr"),
    currentDatabase: firstString(source, "current_database", "currentDatabase", "db"),
    serverVersion: firstString(source, "server_version", "serverVersion", "version"),
    serverAddress: firstString(source, "server_addr", "serverAddress", "addr") || null,
  };
}

/**
 * Verify the CONNECTION identity reported by the server.
 *
 * This deliberately does NOT check the project ref: `current_user` is a
 * database role and cannot identify a Supabase project. The project is
 * established by `verifyRouting()` from the connection string. Treating this
 * check as project proof is precisely the error this module exists to prevent.
 */
export function verifyServerIdentity(
  identity: ServerIdentity,
  expected: ExpectedServerIdentity,
): VerificationCheck[] {
  const checks: VerificationCheck[] = [];
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });

  const userOk = identity.currentUser === expected.currentUser;
  add(
    "current_user",
    userOk,
    userOk
      ? `${identity.currentUser} (database role; this is expected behind the shared pooler)`
      : `expected ${expected.currentUser}, server reports ${identity.currentUser || "(empty)"}`,
  );

  const dbOk = identity.currentDatabase === expected.currentDatabase;
  add(
    "current_database",
    dbOk,
    dbOk
      ? identity.currentDatabase
      : `expected ${expected.currentDatabase}, server reports ${identity.currentDatabase || "(empty)"}`,
  );

  const versionOk = identity.serverVersion.trim().length > 0;
  add(
    "server version",
    versionOk,
    versionOk ? identity.serverVersion : "server did not report a version",
  );

  return checks;
}

/**
 * The SQL the runner executes to describe the session.
 *
 * Read-only. `server_addr` is exposed by some poolers and not others, so it is
 * selected defensively and tolerated when absent.
 */
export const IDENTITY_QUERY =
  "SELECT current_database() AS current_database, " +
  "current_user AS current_user, " +
  "version() AS server_version";

/** Server version label, trimmed of the build details for display. */
export function serverVersionLabel(version: string): string {
  const match = /^PostgreSQL\s+([0-9]+(?:\.[0-9]+)*)/i.exec(version.trim());
  if (match) return `PostgreSQL ${match[1]}`;
  return version.trim() || "unknown";
}
