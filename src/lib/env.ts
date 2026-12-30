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
import { previewContentMode } from "@/lib/preview-mode";

export type DbDriver = "postgres" | "pglite";

function readEnv(key: string): string | undefined {
  const value = process.env[key];
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Resolve the application runtime's Supabase pooler mode.
 *
 * Production runs in Vercel serverless functions, so it may opt into the shared
 * transaction pooler with DB_POOLER_MODE=transaction. Keep the DATABASE_URL
 * secret itself unchanged: this transforms only the well-known Supabase shared
 * pooler port, and refuses ambiguous or unrelated connection strings.
 *
 * The default is deliberately unchanged for local tools and migration scripts.
 */
export function resolveDatabasePoolerUrl(
  rawUrl: string,
  mode = readEnv("DB_POOLER_MODE"),
): string {
  const selected = mode?.trim().toLowerCase();
  if (!selected) return rawUrl;
  if (selected !== "transaction") {
    throw new Error(
      `Unsupported DB_POOLER_MODE="${selected}". The only supported explicit mode is "transaction".`,
    );
  }

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("DB_POOLER_MODE=transaction requires a valid Supabase connection URL.");
  }

  if (
    (url.protocol !== "postgres:" && url.protocol !== "postgresql:") ||
    !url.hostname.endsWith(".pooler.supabase.com")
  ) {
    throw new Error(
      "DB_POOLER_MODE=transaction requires a Supabase shared-pooler hostname; no connection was opened.",
    );
  }

  if (url.port === "6543") return rawUrl;
  if (url.port !== "5432") {
    throw new Error(
      `DB_POOLER_MODE=transaction expected shared session-pooler port 5432 or transaction port 6543; received "${url.port || "default"}".`,
    );
  }

  url.port = "6543";
  return url.toString();
}

export function databaseUrl(): string | undefined {
  const raw = readEnv("DATABASE_URL") ?? readEnv("POSTGRES_URL");
  return raw ? resolveDatabasePoolerUrl(raw) : undefined;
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
export function verifyDatabaseCertificate(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  if (deploymentEvidence(env) !== null && env.DB_SSL_NO_VERIFY?.trim() === "true") return true;
  return env.DB_SSL_NO_VERIFY?.trim() !== "true";
}

/**
 * An explicitly supplied CA certificate, as PEM, or `undefined`.
 *
 * Supabase signs its database certificates with a private CA
 * (`prod-ca-2021.crt`). Locally that file is trusted through
 * `NODE_EXTRA_CA_CERTS`, but a serverless runtime has no such file, so the
 * certificate is supplied as an environment variable instead.
 *
 * `NODE_EXTRA_CA_CERTS` cannot be used on Vercel: Node reads it once at process
 * start, before the platform's variables are necessarily in place. Passing the
 * CA directly to the TLS configuration is explicit, per-connection, and does not
 * depend on process start-up order.
 *
 * Accepts both a literal multiline PEM (which is what a dashboard editor
 * produces) and a single-line value with escaped `\n` sequences (which is what
 * `vercel env add` piped from a file produces). A PEM header may also be stored
 * with real newlines converted to the two characters `\` and `n`.
 *
 * The certificate is only ever *added* to the trust store for this connection.
 * It never disables verification: `rejectUnauthorized` stays true and hostname
 * verification is untouched.
 */
export function databaseCaCertificate(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | undefined {
  const raw = env.DB_SSL_CA?.trim();
  if (!raw) return undefined;

  /*
   * Un-escape only if the value contains no real newline at all. A literal PEM
   * always spans several lines, so a genuine multiline value is passed through
   * untouched and cannot be corrupted by a stray backslash elsewhere in it.
   */
  const pem = raw.includes("\n") ? raw : raw.replace(/\\n/g, "\n");
  if (!pem.includes("-----BEGIN CERTIFICATE-----")) {
    /*
     * Fail loudly rather than silently ignoring a misconfigured CA: ignoring it
     * would surface later as an unexplained certificate error, and an operator
     * would be tempted to reach for a verification bypass.
     */
    throw new Error(
      "DB_SSL_CA is set but does not contain a PEM certificate. Supply the full " +
        "contents of prod-ca-2021.crt, including the BEGIN/END lines.",
    );
  }
  return pem;
}

/**
 * SSL-related query parameters that must not appear in `DATABASE_URL`.
 *
 * Why this is rejected rather than merely overridden: `pg` builds its
 * connection parameters as
 *
 *     Object.assign({}, config, parse(config.connectionString))
 *
 * so **the connection string wins over the explicit `ssl` object we pass**. A
 * `sslmode`/`ssl` parameter in the URL therefore silently replaces our TLS
 * configuration — which is how a hardened setting can be undone by a string an
 * operator pastes into a dashboard. And `sslmode=no-verify` is worse than a
 * replacement: `pg` maps it to `{ rejectUnauthorized: false }`, i.e. TLS with
 * verification off.
 *
 * Rejecting loudly is better than overriding quietly: an operator who pastes a
 * connection string containing `sslmode=require` should learn that this
 * application owns TLS configuration, not be left guessing why their CA has no
 * effect.
 */
const REJECTED_SSL_PARAMS = [
  "sslmode",
  "ssl",
  "sslnegotiation",
  "sslrootcert",
  "sslkey",
  "sslcert",
] as const;

/** TLS settings are ours on any deployment, and always when a CA is supplied. */
export function tlsIsMandatory(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return deploymentEvidence(env) !== null || Boolean(env.DB_SSL_CA?.trim());
}

export class DatabaseTlsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatabaseTlsError";
  }
}

export type DatabaseTlsConfig = { rejectUnauthorized: boolean; ca?: string };

/**
 * The single validated TLS configuration for a Postgres connection.
 *
 * `src/lib/db/index.ts` and `scripts/db-preflight.ts` both call this, so the
 * preflight cannot pass against a TLS setup the application does not use.
 *
 * Rules, in order:
 *   1. SSL parameters in the connection string are rejected outright (see
 *      `REJECTED_SSL_PARAMS`), because `pg` would let them override this object.
 *   2. On a deployment — or whenever `DB_SSL_CA` is set, since that means a
 *      private CA is in play — TLS is mandatory and verification cannot be
 *      switched off. A URL that nevertheless names `sslmode=disable` (in any
 *      encoding) is refused; it can never reach `pg` as "no TLS".
 *   3. Locally, a developer may opt out of *verification* with
 *      `DB_SSL_NO_VERIFY=true` (a local container). There is no way to opt out of
 *      TLS itself: plaintext is refused everywhere, so a URL that reaches
 *      production cannot carry a downgrade.
 *
 * `rejectUnauthorized` is never false on a deployment: `verifyDatabaseCertificate()`
 * forces it true there, and this function refuses to return a disabled config.
 */
export function databaseTlsConfig(
  url: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): DatabaseTlsConfig {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new DatabaseTlsError(
      "DATABASE_URL is not a valid URL. Supply a postgresql:// connection string.",
    );
  }

  const mandatory = tlsIsMandatory(env);

  const offending = [...parsed.searchParams.keys()].filter((key) =>
    (REJECTED_SSL_PARAMS as readonly string[]).includes(key.toLowerCase()),
  );
  if (offending.length > 0) {
    const disableRequested = offending.some((key) => {
      const value = (parsed.searchParams.get(key) ?? "").toLowerCase();
      return value === "disable" || value === "false" || value === "0" || value === "no-verify";
    });

    if (mandatory && disableRequested) {
      throw new DatabaseTlsError(
        `Refusing to start: DATABASE_URL requests an insecure TLS setting ` +
          `(${offending.map((k) => `${k}=${parsed.searchParams.get(k)}`).join(", ")}). ` +
          "This application controls TLS itself. Remove all sslmode/ssl parameters from the " +
          "connection string. To trust Supabase's private CA, set DB_SSL_CA to the PEM " +
          "certificate — that is the supported CA configuration. Certificate verification " +
          "cannot be disabled on a deployment.",
      );
    }

    throw new DatabaseTlsError(
      `Refusing to start: DATABASE_URL contains SSL settings ` +
        `(${offending.join(", ")}) that would override the application's TLS configuration. ` +
        "Remove them. To trust a private CA, set DB_SSL_CA to the PEM certificate instead of " +
        "using sslrootcert. Certificate verification is on by default; a local container may " +
        "opt out with DB_SSL_NO_VERIFY=true.",
    );
  }

  if (mandatory) {
    // TLS cannot be off here: the URL carries no sslmode to ask for it.
    const config: { rejectUnauthorized: boolean; ca?: string } = {
      rejectUnauthorized: verifyDatabaseCertificate(env),
    };
    const ca = databaseCaCertificate(env);
    if (ca) config.ca = ca;
    return config;
  }

  /*
   * Local, no CA. TLS is still used — the only local relaxation is the
   * documented DB_SSL_NO_VERIFY opt-out. There is deliberately no way to select
   * plaintext: `sslmode=disable` is rejected above for every environment, because
   * a URL that reaches production could then carry it there too.
   */
  const config: { rejectUnauthorized: boolean; ca?: string } = {
    rejectUnauthorized: verifyDatabaseCertificate(env),
  };
  const ca = databaseCaCertificate(env);
  if (ca) config.ca = ca;
  return config;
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
  /*
   * Registration writes to the database. A Preview deployment has none, so the
   * form could only ever fail on submit. Offer it nowhere rather than offering
   * it and refusing. See `src/lib/preview-mode.ts`.
   */
  if (previewContentMode()) return false;
  return envFlag("REGISTRATIONS_OPEN", true);
}
