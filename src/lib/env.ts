/**
 * Environment resolution.
 *
 * The platform runs on Postgres. Two drivers are supported:
 *   1. `DATABASE_URL` — a standard Postgres/Supabase connection string (production).
 *   2. PGlite — an embedded, file-backed Postgres used for local development and
 *      previews so the product works end-to-end with zero infrastructure.
 *
 * Never commit secrets: `.env.local` is git-ignored. Supabase keys can be pulled
 * from the configured connector with `npm run env:supabase`.
 */

export type DbDriver = "postgres" | "pglite";

function readEnv(key: string): string | undefined {
  const value = process.env[key];
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function databaseUrl(): string | undefined {
  return readEnv("DATABASE_URL") ?? readEnv("POSTGRES_URL");
}

export function dbDriver(): DbDriver {
  const explicit = readEnv("DB_DRIVER");
  if (explicit === "postgres" || explicit === "pglite") return explicit;
  return databaseUrl() ? "postgres" : "pglite";
}

export function pgliteDataDir(): string {
  return readEnv("PGLITE_DATA_DIR") ?? "data/pglite";
}

/**
 * Whether the Postgres connection must verify the server certificate.
 *
 * Defaults to TRUE. Weakening it used to be the silent default
 * (`rejectUnauthorized: false`), which makes an encrypted connection resist
 * passive eavesdropping but not active interception. The single acceptable way
 * to opt out is an explicit `DB_SSL_NO_VERIFY=true` for a local container.
 */
/** Environment variables a hosting platform sets for us. */
const HOSTING_PLATFORM_VARS = [
  "VERCEL",
  "VERCEL_URL",
  "VERCEL_ENV",
  "VERCEL_PROJECT_PRODUCTION_URL",
  "NETLIFY",
  "AWS_LAMBDA_FUNCTION_NAME",
  "AWS_EXECUTION_ENV",
  "K_SERVICE",
  "KUBERNETES_SERVICE_HOST",
  "DYNO",
  "RENDER",
  "FLY_APP_NAME",
  "CF_PAGES",
  "GOOGLE_CLOUD_PROJECT",
] as const;

/**
 * The only hostnames that count as loopback.
 *
 * `URL` lower-cases and IDNA-normalises `hostname`, so a case variant cannot
 * slip through. `0.0.0.0` is deliberately absent: it is the unspecified address,
 * not a loopback address, and a URL naming it does not identify this machine.
 * IPv4-mapped IPv6 (`[::ffff:127.0.0.1]`) normalises to `[::ffff:7f00:1]`, which
 * also misses — fail closed.
 */
const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Whether a site URL is an explicitly local origin.
 *
 * Parsed with the WHATWG `URL` parser rather than matched with a pattern, so
 * lookalikes such as `localhost.attacker.example` or `127.0.0.1.nip.io` cannot
 * pass: those produce a *different* hostname, and only an exact match is
 * accepted. Rejected outright:
 *
 *   - anything that does not parse as a URL,
 *   - any scheme other than http/https,
 *   - credentials in the URL (`http://user:pass@localhost`),
 *   - invalid or out-of-range ports (the parser throws; we fail closed),
 *   - `0.0.0.0`, private LAN addresses, and every non-loopback hostname.
 *
 * The database policy uses this as an *affirmative* local signal, and
 * `deploymentEvidence()` uses its inverse to decide whether a site URL points at
 * a public origin, so the two can never disagree about what "local" means.
 */
export function isLoopbackSiteUrl(value: string | undefined): boolean {
  const site = value?.trim();
  if (!site) return false;

  let url: URL;
  try {
    url = new URL(site);
  } catch {
    // Malformed, or an invalid/out-of-range port — the parser rejects both.
    return false;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username !== "" || url.password !== "") return false;

  return LOOPBACK_HOSTNAMES.has(url.hostname);
}

/**
 * Evidence that this process is a real deployment rather than a local run.
 *
 * Returns a human-readable reason, or `null` when nothing suggests hosting.
 * Shared by the database-driver policy and the TLS policy so the two can never
 * disagree about what counts as production.
 */
export function deploymentEvidence(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  for (const key of HOSTING_PLATFORM_VARS) {
    if (env[key]) return `the hosting platform sets ${key}`;
  }
  if (env.OECI_PUBLIC_PHOTOGRAPHS === "1") {
    return "OECI_PUBLIC_PHOTOGRAPHS=1 marks a public deployment";
  }
  const site = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (site && !isLoopbackSiteUrl(site)) {
    return "NEXT_PUBLIC_SITE_URL points at a public origin";
  }
  return null;
}

/** True when this process is a real deployment. */
export function isDeployment(): boolean {
  return deploymentEvidence() !== null;
}

/**
 * Whether the Postgres connection must verify the server certificate.
 *
 * Defaults to TRUE. Weakening it used to be the silent default
 * (`rejectUnauthorized: false`), which makes an encrypted connection resist
 * passive eavesdropping but not active interception. The single acceptable way
 * to opt out is an explicit `DB_SSL_NO_VERIFY=true` for a local container.
 *
 * The opt-out is refused outright on a deployment. A production connection that
 * cannot verify its certificate must fail loudly rather than quietly become
 * interceptable — a wrong CA bundle is a configuration error, not a reason to
 * stop checking. This returns `true` on a deployment no matter what the
 * environment says; `tlsPolicyRefusal()` explains the override for logging.
 */
export function verifyDatabaseCertificate(): boolean {
  if (isDeployment() && readEnv("DB_SSL_NO_VERIFY") === "true") return true;
  return readEnv("DB_SSL_NO_VERIFY") !== "true";
}

/**
 * Explains why a requested TLS opt-out was ignored, or `null` when none was
 * requested or it was honoured (local container).
 */
export function tlsPolicyRefusal(): string | null {
  if (readEnv("DB_SSL_NO_VERIFY") !== "true") return null;
  const evidence = deploymentEvidence();
  if (!evidence) return null;
  return (
    `DB_SSL_NO_VERIFY=true was ignored because ${evidence}. ` +
    "Certificate verification is mandatory on a deployment."
  );
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/** Base URL used for absolute links (metadata, QR codes, emails, sitemap). */
export function siteUrl(): string {
  const explicit = readEnv("NEXT_PUBLIC_SITE_URL");
  if (explicit) return explicit.replace(/\/$/, "");
  const vercel = readEnv("VERCEL_PROJECT_PRODUCTION_URL") ?? readEnv("VERCEL_URL");
  if (vercel) return `https://${vercel.replace(/\/$/, "")}`;
  return `http://localhost:${readEnv("PORT") ?? "3000"}`;
}

/** Session lifetime (seconds). Members stay signed in for 14 days. */
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;

export function envFlag(key: string, fallback = false): boolean {
  const raw = readEnv(key);
  if (raw === undefined) return fallback;
  return ["1", "true", "yes", "on"].includes(raw.toLowerCase());
}

/** Migrations run automatically unless explicitly disabled. */
export function autoMigrate(): boolean {
  return envFlag("DB_AUTO_MIGRATE", true);
}

/** Set to false in production to block all public registrations if required. */
export function registrationsOpen(): boolean {
  return envFlag("REGISTRATIONS_OPEN", true);
}
