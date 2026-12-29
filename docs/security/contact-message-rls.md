# Contact data — client-role exposure and RLS plan

Status: **code merged; migrations not applied to production.** PR #22 is already
merged into `main`, but production still runs the previous deployment. The ten
pending migrations have not been executed against production.

> **Current release instruction:** PR #22 is already merged. Do not promote the
> failing deployment until the pending migrations are safely applied. Use
> `docs/runbooks/migration-release-010-014.md`: it requires a verified independent
> backup and a fresh release check with the database-owner connection. Hosted
> Supabase reserves `supabase_admin`; do not attempt to join it or change its
> default privileges. The corrected 014 locks down application-owned objects and
> fails closed if the protected role owns an object in `public`.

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

This is the original 010-era snapshot, not a current safety certification. A
later read-only audit confirmed that hosted Supabase's reserved `supabase_admin`
role has broad protected default ACLs. The corrected runbook does not try to join
that role: it closes application-owned `postgres` defaults and blocks if the
reserved role owns any object in `public`.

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
     REVOKE ALL ON TABLES FROM anon, authenticated, PUBLIC;
   ```

   Without it, revoking on five tables only helps until the next migration creates
   a table, which would be born with `anon=arwdDxtm` again. The `DO` block requires
   both client roles and an executing role that can alter `postgres` defaults. If
   the Supabase roles are present but that privilege is missing, 010 raises an
   exception instead of skipping the statement. With neither client role (plain
   PostgreSQL/PGlite), the Supabase-specific section is skipped intentionally.

   **Hosted Supabase creator boundary.** Migration 014 closes the `postgres`
   defaults and the connected migration role in global and `public` scopes for
   tables, sequences and functions. Supabase reserves `supabase_admin`; it cannot
   be a project migration member. The release gate and migration fail before
   changing anything if that role owns a public object. The runner performs the
   same connection preflight before any pending migration, so an insufficient
   non-superuser connection stops the release. Any additional object-creating role
   outside the audited production shape must be reviewed by the owner rather than
   assumed to be covered. `service_role`'s explicit grants are retained by design;
   `PUBLIC` is revoked so it cannot leak through the client roles.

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

- **Before the full release, the other public tables remain exposed.** 010 fixes
  only its own tables; 014 is the whole-schema step and has not been applied to
  production. This remains the largest outstanding exposure.
- **Data API exposure is unverified** (see §4). Confirm the exposed-schema list.
- **Future defaults require the full lockdown.** 010 corrects `postgres` in
  `public`; 014 closes `postgres` and the connected migration role in global and
  `public` scopes, and blocks if the reserved `supabase_admin` role owns a public
  object. A release check with `014` still pending reports the remaining
  defaults as informational only when the connection preflight passes.
- **An insufficient connection is a stop, not a skip.** If a non-superuser cannot
  alter a relevant creator's defaults, 010/014 raise and the runner/release check
  refuses the release. After `014` is recorded, `lockdown-defaults-still-exposed`
  is a blocker; do not delete the ledger row or treat the release as secure.
- **`service_role`'s explicit access is retained** by design; if that key leaks,
  RLS is irrelevant. Do not rely on implicit `PUBLIC` grants for that role.
- **The application role is `postgres`**, which bypasses RLS. The application is
  protected from *itself* by server-side authorisation, not by RLS. A leaked
  `DATABASE_URL` is a total compromise regardless of this change.
- If anything outside this repository uses the Data API against these five
  tables, it will start failing after 010. No such consumer was found in this
  repository; confirm none exists outside it.

## 8. Current production sequence

The old manual sequence is superseded. PR #22 has already been merged. Follow
`docs/runbooks/migration-release-010-014.md` for the production release instead:

1. Run a fresh `db:release-check` with the exact capable migration connection;
   any `NO-GO` stops the release.
2. Complete the runbook's encrypted backup, restore verification, off-machine copy,
   and signed report before applying anything.
3. Apply the ten pending migrations with `npm run db:migrate`; do not use manual
   SQL or the old migration script.
4. Repeat the read-only release, RLS, grant, and default-ACL checks.
5. Obtain the owner's explicit approval before any production migration or deployment.
   PR #22 is already merged; this document does not authorize promotion.
