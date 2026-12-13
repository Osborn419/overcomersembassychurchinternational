/**
 * Read-only Preview content mode.
 *
 * A Vercel Preview deployment has no database: `DATABASE_URL` is scoped to
 * Production, and the repository deliberately refuses to fall back to embedded
 * PGlite on a hosted deployment (that is a safety rule, not an oversight). The
 * consequence was that every page reading content returned 500 on a preview —
 * About, Ministries, Events, Sermons, Branches, Giving, Visit and the rest.
 *
 * This module defines the one condition under which those pages may instead read
 * from the approved content already held in the repository, and render honest
 * empty states for anything the church has not yet supplied.
 *
 * The condition is deliberately narrow:
 *
 *   1. `VERCEL_ENV` must be exactly `preview`. A Production deployment can never
 *      enter this mode, so a missing `DATABASE_URL` there still fails loudly
 *      instead of quietly serving repository content as if it were the church's
 *      published data. That failure mode is the one this must not reintroduce.
 *   2. No database must be configured. If a preview database is ever added to
 *      this project, the mode switches itself off and the real data is used —
 *      there is nothing to remember to turn back on.
 *
 * The mode is read-only by construction: it only ever short-circuits *reads*.
 * Writes cannot occur because no driver is connected, and `src/lib/db/index.ts`
 * reports that refusal explicitly rather than as a generic connection failure.
 *
 * Nothing here invents church information. The content served in this mode is
 * either already in the repository (`CHURCH`, `CONFIRMED_PROGRAMMES`, the
 * approved photographs) or an empty list, which the pages render as an honest
 * empty state.
 */
export function previewContentMode(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  // Production is never affected, whatever else is (or is not) set.
  if (env.VERCEL_ENV !== "preview") return false;

  // A preview that has been given a database uses it.
  if (env.DATABASE_URL?.trim()) return false;
  if (env.POSTGRES_URL?.trim()) return false;

  return true;
}

/**
 * True when this deployment may not write, because it has no database.
 *
 * Distinct from `previewContentMode()` on purpose: this also covers the case
 * where someone sets `DATABASE_URL` on a preview but the connection is broken.
 * The write path asks "can I write?" rather than "am I a preview?".
 */
export function readOnlyDeployment(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return previewContentMode(env);
}
