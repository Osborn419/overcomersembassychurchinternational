/**
 * What can the Supabase client roles reach, right now?
 *
 * This is the read side of `docs/security/incident-containment.md`, in the same SQL
 * the evidence snapshot uses, so the admin page and the evidence file cannot drift
 * apart. It reads structure only: table names, row level security flags, privileges
 * and policies. No row content, ever.
 *
 * The count is honest about what it could not ask: a server without the `anon` role
 * (a bare PGlite, a local drill) reports `null` and names the missing role, rather
 * than reporting zero exposure it did not measure.
 */

export type ExposureQuery = <T extends Record<string, unknown>>(
  sql: string,
  params?: unknown[],
) => Promise<T[]>;

export type ExposedTable = {
  table: string;
  rls: boolean;
  anonSelect: boolean | null;
  authenticatedSelect: boolean | null;
  anonWrite: boolean | null;
  authenticatedWrite: boolean | null;
};

export type ExposureReport = {
  tables: number;
  exposed: ExposedTable[];
  withoutRls: string[];
  policies: number;
  missingRoles: string[];
  /** True when the client roles hold no read on any table and every table has RLS. */
  contained: boolean;
};

const CLIENT_ROLES = ["anon", "authenticated"] as const;

export async function readExposure(query: ExposureQuery): Promise<ExposureReport> {
  const roleRows = await query<{ rolname: string }>(
    `SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role')`,
  );
  const roles = new Set(roleRows.map((row) => row.rolname));
  const missingRoles = ["anon", "authenticated", "service_role"].filter((role) => !roles.has(role));

  const privilege = (role: string, action: string, alias: string) =>
    roles.has(role)
      ? `has_table_privilege('${role}', c.oid, '${action}') AS ${alias}`
      : `NULL::boolean AS ${alias}`;

  const rows = await query<{
    table_name: string;
    rls_enabled: boolean;
    anon_select: boolean | null;
    authenticated_select: boolean | null;
    anon_write: boolean | null;
    authenticated_write: boolean | null;
  }>(
    `SELECT c.relname AS table_name,
            c.relrowsecurity AS rls_enabled,
            ${privilege("anon", "SELECT", "anon_select")},
            ${privilege("authenticated", "SELECT", "authenticated_select")},
            ${privilege("anon", "INSERT", "anon_write")},
            ${privilege("authenticated", "INSERT", "authenticated_write")}
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY c.relname`,
  );

  const policyRows = await query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_policy p
       JOIN pg_class c ON c.oid = p.polrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'`,
  );

  const exposed: ExposedTable[] = [];
  const withoutRls: string[] = [];

  for (const row of rows) {
    if (!row.rls_enabled) withoutRls.push(row.table_name);
    const readable =
      row.anon_select === true ||
      row.authenticated_select === true ||
      row.anon_write === true ||
      row.authenticated_write === true;
    if (readable) {
      exposed.push({
        table: row.table_name,
        rls: row.rls_enabled,
        anonSelect: row.anon_select,
        authenticatedSelect: row.authenticated_select,
        anonWrite: row.anon_write,
        authenticatedWrite: row.authenticated_write,
      });
    }
  }

  const measured =
    !missingRoles.includes(CLIENT_ROLES[0]) && !missingRoles.includes(CLIENT_ROLES[1]);

  return {
    tables: rows.length,
    exposed,
    withoutRls,
    policies: policyRows[0]?.n ?? 0,
    missingRoles,
    contained: measured && exposed.length === 0 && withoutRls.length === 0,
  };
}
