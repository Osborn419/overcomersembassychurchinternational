/**
 * Fail-closed checks for the Supabase client-role lockdown.
 *
 * Supabase reserves the `supabase_admin` role, so hosted projects cannot change
 * its default privileges or become a member of it. The supported boundary is to
 * close defaults for the application creator (`postgres`) and block the release
 * while any `supabase_admin`-owned object exists in `public`. Extensions belong
 * in Supabase's `extensions` schema (or their required dedicated schema).
 *
 * Nothing in this module writes to a database. Migration 014 performs the changes
 * and then runs the same catalog verification query below.
 */

export type LockdownQuery = <T extends Record<string, unknown>>(
  sql: string,
) => Promise<T[]>;

export type LockdownIssue = {
  code: string;
  message: string;
};

export type LockdownDefaultIssue = {
  creator: string;
  scope: string;
  objectType: string;
  reason: string;
};

export const LOCKDOWN_CREATOR_ROLES = ["postgres"] as const;

const IDENTITY_QUERY = `
SELECT current_user::text AS connection_role,
       (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser
`;

const ROLE_QUERY = `
SELECT r.rolname,
       pg_has_role(current_user, r.oid, 'USAGE') AS can_change
  FROM pg_roles r
 WHERE r.rolname IN ('postgres', 'anon', 'authenticated')

/*
 * A hosted Supabase project cannot revoke or change the default ACLs owned by
 * supabase_admin. Those defaults matter only when that internal role owns an
 * object in public. Treat any such object as a hard blocker rather than pretend
 * the object has been secured by the postgres-owned-object lockdown.
 */
export const LOCKDOWN_SUPABASE_ADMIN_PUBLIC_OBJECTS_QUERY = `
WITH owned AS (
  SELECT c.oid
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_roles owner_role ON owner_role.oid = c.relowner
   WHERE n.nspname = 'public'
     AND owner_role.rolname = 'supabase_admin'
     AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
  UNION ALL
  SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_roles owner_role ON owner_role.oid = p.proowner
   WHERE n.nspname = 'public'
     AND owner_role.rolname = 'supabase_admin'
)
SELECT count(*)::int AS object_count
  FROM owned
`;
`;

/*
 * Return one row for every default-privilege scope that is not safe.
 *
 * A row is needed for functions even when the ACL looks empty: with no default
 * ACL row PostgreSQL supplies its built-in PUBLIC EXECUTE privilege.  Revoking
 * the last explicit grant can therefore remove the row and reopen that path.
 * Migration 014 pins an owner-only EXECUTE default to prevent exactly that.
 *
 * Tables and sequences have no implicit PUBLIC grant, so an absent row is safe
 * for those object types.  For every object type, however, an ACL entry for a
 * client role, PUBLIC, or a role inherited by either client is unsafe.  The
 * inheritance check matters: revoking a direct grant does not revoke a grant
 * held by a group role that anon or authenticated belongs to.
 */
function defaultVerificationQuery(includeCurrentUser: boolean): string {
  return `
WITH creators AS (
  SELECT r.oid, r.rolname
    FROM pg_roles r
   WHERE r.rolname = 'postgres'
      ${includeCurrentUser ? "OR r.rolname = current_user" : ""}
), scopes AS (
  SELECT 0::oid AS namespace_oid, 'global'::text AS scope
  UNION ALL
  SELECT n.oid, 'public'::text
    FROM pg_namespace n
   WHERE n.nspname = 'public'
), objects AS (
  SELECT 'r'::"char" AS objtype, 'table'::text AS object_type
  UNION ALL SELECT 'S'::"char", 'sequence'::text
  UNION ALL SELECT 'f'::"char", 'function'::text
)
SELECT c.rolname AS creator,
       s.scope,
       o.object_type,
       CASE
         WHEN d.oid IS NULL THEN 'missing function default (implicit PUBLIC EXECUTE)'
         WHEN d.defaclacl IS NULL AND o.objtype = 'f'
           THEN 'null function default (implicit PUBLIC EXECUTE)'
         ELSE 'client-role, PUBLIC, or inherited grant'
       END AS reason
  FROM creators c
 CROSS JOIN scopes s
 CROSS JOIN objects o
 LEFT JOIN pg_default_acl d
   ON d.defaclrole = c.oid
  AND d.defaclnamespace = s.namespace_oid
  AND d.defaclobjtype = o.objtype
 WHERE (o.objtype = 'f' AND (d.oid IS NULL OR d.defaclacl IS NULL))
    OR EXISTS (
      SELECT 1
        FROM aclexplode(d.defaclacl) AS acl
        LEFT JOIN pg_roles grantee ON grantee.oid = acl.grantee
       WHERE acl.grantee = 0
          OR grantee.rolname IN ('anon', 'authenticated')
          OR (acl.grantee <> 0 AND (
               pg_has_role('anon', acl.grantee, 'USAGE')
            OR pg_has_role('authenticated', acl.grantee, 'USAGE')
          ))
    )
 ORDER BY c.rolname, s.scope, o.object_type
`;
}

/** Check the application creator and the exact operator's own defaults. */
export const LOCKDOWN_DEFAULT_VERIFICATION_QUERY = defaultVerificationQuery(true);

/** Migration 014 also protects objects created by its own connected role. */
export const LOCKDOWN_MIGRATION_DEFAULT_VERIFICATION_QUERY = defaultVerificationQuery(true);

/**
 * Inspect the connected identity and the application object creator (postgres).
 * The internal supabase_admin role is deliberately not treated as a migration
 * creator: hosted Supabase does not permit postgres to alter its defaults. Instead
 * the release gate verifies that it owns no objects in the exposed public schema.
 * Missing one of the two client roles is an incomplete Supabase shape and stops.
 */
export async function lockdownConnectionIssues(
  query: LockdownQuery,
): Promise<LockdownIssue[]> {
  const identity = await query<{ connection_role: string; is_superuser: boolean }>(
    IDENTITY_QUERY,
  );
  const roleRows = await query<{ rolname: string; can_change: boolean }>(ROLE_QUERY);
  const roles = new Map(roleRows.map((row) => [row.rolname, row]));
  const connectionRole = identity[0]?.connection_role ?? "unknown";
  const isSuperuser = identity[0]?.is_superuser ?? false;
  const hasAnon = roles.has("anon");
  const hasAuthenticated = roles.has("authenticated");
  const issues: LockdownIssue[] = [];

  if (hasAnon !== hasAuthenticated) {
    issues.push({
      code: "lockdown-client-roles-incomplete",
      message: `The migration connection sees ${hasAnon ? "anon" : "authenticated"} but not ${hasAnon ? "authenticated" : "anon"}. 014 must not skip client-role protection; stop and reconcile the Supabase roles.`,
    });
  }

  /* With neither client role there is no Supabase Data API path to protect. */
  if (!hasAnon || !hasAuthenticated) return issues;

  if (connectionRole === "anon" || connectionRole === "authenticated") {
    issues.push({
      code: "lockdown-connection-client-role",
      message: `The migration connection is the client role ${connectionRole}. Use the application owner or an appropriately privileged migration role, not a Data API client role.`,
    });
  }

  const adminOwnedRows = await query<{ object_count: number | string }>(
    LOCKDOWN_SUPABASE_ADMIN_PUBLIC_OBJECTS_QUERY,
  );
  const adminOwnedCount = Number(adminOwnedRows[0]?.object_count ?? 0);
  if (!Number.isFinite(adminOwnedCount)) {
    issues.push({
      code: "lockdown-supabase-admin-inventory-unreadable",
      message: "The release gate could not verify whether supabase_admin owns objects in public; refusing to assume those objects are closed.",
    });
  } else if (adminOwnedCount > 0) {
    issues.push({
      code: "lockdown-supabase-admin-public-objects",
      message: `Supabase's protected supabase_admin defaults cannot be changed, and ${adminOwnedCount} object(s) in public are owned by that role. Move the responsible extension to the extensions schema (or its required schema), or ask Supabase Support to review non-extension objects before releasing.`,
    });
  }

  for (const creator of LOCKDOWN_CREATOR_ROLES) {
    const role = roles.get(creator);
    if (!role) continue;
    if (!isSuperuser && !role.can_change) {
      issues.push({
        code: "lockdown-connection-insufficient",
        message: `The migration connection is ${connectionRole}${isSuperuser ? " (superuser)" : " (non-superuser)"}, but it lacks USAGE (INHERIT) on ${creator}. 014 must be able to revoke the existing application's grants and secure that creator's future objects; do not skip this protection.`,
      });
    }
  }

  return issues;
}

/** Refuse the migration before its first pending schema change when unsafe. */
export async function assertLockdownConnection(query: LockdownQuery): Promise<void> {
  const issues = await lockdownConnectionIssues(query);
  if (issues.length === 0) return;
  throw new Error(
    `Migration refused before applying pending schema changes: ${issues
      .map((issue) => `${issue.code}: ${issue.message}`)
      .join(" ")}`,
  );
}

/**
 * Refuse a later migration when an already-recorded 014 no longer has safe
 * defaults. This is the runner-side counterpart of the release gate's blocker;
 * it matters when somebody calls db:migrate without running db:release-check.
 */
export async function assertLockdownDefaultsClosed(query: LockdownQuery): Promise<void> {
  const roles = await query<{ rolname: string }>(
    "SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')",
  );
  const hasAnon = roles.some((row) => row.rolname === "anon");
  const hasAuthenticated = roles.some((row) => row.rolname === "authenticated");
  if (hasAnon !== hasAuthenticated) {
    throw new Error(
      "Migration refused: lockdown-client-roles-incomplete: anon and authenticated must both exist; refusing to skip client-role protection",
    );
  }
  if (!hasAnon || !hasAuthenticated) return;

  const issues = await lockdownDefaultIssues(query);
  if (issues.length === 0) return;
  const details = issues
    .map((issue) => `${issue.creator}/${issue.scope}/${issue.objectType}: ${issue.reason}`)
    .join("; ");
  throw new Error(
    `Migration refused before applying later pending schema changes: lockdown-defaults-still-exposed: 014 is recorded but future-object defaults are not closed: ${details}`,
  );
}

/** Read the unsafe/missing default-ACL rows, without changing them. */
export async function lockdownDefaultIssues(
  query: LockdownQuery,
): Promise<LockdownDefaultIssue[]> {
  const rows = await query<{
    creator: string;
    scope: string;
    object_type: string;
    reason: string;
  }>(LOCKDOWN_DEFAULT_VERIFICATION_QUERY);
  const issues = rows.map((row) => ({
    creator: row.creator,
    scope: row.scope,
    objectType: row.object_type,
    reason: row.reason,
  }));
  const adminOwnedRows = await query<{ object_count: number | string }>(
    LOCKDOWN_SUPABASE_ADMIN_PUBLIC_OBJECTS_QUERY,
  );
  const adminOwnedCount = Number(adminOwnedRows[0]?.object_count ?? 0);
  if (!Number.isFinite(adminOwnedCount)) {
    issues.push({
      creator: "supabase_admin",
      scope: "public",
      objectType: "object inventory",
      reason: "could not verify protected-role ownership",
    });
  } else if (adminOwnedCount > 0) {
    issues.push({
      creator: "supabase_admin",
      scope: "public",
      objectType: "object inventory",
      reason: `${adminOwnedCount} object(s) are owned by a role whose default privileges cannot be changed on hosted Supabase`,
    });
  }
  return issues;
}
