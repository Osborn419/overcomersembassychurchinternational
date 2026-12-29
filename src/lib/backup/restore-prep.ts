/**
 * Preparing the throwaway restore database.
 *
 * `pg_dump` records grants to `anon`, `authenticated` and `service_role`. A bare
 * PostgreSQL container has none of them, so a restore either fails or — worse — silently
 * loses the grants and the comparison "passes" against a database that no longer
 * resembles production. The roles are created first, deliberately, and the restore is
 * refused if they are missing afterwards.
 *
 * `--no-acl` is never used: it would hide exactly the security configuration this
 * comparison exists to prove.
 */

export const REQUIRED_ROLES = ["anon", "authenticated", "service_role"] as const;

/**
 * Supabase's production pg_dump also contains default-privilege and ownership entries
 * for its managed administrator role. It is not a client role whose attributes we
 * compare, but it must exist in the isolated restore target for those entries to replay.
 */
export const RESTORE_SUPPORT_ROLES = ["supabase_admin"] as const;

/**
 * NOLOGIN, no password, and the attributes Supabase gives each role: `service_role`
 * bypasses RLS by design, the client roles do not. `anon` and `authenticated` are
 * members of nothing; `authenticator` is not needed because nothing logs in as it here.
 */
export const PREPARE_ROLES_SQL = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS;
  END IF;
  /*
   * A role referenced by pg_dump's ALTER DEFAULT PRIVILEGES/OWNER entries must exist
   * in the disposable restore database even though it is not a client-facing role.
   * This is a local, NOLOGIN placeholder only; it grants no access to production.
   */
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin') THEN
    CREATE ROLE supabase_admin NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END
$$;
`;

/** The roles must exist after the prepare step. A missing one fails the run. */
export function assertRolesPresent(
  rows: { rolname: string }[],
): { ok: true } | { ok: false; missing: string[] } {
  const present = new Set(rows.map((row) => row.rolname));
  const missing = REQUIRED_ROLES.filter((role) => !present.has(role));
  return missing.length === 0 ? { ok: true } : { ok: false, missing };
}

export type RoleAttributes = {
  rolname: string;
  rolsuper: boolean;
  rolcanlogin: boolean;
  rolinherit: boolean;
  rolcreatedb: boolean;
  rolcreaterole: boolean;
  rolreplication: boolean;
  rolbypassrls: boolean;
  no_password: boolean;
};

/**
 * Every attribute Supabase gives these roles, checked rather than assumed. A restore
 * database whose roles differ from production is not a faithful restore, even if every
 * row matches, because the grants it accepts are different ones.
 */
export function assertRoleAttributes(
  rows: RoleAttributes[],
): { ok: true } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  for (const row of rows) {
    const where = row.rolname;
    if (row.rolsuper) problems.push(`${where} must not be a superuser`);
    if (row.rolcanlogin) problems.push(`${where} must not be able to log in`);
    if (row.rolinherit) problems.push(`${where} must not inherit privileges`);
    if (row.rolcreatedb) problems.push(`${where} must not create databases`);
    if (row.rolcreaterole) problems.push(`${where} must not create roles`);
    if (row.rolreplication) problems.push(`${where} must not replicate`);
    if (!row.no_password) problems.push(`${where} must have no password`);
    const shouldBypass = where === "service_role";
    if (row.rolbypassrls !== shouldBypass) {
      problems.push(
        shouldBypass ? "service_role must bypass RLS, as it does in production" : `${where} must not bypass RLS`,
      );
    }
  }
  return problems.length === 0 ? { ok: true } : { ok: false, problems };
}

/**
 * The query that reads those attributes back from the restore database.
 *
 * `pg_roles` masks `rolpassword` as `********` in PostgreSQL 17, which cannot prove a
 * role is passwordless. `pg_authid` can, and it is read **only** here, in the disposable
 * loopback restore database. The hash itself is never selected, logged or stored — only
 * the boolean. This query must never be run against production.
 */
export const ROLE_ATTRIBUTES_SQL = `
SELECT rolname, rolsuper, rolcanlogin, rolinherit, rolcreatedb, rolcreaterole,
       rolreplication, rolbypassrls, (rolpassword IS NULL) AS no_password
  FROM pg_authid
 WHERE rolname IN ('anon', 'authenticated', 'service_role')
 ORDER BY rolname;
`;

/** Refuses to read `pg_authid` anywhere but a loopback restore database. */
export function assertLocalRestoreUrl(url: string): void {
  const parsed = new URL(url);
  const host = parsed.hostname;
  const loopback = host === "127.0.0.1" || host === "localhost" || host === "::1";
  if (!loopback) throw new Error(`refusing to read pg_authid from ${host}: only a loopback restore database is allowed`);
}
