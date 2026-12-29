/**
 * Release checks for the pending production migrations.
 *
 * The migrations in `MIGRATIONS` are applied as one ordered set. Ten of them have
 * never been applied to production: `010_message_delivery`, `012_church_operations`,
 * `013_pastor_biography`, `014_client_role_lockdown`, `015_programme_promotion_audio`,
 * `016_academy_ai_and_best_scores`, `017_announcement_revision`,
 * `018_payments_google_auth_password_reset`, `019_service_and_visitor_integration`
 * and `020_media_promotions`. 014 is the whole-schema lockdown but it is not last:
 * 015, 016, 018 and 020 create their own tables, born with RLS on and client-role
 * grants revoked. 017 and 019 add columns or indexes to existing tables (which 014
 * already closed) and create no table of their own.
 *
 * Before they are applied, the database has to be inspected for anything that would
 * make a migration fail halfway, or silently leave the schema different from what the
 * migration describes: a constraint that already exists with a conflicting definition,
 * a non-null value that 012 cannot repair, a role that `014` revokes from but which
 * does not exist.
 *
 * Things a migration repairs itself (for example null testimony authors, which 012
 * backfills before NOT NULL) are reported as information, not as blockers.
 *
 * Everything here is read-only. The function takes a `query` function rather than a
 * driver, so the checks can be exercised against an in-memory database in tests and
 * against the real driver in `scripts/db-release-check.ts`.
 */
import { MIGRATIONS } from "./schema";
import {
  lockdownConnectionIssues,
  lockdownDefaultIssues,
  type LockdownQuery,
} from "./lockdown";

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
  "017_announcement_revision",
  "018_payments_google_auth_password_reset",
  "019_service_and_visitor_integration",
  "020_media_promotions",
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

export const TESTIMONY_STATUSES = ["submitted", "approved", "published", "private", "rejected"];

const known = new Set(MIGRATIONS.map((migration) => migration.name));

/**
 * Does an existing `testimonies_status` definition enforce exactly the five statuses
 * 012 would create? Accepts only the shape PostgreSQL prints for an IN-list CHECK on
 * `status`, with no negation, and the same set of literals.
 */
export function testimonyStatusDefinitionMatches(definition: string): boolean {
  const shape = /^CHECK \(\(status = ANY \(ARRAY\[(?:'[a-z]+'::text(?:, )?)+\]\)\)\)$/;
  if (!shape.test(definition)) return false;
  const literals = [...definition.matchAll(/'([a-z]+)'::text/g)].map((match) => match[1]!);
  const expected = [...TESTIMONY_STATUSES].sort();
  const actual = [...new Set(literals)].sort();
  return (
    actual.length === expected.length &&
    literals.length === expected.length &&
    actual.every((value, index) => value === expected[index])
  );
}

export async function releaseCheck(query: ReleaseQuery): Promise<ReleaseReport> {
  const findings: ReleaseFinding[] = [];
  const lockdownQuery: LockdownQuery = async <T extends Record<string, unknown>>(sql: string) =>
    query<T>(sql);

  /*
   * The expected release set must be the inventory minus production's ledger. If
   * someone adds or removes a migration without updating RELEASE_MIGRATIONS, the
   * check says so rather than quietly approving a different release.
   */
  const inventoryRelease = MIGRATIONS.map((migration) => migration.name).filter(
    (name) => !PRODUCTION_LEDGER.includes(name),
  );
  if (JSON.stringify(inventoryRelease) !== JSON.stringify(RELEASE_MIGRATIONS)) {
    findings.push({
      code: "release-set-drift",
      severity: "blocker",
      message: `RELEASE_MIGRATIONS (${RELEASE_MIGRATIONS.join(", ")}) does not match the migration inventory minus production's ledger (${inventoryRelease.join(", ")}). Update the release list before running anything.`,
    });
  }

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
  if (notPending.length === RELEASE_MIGRATIONS.length) {
    findings.push({
      code: "release-complete",
      severity: "info",
      message: `All ${RELEASE_MIGRATIONS.length} release migrations are recorded. Verify the schema with the post-release checks.`,
    });
  } else if (notPending.length > 0) {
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
   * 010 and 014 both alter default privileges.  Check the connected identity
   * before any of the pending steps can run.  In particular, production's
   * non-superuser postgres identity lacks USAGE on supabase_admin: that is a
   * NO-GO, not a reason for 014 to skip supabase_admin's defaults.
   */
  if (
    pending.includes("010_message_delivery") ||
    pending.includes("014_client_role_lockdown")
  ) {
    for (const issue of await lockdownConnectionIssues(lockdownQuery)) {
      findings.push({ code: issue.code, severity: "blocker", message: issue.message });
    }
  }

  /*
   * Broad defaults are expected before 014 and are repairable by it.  Once 014
   * is recorded, however, an unsafe or missing default is a security blocker:
   * a future table/function must not inherit a client grant or PUBLIC EXECUTE.
   * Only ask this catalog question when both client roles exist; a plain
   * PostgreSQL instance has no Supabase client path to measure.
   */
  if (roles.includes("anon") && roles.includes("authenticated")) {
    const defaultIssues = await lockdownDefaultIssues(lockdownQuery);
    if (defaultIssues.length > 0) {
      const details = defaultIssues
        .map(
          (issue) =>
            `${issue.creator}/${issue.scope}/${issue.objectType}: ${issue.reason}`,
        )
        .join("; ");
      if (notPending.includes("014_client_role_lockdown")) {
        findings.push({
          code: "lockdown-defaults-still-exposed",
          severity: "blocker",
          message: `014 is recorded but future-object defaults are not closed: ${details}. Stop; do not treat the release as secure.`,
        });
      } else if (pending.includes("014_client_role_lockdown")) {
        findings.push({
          code: "lockdown-defaults-pending",
          severity: "info",
          message: `${defaultIssues.length} default-privilege scope(s) still need 014: ${details}. This is expected before the lockdown; the connection preflight above must pass before applying it.`,
        });
      }
    }
  }

  /*
   * 012 adds testimonies.status, testimonies.author_name and a CHECK on status. In
   * production none of those columns exist yet, so the checks below only apply when a
   * partial or hand-edited database already has them.
   */
  const testimoniesColumns = await query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'testimonies'`,
  );
  const columnNames = testimoniesColumns.map((row) => row.column_name);

  if (columnNames.length > 0) {
    /*
     * The constraint is looked up on testimonies only. 012 creates it there only when
     * absent, using the same scoped test, so a constraint of the same name on another
     * table is neither a conflict nor a reason to skip.
     */
    const existing = await query<{ contype: string; definition: string }>(
      `SELECT con.contype::text AS contype, pg_get_constraintdef(con.oid) AS definition
         FROM pg_constraint con
        WHERE con.conrelid = to_regclass('public.testimonies') AND con.conname = 'testimonies_status'`,
    );
    const current = existing[0];
    if (!current) {
      findings.push({
        code: "testimonies-status-absent",
        severity: "info",
        message: "testimonies_status is absent on testimonies; 012 adds it.",
      });
    } else if (current.contype === "c" && testimonyStatusDefinitionMatches(current.definition)) {
      findings.push({
        code: "testimonies-status-present",
        severity: "info",
        message: "testimonies_status already exists on testimonies with the definition 012 creates. 012 leaves it in place.",
      });
    } else {
      findings.push({
        code: "testimonies-status-conflict",
        severity: "blocker",
        message: `testimonies already has a constraint named testimonies_status with a different definition: ${current.definition}. 012 would skip it, so the table would not enforce the five statuses. Reconcile the definition by hand after review. Do not delete the constraint from this check.`,
      });
    }

    if (columnNames.includes("author_name")) {
      const nulls = await query<{ n: number }>(
        "SELECT count(*)::int AS n FROM public.testimonies WHERE author_name IS NULL",
      );
      if ((nulls[0]?.n ?? 0) > 0) {
        findings.push({
          code: "testimonies-author-backfill",
          severity: "info",
          message: `${nulls[0]?.n} testimon(y|ies) have no author_name. 012 fills them from member_name, or 'Member', before setting NOT NULL. Nothing needs editing first.`,
        });
      }
    }

    if (columnNames.includes("status")) {
      const nullStatuses = await query<{ n: number }>(
        "SELECT count(*)::int AS n FROM public.testimonies WHERE status IS NULL",
      );
      if ((nullStatuses[0]?.n ?? 0) > 0) {
        findings.push({
          code: "testimonies-status-backfill",
          severity: "info",
          message: `${nullStatuses[0]?.n} testimon(y|ies) have no status. 012 derives one from consent, publication and approval before setting NOT NULL.`,
        });
      }

      /*
       * A non-null status outside the five is not repaired by 012 (it only fills NULLs),
       * so the CHECK would fail. This stays a blocker, and the rows are never changed
       * automatically.
       */
      const badStatuses = await query<{ n: number }>(
        `SELECT count(*)::int AS n FROM public.testimonies
          WHERE status IS NOT NULL AND status NOT IN (${TESTIMONY_STATUSES.map((_, index) => `$${index + 1}`).join(", ")})`,
        TESTIMONY_STATUSES,
      );
      if ((badStatuses[0]?.n ?? 0) > 0) {
        findings.push({
          code: "testimonies-bad-status",
          severity: "blocker",
          message: `${badStatuses[0]?.n} testimon(y|ies) have a status outside ${TESTIMONY_STATUSES.join(", ")}. 012 adds that CHECK and does not repair non-null values, so it would fail. Correct those rows by hand after review; do not delete them.`,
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

  /*
   * After the release, any table that a client role can still read is a blocker. This
   * is a security check, not a convenience: a release that leaves exposure behind is
   * not a GO.
   */
  if (notPending.includes("014_client_role_lockdown") && exposedTables > 0) {
    findings.push({
      code: "client-roles-still-exposed",
      severity: "blocker",
      message: `${exposedTables} table(s) are readable through anon or authenticated although 014 is recorded. Investigate before anything else; do not treat this release as complete.`,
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
