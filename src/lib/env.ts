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
