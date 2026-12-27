# Contact data — client-role exposure and RLS plan

Status: **design + tests complete in PR #22. Not applied to production.**
Migration 010 has **not** run against production, PR #22 is **unmerged**, and no
production data was changed by this work.

## 1. What production actually looks like (read-only evidence)

Measured with three read-only queries against project `afgjvlxvcxezjbodyumo`
(`SELECT` only; no writes, no DDL):

| Fact | Value |
|---|---|
| Tables in `public` | **37** |
| Tables granting anything to `anon` | **37** (all of them) |
| Tables with Row Level Security enabled | **0** |
| Default ACL for new tables | `{postgres=arwdDxtm/postgres, anon=arwdDxtm/postgres, authenticated=arwdDxtm/postgres, service_role=arwdDxtm/postgres}` |
| Roles present | `anon`, `authenticated`, `authenticator`, `service_role`, `postgres` |

`arwdDxtm` is every table privilege: SELECT, INSERT, UPDATE, DELETE, TRUNCATE,
REFERENCES, TRIGGER and MAINTAIN. So today `anon` — the key that ships in a
browser as the publishable key — holds full table rights on every public table,
and nothing is filtered by RLS.

That is the real exposure, and it exists **before** migration 010. Without the
change in this PR, 010's four new tables would inherit exactly the same default
ACL and be equally exposed.

## 2. The application's database role and every access path

- The application connects with a direct `pg` connection using `DATABASE_URL`
  (`src/lib/db/index.ts`). There is **no** `@supabase/supabase-js` dependency and
  no client-side data access anywhere in `src/`.
- `scripts/verify-connection-identity.ts` (used by both production scripts)
  requires `current_user = postgres` and the project ref embedded in the pooler
  user name. `postgres` owns these tables.
- Access paths to contact data, all server-side:
  `src/lib/actions/public.ts` (public form), `src/lib/messages/store.ts`
  (create, read, status, notes, outbox, failure records, acknowledgement),
  `src/app/admin/messages/*` (staff inbox, permission-gated by
  `requirePermission`), `src/lib/messages/app-store.ts` and
  `src/lib/messages/resilience.ts`.
- Consequence: because the application is the table **owner**, RLS is not
  enforced for it. Enabling RLS with **no policy at all** denies every other role
  while leaving the application untouched. No policy is needed, and none is
  added — there is no blanket public or authenticated policy anywhere.

## 3. What migration 010 now does

Appended to `010_message_delivery` (idempotent, additive, no data change):

1. `ENABLE ROW LEVEL SECURITY` on `contact_messages`,
   `contact_message_notes`, `contact_message_events`, `message_outbox`,
   `contact_message_write_failures`. **No policies are created.**
2. A `DO` block that `REVOKE ALL` on those five tables from `anon` and
   `authenticated`, but only when the role exists, so the migration still runs on
   PGlite, CI and any plain PostgreSQL server.
3. `service_role` is deliberately untouched: it bypasses RLS by design, this
   application does not use it, and revoking from it could break other
   automation.
4. `FORCE ROW LEVEL SECURITY` is deliberately **not** used: the owner must keep
   full access.
5. The **default privileges** of `postgres` in `public` are corrected:

   ```sql
   ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
     REVOKE ALL ON TABLES FROM anon, authenticated;
   ```

   Without it, revoking on five tables only helps until the next migration creates
   a table, which would be born with `anon=arwdDxtm` again. It runs inside a `DO`
   block that requires the roles to exist **and** the executing role to be able to
   speak for `postgres` (`pg_has_role(current_user, 'postgres', 'MEMBER')`). If
   either guard fails — a plain PostgreSQL server, or a migration run by some other
   role — the statement is skipped and must be applied by hand; the runbook's new
   post-migration check reports it.

   **Creator-role exceptions.** Only `postgres` defaults are changed. Anything
   created by `supabase_admin` (Supabase's own tooling, the dashboard's SQL editor
   runs as `postgres`, not this), by `supabase_storage_admin`, or by any other role
   keeps that role's own default ACL, and a table such a role creates in `public`
   would still be exposed. No such role creates application tables today; if one
   ever does, the fix is the same statement with `FOR ROLE <that role>`.
   `service_role` is named nowhere and keeps full privileges.

Two independent barriers: with no policy, even a re-granted `SELECT` returns
zero rows; the revoke removes the grant as well.

`contact_messages` is included because it holds the private messages themselves.
The other 36 tables are left for the waves below rather than being changed
blindly.

## 4. Data API exposure — what is verified and what is not

**Verified:** nothing about the exposed-schema setting. PostgREST's schema list
is a project API setting, not a database setting; it does not appear in
`pg_roles`, `pg_settings` or `pg_default_acl`, so no SQL query can prove it.

**Therefore:** treat `public` as exposed until the owner confirms otherwise in
*Project Settings → API → Exposed schemas*. `public` is the Supabase default.

**Why the hardening is still correct either way:** if `public` is exposed, the
revoke and RLS close a live path to private messages. If it is not exposed, the
statements are harmless. Nothing here depends on the answer.

## 5. Table-by-table remediation plan (the other 36 tables)

Client-role treatment recommended for every table below, unless a client
actually needs the Data API (none does today):

- **A — deny:** RLS on, no policy, `REVOKE ALL` from `anon` and `authenticated`.
- **B — deny now, reopen deliberately:** as A, but if a public API is ever
  built, add an explicit `SELECT`-only policy listing the public columns.
- **C — deny now, member-scoped later:** as A, but a future self-service API
  would need a policy of the form `profile_id = auth.uid()`.

| # | Table | Holds | Treatment | Wave |
|---|---|---|---|---|
| 1 | `sessions` | session tokens | A | **1b** |
| 2 | `owner_recovery_codes` | recovery-code hashes | A | **1b** |
| 3 | `profiles` | names, emails, password hashes, roles | A (C if self-service API exists) | **1b** |
| 4 | `prayer_requests` | pastoral content, may be private | A | **1b** |
| 5 | `visit_requests` | visitor names, phones, plans | A | **1b** |
| 6 | `settings` | site configuration and keys | A | 2 |
| 7 | `roles` | role definitions | A | 2 |
| 8 | `permissions_catalogue` | permission catalogue | A | 2 |
| 9 | `activity_log` | audit trail (who did what) | A | 2 |
| 10 | `schema_migrations` | migration ledger | A | 2 |
| 11 | `questions` | quiz questions **with answers** | A | 2 |
| 12 | `attempts` | member quiz attempts | A (C) | 3 |
| 13 | `attempt_answers` | member answers | A (C) | 3 |
| 14 | `monthly_scores` | member scores, consent flag | A (C) | 3 |
| 15 | `recognition_cycles` | academy review state | A | 3 |
| 16 | `event_registrations` | names, guests, notes | A (C) | 3 |
| 17 | `notifications` | per-member notifications | A (C) | 3 |
| 18 | `teaching_progress` | member progress | A (C) | 3 |
| 19 | `media_assets` | media metadata and storage paths | A | 3 |
| 20 | `media_upload_sessions` | in-flight upload state | A | 3 |
| 21 | `media_upload_chunks` | uploaded bytes | A | 3 |
| 22 | `pages` | published page content | B | 4 |
| 23 | `testimonies` | published testimonies | B | 4 |
| 24 | `teachings` | published teachings | B | 4 |
| 25 | `quizzes` | quiz titles and settings | B | 4 |
| 26 | `sermon_series` | series titles | B | 4 |
| 27 | `sermons` | sermons and media links | B | 4 |
| 28 | `media_links` | public links | B | 4 |
| 29 | `events` | public events | B | 4 |
| 30 | `event_media` | event media links | B | 4 |
| 31 | `announcements` | public announcements | B | 4 |
| 32 | `branches` | branch details | B | 4 |
| 33 | `service_times` | service times | B | 4 |
| 34 | `ministries` | ministry descriptions | B | 4 |
| 35 | `achievements` | achievement catalogue | B | 4 |
| 36 | `giving_channels` | published MoMo instructions | B (SELECT only) | 4 |

Wave 1 (this PR) covers `contact_messages`, `contact_message_notes`,
`contact_message_events`, `message_outbox`,
`contact_message_write_failures`.

Each wave is a separate review with its own tests; none of them is applied here.

## 6. Tests

`src/lib/db/rls.test.ts` builds a database shaped like a Supabase project —
`anon` and `authenticated` created **first**, default privileges granted **before**
the tables exist, then every migration — and proves:

1. the migration removes the grants Supabase would have created, for all five
   tables and both client roles;
2. every protected table has `relrowsecurity = true` and **zero** policies;
3. `anon` and `authenticated` are refused SELECT on all five tables and refused
   INSERT/DELETE where they try to write;
4. with a `SELECT` grant deliberately re-added, `anon` still sees **0 rows**
   while the owner sees the row — the RLS layer alone;
5. the owner can still insert a message (a 20-character reference; the
   application writes 80 random bits, the migration's UUID backfill carries 74),
   add a note, an event, an outbox row and a failure record, and read them back;
6. **a table created after the migration is not born exposed** — the probe table
   carries no `anon` or `authenticated` entry, still carries `service_role`, is
   refused to both client roles for read and write, and the stored default ACL no
   longer names either client role. The same probe table created without the
   statement carries `anon=arwdDxtm`, which is what makes this test meaningful.

## 7. Residual risks

- **36 tables remain at `anon=arwdDxtm` with RLS off** until the waves above
  land. This is the largest outstanding exposure and is not fixed by 010.
- **Data API exposure is unverified** (see §4). Confirm the exposed-schema list.
- **Default privileges are corrected for `postgres` only.** A table created by
  another role keeps that role's defaults; none does today, but the exception is
  real and is checked after the migration.
- **The default-privilege statement is skipped when the guard fails.** If 010 is
  ever run by a role that is not a member of `postgres`, the five tables are still
  closed (RLS plus revoke, both unguarded by role membership) but future tables are
  not. The post-migration check must report zero `anon` defaults.
- **`service_role` keeps full access** by design; if that key leaks, RLS is
  irrelevant.
- **The application role is `postgres`**, which bypasses RLS. The application is
  protected from *itself* by server-side authorisation, not by RLS. A leaked
  `DATABASE_URL` is a total compromise regardless of this change.
- If anything outside this repository uses the Data API against these five
  tables, it will start failing after 010. No such consumer was found in this
  repository; confirm none exists outside it.

## 8. Proposed production sequence

1. Owner review and approval of PR #22 (code + this document).
2. Re-run: `npm test`, `npx tsc --noEmit`, `npm run build`, and the Windows
   PowerShell 5.1 workflow — all green.
3. Take the manual encrypted export and complete the restore drill. There is no managed
   Supabase backup to fall back on — the Free plan has none — so the procedure in
   `docs/OPERATIONS.md` § Backups (Windows 11, PowerShell 5.1, 7-Zip) is the only copy.
4. Apply `010_message_delivery` with `scripts/migrate-supabase.ps1`, then run the
   Stage 6a status check and the Stage 6b verification.
5. **New post-migration check**, read-only, immediately after 010:
   `pg_class.relrowsecurity` is true for the five tables, `pg_policies` has no
   row for them, `relacl` carries no `anon=` / `authenticated=` entry, and
   `pg_default_acl` for tables in `public` names neither client role.
6. Merge PR #22 and let Vercel deploy; production currently runs `c3660de`,
   which predates 010 and would fail on the missing columns, so the migration
   must not be left half-done after the merge.
7. Post-deploy smoke test: submit a contact message on the public form, confirm
   it appears in the staff inbox with a 20-character reference, and confirm the
   anonymous Data API call to `/rest/v1/contact_messages` returns `401`/`403` or
   an empty body.
