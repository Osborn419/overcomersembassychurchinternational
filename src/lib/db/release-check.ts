/**
 * Release checks for the pending production migrations.
 *
 * The migrations in `MIGRATIONS` are applied as one ordered set. Five of them have
 * never been applied to production: `010_message_delivery`, `012_church_operations`,
 * `013_pastor_biography`, `014_client_role_lockdown` and `016_academy_ai_and_best_scores`.
 * (Number `015` is reserved for PR #30's `015_programme_promotion_audio`, which joins
 * the combined tree without renumbering.)
 * Before they are applied, the database has to be inspected for anything that would make
 * a migration fail halfway — a constraint that already exists, a row that would violate a
 * new NOT NULL, a role that `014` revokes from but which does not exist.
 *
 * Everything here is read-only. The function takes a `query` function rather than a
 * driver, so the checks can be exercised against an in-memory database in tests and
 * against the real driver in `scripts/db-release-check.ts`.
 */
import { MIGRATIONS } from "./schema";

export type ReleaseQuery = <T extends Record<string, unknown>>(
  sql: string,
  params?: unknown[],
) => Promise<T[]>;

export type ReleaseFinding = {
  code: string;
  severity: "blocker" | "warning" | "info";
  message: string;
};

export type ReleaseReport = {
  ledger: string[];
  pending: string[];
  expectedPending: string[];
  tables: number;
  databaseBytes: number | null;
  roles: string[];
  exposedTables: number;
  rlsTables: number;
  findings: ReleaseFinding[];
  verdict: "GO" | "NO-GO";
};

/** The migrations this release applies, in the order the runner applies them. */
export const RELEASE_MIGRATIONS = [
  "010_message_delivery",
  "012_church_operations",
  "013_pastor_biography",
  "014_client_role_lockdown",
  "015_programme_promotion_audio",
  "016_academy_ai_and_best_scores",
];

/** Production's ledger before the release (read-only, verified). */
export const PRODUCTION_LEDGER = [
  "002_core",
  "003_engagement",
  "004_addenda",
  "005_content_integrity",
  "006_prayer_privacy",
  "007_owner_recovery",
  "008_event_media",
  "009_media_upload_sessions",
  "011_programme_confirmation",
];

const TESTIMONY_STATUSES = ["submitted", "approved", "published", "private", "rejected"];

const known = new Set(MIGRATIONS.map((migration) => migration.name));

export async function releaseCheck(query: ReleaseQuery): Promise<ReleaseReport> {
  const findings: ReleaseFinding[] = [];

  const ledgerRows = await query<{ name: string }>(
    "SELECT name FROM public.schema_migrations ORDER BY name",
  );
  const ledger = ledgerRows.map((row) => row.name);
  const pending = MIGRATIONS.map((migration) => migration.name).filter(
    (name) => !ledger.includes(name),
  );

  for (const name of ledger) {
    if (!known.has(name)) {
      findings.push({
        code: "unknown-migration",
        severity: "blocker",
        message: `The ledger records ${name}, which this codebase does not know. Applying anything now would leave the schema undefined.`,
      });
    }
  }

  const missingFromExpected = PRODUCTION_LEDGER.filter((name) => !ledger.includes(name));
  if (missingFromExpected.length > 0) {
    findings.push({
      code: "ledger-differs",
      severity: "warning",
      message: `The ledger is missing ${missingFromExpected.join(", ")}, which production has. This is not the production database, or it is further behind than expected.`,
    });
  }

  const unexpectedPending = pending.filter((name) => !RELEASE_MIGRATIONS.includes(name));
  if (unexpectedPending.length > 0) {
    findings.push({
      code: "unexpected-pending",
      severity: "blocker",
      message: `${unexpectedPending.join(", ")} would also be applied. This release is the ${RELEASE_MIGRATIONS.length} migrations in RELEASE_MIGRATIONS only.`,
    });
  }

  const notPending = RELEASE_MIGRATIONS.filter((name) => !pending.includes(name));
  if (notPending.length > 0) {
    findings.push({
      code: "already-applied",
      severity: "warning",
      message: `${notPending.join(", ")} ${notPending.length === 1 ? "is" : "are"} already applied. The release is partially done; verify the database before running anything.`,
    });
  }

  const tables = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_class c
       JOIN pg_namespace n2 ON n2.oid = c.relnamespace
      WHERE n2.nspname = 'public' AND c.relkind = 'r'`,
  );
  const roleRows = await query<{ rolname: string }>(
    `SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role') ORDER BY rolname`,
  );
  const roles = roleRows.map((row) => row.rolname);

  for (const role of ["anon", "authenticated", "service_role"]) {
    if (!roles.includes(role)) {
      findings.push({
        code: "missing-role",
        severity: "blocker",
        message: `The role ${role} does not exist. 014 revokes from it and every earlier grant names it, so those statements would fail.`,
      });
    }
  }

  /*
   * 012 adds a status column and a CHECK to `testimonies`, and adds
   * `author_name text` then sets it NOT NULL. Pre-012 there is no author_name
   * column, so the only question that can be answered today is whether the
   * constraint already exists (which would make ADD CONSTRAINT fail) and, if the
   * column does exist, whether any row would violate the new rule.
   */
  const testimoniesColumns = await query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'testimonies'`,
  );
  const columnNames = testimoniesColumns.map((row) => row.column_name);

  if (columnNames.length > 0) {
    const constraintRows = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_constraint con
         JOIN pg_class c ON c.oid = con.conrelid
         JOIN pg_namespace n2 ON n2.oid = c.relnamespace
        WHERE n2.nspname = 'public' AND c.relname = 'testimonies' AND con.conname = 'testimonies_status'`,
    );
    if ((constraintRows[0]?.n ?? 0) > 0) {
      findings.push({
        code: "testimonies-status-exists",
        severity: "blocker",
        message:
          "testimonies_status already exists, and 012 adds it with ADD CONSTRAINT (no IF NOT EXISTS). The migration would fail. Remove the duplicate constraint from 012 — never the constraint from the database.",
      });
    }

    if (columnNames.includes("author_name")) {
      const nulls = await query<{ n: number }>(
        "SELECT count(*)::int AS n FROM public.testimonies WHERE author_name IS NULL",
      );
      if ((nulls[0]?.n ?? 0) > 0) {
        findings.push({
          code: "testimonies-null-author",
          severity: "blocker",
          message: `${nulls[0]?.n} testimon(y|ies) have no author_name. 012 sets that column NOT NULL, so it would fail. Give them an author first — do not delete the rows.`,
        });
      }
    }

    if (columnNames.includes("status")) {
      const badStatuses = await query<{ n: number }>(
        `SELECT count(*)::int AS n FROM public.testimonies WHERE status IS NULL OR status NOT IN (${TESTIMONY_STATUSES.map((_, index) => `$${index + 1}`).join(", ")})`,
        TESTIMONY_STATUSES,
      );
      if ((badStatuses[0]?.n ?? 0) > 0) {
        findings.push({
          code: "testimonies-bad-status",
          severity: "blocker",
          message: `${badStatuses[0]?.n} testimon(y|ies) have a status outside ${TESTIMONY_STATUSES.join(", ")}. 012 adds that CHECK, so it would fail.`,
        });
      }
    }

    const rows = await query<{ n: number }>("SELECT count(*)::int AS n FROM public.testimonies");
    findings.push({
      code: "testimonies-count",
      severity: "info",
      message: `testimonies holds ${rows[0]?.n ?? 0} row(s) with columns: ${columnNames.join(", ")}.`,
    });
  }

  /*
   * 010 adds columns to contact_messages with ADD COLUMN IF NOT EXISTS, so an
   * older table is fine. This records the starting shape rather than blocking on it.
   */
  const contactColumns = await query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'contact_messages' AND column_name IN ('reference', 'category', 'assigned_to')`,
  );
  findings.push({
    code: "contact-messages-shape",
    severity: "info",
    message:
      contactColumns.length === 0
        ? "contact_messages has none of 010's columns yet; they are added with ADD COLUMN IF NOT EXISTS."
        : `contact_messages already has ${contactColumns.map((row) => row.column_name).join(", ")}.`,
  });

  /*
   * The exposure 014 closes. Reported as information before the release and as a
   * fact afterwards, so the same command tells the operator which side of the fix
   * the database is on.
   */
  let exposedTables = 0;
  let rlsTables = 0;

  // Only ask once the roles exist: has_table_privilege('anon', ...) is an error,
  // not a false, on a server that has no anon role (a bare PGlite, for instance).
  if (roles.length === 3) {
    const exposure = await query<{ tables: number; rls: number; exposed: number }>(
      `SELECT count(*)::int AS tables,
              count(*) FILTER (WHERE c.relrowsecurity)::int AS rls,
              count(*) FILTER (
                WHERE has_table_privilege('anon', c.oid, 'SELECT')
                   OR has_table_privilege('authenticated', c.oid, 'SELECT')
              )::int AS exposed
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'`,
    );
    exposedTables = exposure[0]?.exposed ?? 0;
    rlsTables = exposure[0]?.rls ?? 0;
  }

  if (pending.includes("014_client_role_lockdown") && exposedTables > 0) {
    findings.push({
      code: "client-roles-exposed",
      severity: "info",
      message: `${exposedTables} table(s) are still readable through anon or authenticated. 014 closes this; it is the reason the release should not wait.`,
    });
  }

  let databaseBytes: number | null = null;
  try {
    const size = await query<{ n: string }>(
      "SELECT pg_database_size(current_database())::text AS n",
    );
    databaseBytes = Number(size[0]?.n ?? 0);
  } catch {
    databaseBytes = null;
  }

  const blockers = findings.filter((finding) => finding.severity === "blocker");

  return {
    ledger,
    pending,
    expectedPending: RELEASE_MIGRATIONS,
    tables: tables[0]?.n ?? 0,
    databaseBytes,
    roles,
    exposedTables,
    rlsTables,
    findings,
    verdict: blockers.length === 0 ? "GO" : "NO-GO",
  };
}
