/**
 * Fail-closed checks for the Supabase client-role lockdown.
 *
 * Default privileges belong to the role that creates an object.  In particular,
 * changing the defaults of the current role does not change those of
 * `supabase_admin`.  A non-superuser may alter another role's defaults only when
 * it has USAGE (an inheriting membership) on that role; MEMBER alone is not
 * enough for a NOINHERIT membership. These helpers make that requirement explicit
 * for both the read-only release gate and the migration runner.
 *
 * Nothing in this module writes to a database.  The SQL in migration 014 performs
 * the changes and then runs the same catalog verification query below.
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

export const LOCKDOWN_CREATOR_ROLES = ["postgres", "supabase_admin"] as const;

const IDENTITY_QUERY = `
SELECT current_user::text AS connection_role,
       (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser
`;

const ROLE_QUERY = `
SELECT r.rolname,
       pg_has_role(current_user, r.oid, 'USAGE') AS can_change
  FROM pg_roles r
 WHERE r.rolname IN ('postgres', 'supabase_admin', 'anon', 'authenticated')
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
   WHERE r.rolname IN ('postgres', 'supabase_admin')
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

/** Release checks inspect the known production creators, not the operator login. */
export const LOCKDOWN_DEFAULT_VERIFICATION_QUERY = defaultVerificationQuery(false);

/** Migration 014 also protects objects created by its own connected role. */
export const LOCKDOWN_MIGRATION_DEFAULT_VERIFICATION_QUERY = defaultVerificationQuery(true);

/**
 * Inspect the connected identity and the roles 014 must be able to speak for.
 * A missing Supabase creator role is not invented here: on plain PostgreSQL the
 * lockdown can still protect the roles that do exist.  Missing one of the two
 * client roles, on the other hand, is an incomplete Supabase shape and stops.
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

  for (const creator of LOCKDOWN_CREATOR_ROLES) {
    const role = roles.get(creator);
    if (!role) continue;
    if (!isSuperuser && !role.can_change) {
      issues.push({
        code: "lockdown-connection-insufficient",
        message: `The migration connection is ${connectionRole}${isSuperuser ? " (superuser)" : " (non-superuser)"}, but it lacks USAGE (INHERIT) on ${creator}; a MEMBER-only or NOINHERIT membership is not sufficient. 014 cannot change ${creator}'s default privileges. Use a superuser or an owner-approved migration role with USAGE on the relevant creator roles; do not skip this protection.`,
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
  return rows.map((row) => ({
    creator: row.creator,
    scope: row.scope,
    objectType: row.object_type,
    reason: row.reason,
  }));
}
