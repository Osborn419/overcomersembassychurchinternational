/**
 * The rules a production connection must satisfy, in one place so no call site can
 * forget one of them.
 *
 * Every production query and the dump itself go through `productionEnvironment()`, which
 * pins `PGSSLMODE=verify-full` and `PGSSLROOTCERT` to the Supabase Root certificate. A
 * URL is refused before a socket is opened if it would not be verified.
 */

export const SESSION_POOLER_PORT = "5432";

export type ProductionUrlCheck =
  | { ok: true; host: string; user: string; database: string }
  | { ok: false; reason: string };

/** Refuses anything that would not be an authenticated TLS session to the pooler. */
export function assertProductionUrl(rawUrl: string | undefined): ProductionUrlCheck {
  if (!rawUrl || rawUrl.trim() === "") return { ok: false, reason: "the database URL is not set" };

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "the database URL is not a valid URL" };
  }

  const sslmode = parsed.searchParams.get("sslmode");
  if (sslmode !== "verify-full") {
    return { ok: false, reason: `sslmode must be verify-full (found ${sslmode ?? "none"}); TLS is never downgraded` };
  }
  if (parsed.port === "6543") {
    return { ok: false, reason: "port 6543 is the transaction pooler and cannot stream a dump; use the session pooler on 5432" };
  }
  if (parsed.port !== SESSION_POOLER_PORT) {
    return { ok: false, reason: `the connection must use the session pooler on port ${SESSION_POOLER_PORT}` };
  }
  if (!/pooler\.supabase\.com$/.test(parsed.hostname)) {
    return { ok: false, reason: `the host must be the Supabase pooler (found ${parsed.hostname})` };
  }
  if (!parsed.password) {
    return { ok: false, reason: "the connection string carries no password; the runner cannot prompt" };
  }

  return {
    ok: true,
    host: parsed.hostname,
    user: decodeURIComponent(parsed.username),
    database: parsed.pathname.replace(/^\//, "") || "postgres",
  };
}

/** libpq variables for a production connection. Never used for a local restore. */
export function productionEnvironment(caPath: string): Record<string, string> {
  return {
    PGSSLMODE: "verify-full",
    PGSSLROOTCERT: caPath,
    PGCONNECT_TIMEOUT: "20",
    PGOPTIONS: "",
    PGSERVICEFILE: "",
    PGSERVICE: "",
  };
}

/** The local restore target is the opposite: loopback, no TLS, no production password. */
export function localEnvironment(): Record<string, string> {
  return {
    PGSSLMODE: "disable",
    PGSSLROOTCERT: "",
    PGPASSWORD: "",
    PGOPTIONS: "",
    PGSERVICEFILE: "",
    NODE_ENV: process.env.NODE_ENV ?? "production",
  };
}

/** `owner/repo`, or a refusal. There is deliberately no fallback to GITHUB_REPOSITORY. */
export function resolveReleaseRepo(target: string | undefined): { ok: true; repo: string } | { ok: false; reason: string } {
  const value = (target ?? "").trim();
  if (value === "") {
    return { ok: false, reason: "BACKUP_TARGET must name the dedicated private backup repository (owner/repo); it is never inferred" };
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/.test(value)) {
    return { ok: false, reason: `BACKUP_TARGET must look like owner/repo (found "${value}")` };
  }
  return { ok: true, repo: value };
}

/** A destination must be private, or the archive does not leave the runner. */
export function isPrivateRepository(metadata: { private?: unknown }): boolean {
  return metadata?.private === true;
}
