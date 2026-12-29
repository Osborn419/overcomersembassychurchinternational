# Production release prerequisites — superseded 2026-12-29

**Do not follow the earlier migration-role recipe in this file.** It incorrectly
assumed the project owner could grant membership in Supabase's reserved
`supabase_admin` role. Hosted Supabase does not permit this, regardless of which
database password is supplied.

For the current release, use only:

- [Remote production backup](./remote-backup.md) for the private encrypted backup
  and restore/read-back evidence.
- [Ten-migration release runbook](./migration-release-010-014.md) for the actual
  production preflight, migration order, security verification, and deployment gate.

The supported hosted-Supabase path is to use the database-owner `postgres`
connection to close existing application objects and future application defaults.
The release gate stops if the protected `supabase_admin` role owns any object in
`public`; extensions should remain in their required dedicated schema, normally
`extensions`. Do not ask the owner to grant `supabase_admin` membership, create a
role that inherits it, or send a different password in an attempt to bypass the
platform boundary.

The earlier role-creation SQL, its membership checks, and its disposable PGlite
claim are withdrawn. They are not production instructions or evidence.
