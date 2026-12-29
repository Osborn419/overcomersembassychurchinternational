# Production release prerequisites: backup storage and migration access

**Owner-action checklist — prepared 2026-12-28.** This document does not authorize a
production write, role/grant change, migration, merge, or deployment. The authoritative
procedures remain [Remote production backup](./remote-backup.md) and the
[ten-migration release runbook](./migration-release-010-014.md).

The selected backup destination is a **private GitHub repository**, using the existing
`github-release` adapter. The proposed destination is `Osborn419/oeci-backups`; it was
not created or configured by this preparation. No secret, production connection string,
approved commit, or production privilege change is included here.

## 1. Independent backup storage

Creating a repository or environment is not itself a verified backup. The release gate
is not met until a full backup has been restored and compared successfully, published
to the private destination, and read back with the same digest and size.

### Owner setup

1. Create a **private** repository, proposed as `Osborn419/oeci-backups`. Do not use the
   public application repository as the archive destination. If the proposed name is
   already taken, choose another private repository and use that exact `owner/repo`
   value consistently.
2. Use the existing operations-repository workflow as the pre-merge entry point. The
   source copy is `ops/backup-repo/.github/workflows/production-backup.yml`; its
   companion files are in `ops/backup-repo/`. It can run before the application PR is
   merged because GitHub only offers manual dispatch for a workflow on a default branch.
   The owner must review and install that workflow in the private repository's default
   branch; this preparation does not push it.
3. In the private repository, create the `production-backup` environment with a required
   reviewer. For the operations workflow, configure these secrets through GitHub's
   secret UI, never in the repository or chat:

   | Secret | Required value |
   |---|---|
   | `BACKUP_DATABASE_URL` | The owner-approved Supabase **session pooler** URL for project `afgjvlxvcxezjbodyumo`, database `postgres`, port `5432`, with `sslmode=verify-full`. |
   | `BACKUP_PASSPHRASE` | A newly generated passphrase of at least 20 characters, retained separately in the owner's password manager and offline recovery process. |
   | `BACKUP_SSL_CA` | The Supabase Root 2021 certificate body needed for `verify-full`. |
   | `OECI_READ_TOKEN` | A fine-grained token with read-only `Contents` access to `Osborn419/overcomersembassychurchinternational` only, used by the operations workflow to check out the approved application commit. |

   The operations workflow publishes to its own private repository with its scoped
   `github.token`; it does not need a publishing PAT. The application-repository copy
   uses a different publishing-token arrangement described in `remote-backup.md`; do
   not mix the two setups.
4. Review `ops/backup-repo/approved-commits.txt`. It is intentionally not populated by
   this preparation. The owner must add only the **full 40-character SHA of a commit
   they have reviewed**. A green CI run alone is not approval to execute that commit
   with production secrets.
5. Dispatch the protected backup workflow in `verify-only` mode first. It checks the
   connection, project identity, ledger, TLS certificate, and environment without
   dumping. Then run `full`, type the exact confirmation `backup production`, and approve
   the environment prompt. Review the restore/comparison report and the read-back
   verification before treating the archive as an independent backup.

### Keep backup and migration identities separate

The current backup CLI deliberately accepts only the Supabase pooler identity
`postgres.afgjvlxvcxezjbodyumo`, on port `5432`, with verified TLS. It refuses another
pooler user. Therefore the dedicated migration role below must **not** be silently used
as `BACKUP_DATABASE_URL`; doing so would be refused by the existing safety check. If one
identity is wanted for both jobs, that requires a separately reviewed backup-tooling
change, not an undocumented workaround.

## 2. Owner-approved production migration connection

The previously audited production `postgres` connection is non-superuser and lacks
`USAGE` on `supabase_admin`. It is expected to produce
`lockdown-connection-insufficient`; do not apply migrations with it. A superuser
connection also satisfies the check, but is broader and requires explicit owner
approval. The following is a proposed **dedicated non-superuser role**, not a statement
that production has already been changed.

### Owner review and execution

The owner must run the following only with a production administrator identity that is
authorized to create roles and grant role memberships. Review the existing role
attributes and effective privileges first. This role inherits the privileges of the
two creator roles; it is not a read-only or harmless role. Do not grant membership in
`anon`, `authenticated`, or `service_role` as part of this procedure.

```sql
-- Owner-only production change. No password is included in this file or document.
-- Confirm that oeci_migration_runner does not already exist before running.
CREATE ROLE oeci_migration_runner
  LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

-- USAGE, rather than MEMBER-only/NOINHERIT, is required by the lockdown guard.
GRANT postgres TO oeci_migration_runner WITH INHERIT TRUE;
GRANT supabase_admin TO oeci_migration_runner WITH INHERIT TRUE;

-- The migration creates new public-schema objects.
GRANT USAGE, CREATE ON SCHEMA public TO oeci_migration_runner;
```

Set the login password only through the owner's approved secret-management process.
Do not paste it into this document, a pull request, a workflow log, or chat. The SQL
uses PostgreSQL's explicit membership `INHERIT TRUE` form; verify it on the production
server version before execution. A disposable PGlite probe of these statements
reported `USAGE=true` for both creator roles and schema `USAGE`/`CREATE=true`; that is
not a production rehearsal or approval.

### Read-only verification with the new connection

Run these queries through the exact candidate migration connection before any release
command:

```sql
SELECT current_user::text AS connection_role,
       (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser,
       (SELECT rolinherit FROM pg_roles WHERE rolname = current_user) AS role_inherit;

SELECT r.rolname,
       pg_has_role(current_user, r.oid, 'MEMBER') AS member,
       pg_has_role(current_user, r.oid, 'USAGE') AS usage
  FROM pg_roles r
 WHERE r.rolname IN ('postgres', 'supabase_admin')
 ORDER BY r.rolname;

SELECT has_schema_privilege(current_user, 'public', 'USAGE') AS schema_usage,
       has_schema_privilege(current_user, 'public', 'CREATE') AS schema_create;
```

For the proposed non-superuser role, both `usage` values and both schema checks must be
`true`, and `connection_role` must not be `anon` or `authenticated`. If any required
value is false, stop; do not weaken the release guard or grant additional roles as a
workaround.

Then run the read-only release gate with that exact URL, held by the owner outside
chat:

```bash
DATABASE_URL='<owner-supplied migration URL>' npm run db:release-check
```

The connection-insufficiency blocker must be gone. Any other blocker still stops the
release; a fresh `GO` is required, not merely a successful login. Do not run
`db:migrate` until the backup is verified and stored independently, the fresh release
check is `GO`, and the owner explicitly approves the production migration.

## 3. Release boundary

PR #43 is merged into the arena integration branch, and PR #22 remains open against
`main`. Neither event approves a production migration, role/grant change, merge into
`main`, or deployment. The owner remains responsible for the backup, production
credentials, role review, release decision, and any later merge or deployment approval.
