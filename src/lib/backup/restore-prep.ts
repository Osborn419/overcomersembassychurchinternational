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

/** `service_role` bypasses RLS; the client roles must not. */
export function assertRoleAttributes(
  rows: { rolname: string; rolsuper: boolean; rolbypassrls: boolean }[],
): { ok: true } | { ok: false; problems: string[] } {
  const problems: string[] = [];
  for (const row of rows) {
    if (row.rolsuper) problems.push(`${row.rolname} must not be a superuser`);
    if (row.rolname === "service_role" && !row.rolbypassrls) problems.push("service_role must bypass RLS, as it does in production");
    if ((row.rolname === "anon" || row.rolname === "authenticated") && row.rolbypassrls) {
      problems.push(`${row.rolname} must not bypass RLS`);
    }
  }
  return problems.length === 0 ? { ok: true } : { ok: false, problems };
}
