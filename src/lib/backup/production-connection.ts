import { X509Certificate } from "node:crypto";

/**
 * The rules a production connection must satisfy, in one place so no call site can
 * forget one of them.
 *
 * Every production query and the dump itself go through `productionEnvironment()`, which
 * pins `PGSSLMODE=verify-full` and `PGSSLROOTCERT` to the Supabase Root certificate. A
 * URL is refused before a socket is opened if it would not be verified.
 */

export const SESSION_POOLER_PORT = "5432";

export type RootCertificateInput =
  | { ok: true; pem: string }
  | { ok: false; reason: string };

/**
 * Accept the Supabase Root CA as a complete PEM file, a PEM string with literal
 * \\n line separators, or the base64 certificate body. The caller still validates
 * the result with OpenSSL before allowing libpq to connect.
 */
export function normalizeSupabaseRootCertificate(raw: string | undefined): RootCertificateInput {
  if (!raw || raw.trim() === "") {
    return { ok: false, reason: "BACKUP_SSL_CA is empty. Add the Supabase Root CA certificate to the production-backup environment." };
  }

  const text = raw
    .trim()
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\n")
    .replace(/\\r\n/g, "\n")
    .replace(/\\r/g, "\n")
    .replace(/\r\n?/g, "\n")
    .trim();

  const begin = "-----BEGIN CERTIFICATE-----";
  const end = "-----END CERTIFICATE-----";

  const isCertificate = (value: string | Buffer): boolean => {
    try {
      // X509Certificate accepts both PEM text and DER bytes. This prevents arbitrary
      // words that happen to use the Base64 alphabet from being promoted to a PEM CA.
      new X509Certificate(value);
      return true;
    } catch {
      return false;
    }
  };

  if (text.startsWith(begin) && text.includes(end)) {
    if (!isCertificate(text)) {
      return { ok: false, reason: "BACKUP_SSL_CA contains PEM markers but is not a valid X.509 certificate." };
    }
    return { ok: true, pem: text + "\n" };
  }

  const compact = text.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) {
    return {
      ok: false,
      reason: "BACKUP_SSL_CA is not PEM or base64 certificate text. Use the complete Supabase prod-ca-2021.crt contents, including its BEGIN/END CERTIFICATE lines.",
    };
  }

  const padded = compact + "=".repeat((4 - (compact.length % 4)) % 4);
  const decodedBytes = Buffer.from(padded, "base64");
  const decodedText = decodedBytes.toString("utf8").trim();
  if (decodedText.startsWith(begin) && decodedText.includes(end)) {
    if (!isCertificate(decodedText)) {
      return { ok: false, reason: "BACKUP_SSL_CA decodes to PEM markers but not a valid X.509 certificate." };
    }
    return { ok: true, pem: decodedText + "\n" };
  }

  if (!isCertificate(decodedBytes)) {
    return {
      ok: false,
      reason: "BACKUP_SSL_CA is valid-looking base64 but does not decode to an X.509 certificate.",
    };
  }

  const lines = compact.match(/.{1,64}/g) ?? [];
  return { ok: true, pem: [begin, ...lines, end, ""].join("\n") };
}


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
  // Do not set PGSERVICE or PGSERVICEFILE to empty strings. libpq treats an empty
  // PGSERVICEFILE as a literal path and aborts with: service file "" not found.
  // Leaving both unset makes the explicit connection URL authoritative.
  return {
    PGSSLMODE: "verify-full",
    PGSSLROOTCERT: caPath,
    PGCONNECT_TIMEOUT: "20",
    PGOPTIONS: "",
  };
}

/** The local restore target is the opposite: loopback, no TLS, no production password. */
export function localEnvironment(): Record<string, string> {
  return {
    PGSSLMODE: "disable",
    PGSSLROOTCERT: "",
    PGPASSWORD: "",
    PGOPTIONS: "",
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

/** The only production project this tooling may touch. */
export const OECI_PROJECT_REF = "afgjvlxvcxezjbodyumo";

export type IdentityCheck = { ok: true; projectRef: string } | { ok: false; reason: string };

/**
 * A connection to *a* Supabase project is not a connection to *this* church's project.
 * The project ref, the pooler username and the database name are all pinned, so a URL
 * copied from another project cannot be dumped into this archive by mistake.
 */
export function assertOeciProject(rawUrl: string, expectedRef: string = OECI_PROJECT_REF): IdentityCheck {
  const base = assertProductionUrl(rawUrl);
  if (!base.ok) return { ok: false, reason: base.reason };

  if (base.user !== `postgres.${expectedRef}`) {
    return {
      ok: false,
      reason: `the pooler user must be postgres.${expectedRef} for this project (found ${base.user})`,
    };
  }
  if (base.database !== "postgres") {
    return { ok: false, reason: `the database must be postgres (found ${base.database})` };
  }
  if (!/^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(base.host)) {
    return { ok: false, reason: `the host is not a Supabase session pooler endpoint (found ${base.host})` };
  }
  return { ok: true, projectRef: expectedRef };
}

/**
 * The ledger is identity too: the wrong schema history is the wrong database.
 *
 * Only two states are recognised — the nine migrations production has today, and the
 * nineteen it will have after the pending release: the same nine plus 010, 012, 013,
 * 014, 015, 016, 017, 018, 019 and 020. Anything else, including a partially applied release,
 * is refused unless a state is deliberately added here and reviewed.
 *
 * The second state must stay identical to the nine baseline migrations plus
 * `RELEASE_MIGRATIONS` in `src/lib/db/release-check.ts`; a test in
 * `controls.test.ts` asserts exactly that, because the two lists drifted apart once
 * already and the backup would have refused to run on a correctly released database.
 */
export const KNOWN_LEDGER_STATES: string[][] = [
  /* Production today: 002-009 plus 011. */
  [
    "002_core",
    "003_engagement",
    "004_addenda",
    "005_content_integrity",
    "006_prayer_privacy",
    "007_owner_recovery",
    "008_event_media",
    "009_media_upload_sessions",
    "011_programme_confirmation",
  ],
  /*
   * After the pending release: the same nine plus 010, 012, 013, 014, 015, 016,
   * 017, 018, 019 and 020. 017 is additive — one `NOT NULL DEFAULT 0` column on
   * `announcements` plus its CHECK — so it creates no table and nothing else here changes.
   * 018 adds the payments/Google-auth tables with their own RLS and role revocation.
   */
  [
    "002_core",
    "003_engagement",
    "004_addenda",
    "005_content_integrity",
    "006_prayer_privacy",
    "007_owner_recovery",
    "008_event_media",
    "009_media_upload_sessions",
    "010_message_delivery",
    "011_programme_confirmation",
    "012_church_operations",
    "013_pastor_biography",
    "014_client_role_lockdown",
    "015_programme_promotion_audio",
    "016_academy_ai_and_best_scores",
    "017_announcement_revision",
    "018_payments_google_auth_password_reset",
    "019_service_and_visitor_integration",
    "020_media_promotions",
  ],
];

export type LedgerCheck = { ok: true; state: string } | { ok: false; reason: string };

export function assertLedgerState(names: string[]): LedgerCheck {
  const applied = [...names].map((name) => name.trim()).filter(Boolean).sort();
  if (applied.length === 0) return { ok: false, reason: "the migration ledger is empty; this is not the OECI database" };

  for (const state of KNOWN_LEDGER_STATES) {
    const expected = [...state].sort();
    if (applied.length !== expected.length) continue;
    if (applied.every((name, index) => name === expected[index])) {
      return { ok: true, state: `${expected.length} migrations` };
    }
  }

  const known = new Set(KNOWN_LEDGER_STATES.flat());
  const unexpected = applied.filter((name) => !known.has(name));
  const nearest = KNOWN_LEDGER_STATES
    .map((state) => ({ state, missing: state.filter((name) => !applied.includes(name)) }))
    .sort((a, b) => a.missing.length - b.missing.length)[0];

  const parts = [
    `${applied.length} migrations applied, which is not a recognised state`,
    nearest.missing.length ? `missing from the nearest recognised state: ${nearest.missing.join(", ")}` : "",
    unexpected.length ? `not part of this application: ${unexpected.join(", ")}` : "",
  ].filter(Boolean);
  return { ok: false, reason: parts.join("; ") };
}
