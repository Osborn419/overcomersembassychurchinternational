# Production migration release: 010, 012, 013, 014, 015, 016, 017, 018, 019, 020

**Not yet applied to production.** This is the procedure to apply the ten pending
migrations, verify them, and undo the release if it goes wrong. Every step has a
fail-closed check. A step that fails stops the release.

> The file name still says `010-014` for historical reasons. This document covers the
> full ten-migration release. Use it, not any older copy.

## The rule

**PR #22 is already merged into `main`. Do not promote the integrated production deployment
until all ten migrations have been safely applied and verified against production with owner approval.**

The application refuses to serve database-backed pages while any migration in the
inventory is unrecorded (`ensureMigrated` in `src/lib/db/migrate.ts`). Code that reaches
production before its migrations therefore fails closed. The hosted-Supabase lockdown correction is a separate code review. This runbook does not
authorize production migration or deployment.

## Counts you should expect

| Moment | Ledger entries | Pending migrations |
|---|---|---|
| Before the release (recorded baseline) | **9** | **10** |
| After the release (expected) | **19** | **0** |

Recorded production baseline, observed read-only on 2026-12-03: `002_core` to
`009_media_upload_sessions` and `011_programme_confirmation`. Re-read the live ledger before release;
this runbook did not contact or change production.

## What the release contains

| Migration | What it adds | Why it cannot be skipped |
|---|---|---|
| `010_message_delivery` | `contact_message_notes`, `contact_message_events`, `message_outbox`, `contact_message_write_failures`; columns on `contact_messages`; RLS on its own tables | The contact inbox, notes and delivery queue are built on these tables |
| `012_church_operations` | `attendance_sessions`, `attendance_records`, `visitor_records`, `visitor_visits`, `visitor_follow_ups`, `live_streams`, `faqs`, `giving_records`; testimony moderation columns and CHECK; backfill of `testimonies` | Attendance, visitors, giving, live streaming and FAQ/testimony pages read them |
| `013_pastor_biography` | `pastor_biography_facts`, `pastor_biography_sections`, `pastor_biography_revisions` | `/about/pastor` and the biography approval workflow |
| `014_client_role_lockdown` | Schema-wide `REVOKE ALL` from `anon`, `authenticated` and `PUBLIC` on existing tables, sequences and functions; fail-closed default-privilege withdrawal for `postgres` and the connected migration role in global and `public` scopes; RLS on every `public` table; blocks if reserved `supabase_admin` owns any object in `public` | Production currently lets the client roles read every table, including `profiles`, `sessions` and `owner_recovery_codes` (`docs/reviews/production/database-audit.md`) |
| `015_programme_promotion_audio` | Programme promotion columns on `events`; `audio_recordings`; the 31st Night Service event (`ON CONFLICT (slug) DO NOTHING`) | Audio publishing and promoted programmes read these |
| `016_academy_ai_and_best_scores` | Question review columns; `quiz_best_scores`; idempotent backfill of best scores from finalised attempts (no attempt is deleted) | The academy leaderboard and official best-score rules read it |
| `017_announcement_revision` | One column, `announcements.revision` (`integer NOT NULL DEFAULT 0`), plus its `>= 0` CHECK. Additive and read-only in effect: no row is rewritten, no table is created, no announcement's content changes | The public announcement pop-up keys each dismissal on `id@revision`, so an edited announcement is shown again as an updated one while an unchanged one stays dismissed |
| `018_payments_google_auth_password_reset` | Seven payments/Google-auth tables with RLS and client-role revocation; nullable password hash for Google-created members; widened giving statuses and seeded categories | Online giving, Google identity linking and password recovery read these tables; no provider is configured or enabled by this migration |
| `019_service_and_visitor_integration` | Consent/contact fields and a guest-register link on `visit_requests`, a consent CHECK, and exact legacy service-day normalisation | Keeps an expected visit distinct from actual attendance and preserves the visitor's follow-up choice without exposing it through public Data API roles |
| `020_media_promotions` | `promotion_campaigns` and `promotion_placements`, scheduling/approval metadata, indexes and RLS | The Media & Promotions Manager and its approved, scheduled public placements read these tables |

**Migration-number coordination:** 015 belongs to audio/media, 018 belongs to the payments/Google-auth workstream in PR #39, and this branch uses 019 and adds 020. The consolidated array retains 016 and 017 in their existing positions, places 018 immediately before 019, and keeps 020 after 019. Thus the coordinated chain is **015 → 018 → 019 → 020**, without renumbering any migration. The earlier separate disposable check (`docs/reviews/staging/COMBINED-MIGRATION-018-020.md`) is not the final evidence; the consolidated disposable rehearsal for this tree passed **64/64 checks**, producing 19 migrations and 62 application tables (`docs/reviews/staging/STAGING-REHEARSAL.md`). Re-read the live ledger before release and never reuse or renumber a migration.

**014 is not the last migration.** It is the whole-schema lockdown for everything that
exists when it runs. `015`, `016`, `018` and `020` were written after it, so each creates its own
tables with RLS enabled and the client-role grants revoked, in the same migration. `017`
creates no table at all — it adds one column to `announcements`, a table `014` already
closed — so it has nothing new to close. `019` adds columns and an index to existing tables and normalises exact legacy service-day matches; its RLS and grants come from `014`. This is why the post-release checks in step 4 cover
`audio_recordings`, `quiz_best_scores`, the seven `018` payments/auth tables, `visit_requests`,
`promotion_campaigns` and `promotion_placements` explicitly, not only "every table".

Order is fixed by the `MIGRATIONS` array and must not be changed:
`010` → `012` → `013` → `014` → `015` → `016` → `017` → `018` → `019` → `020`.
The coordinated chain remains `015` → `018` → `019` → `020`, with `016` and `017` retained before `018`.

## 0. Preflight (read-only)

Hosted Supabase reserves `supabase_admin`. The project `postgres` role cannot
join it or alter its default privileges, and changing the password does not change that
boundary. Do not attempt `GRANT supabase_admin TO postgres` or create a migration role
with that membership.

Migration 014 closes existing `public` objects and future defaults for the application
creator `postgres` and the exact connected migration role. It fails before changing
anything if the reserved `supabase_admin` role owns an object in `public`, because
those objects inherit defaults the project owner cannot change. Supabase-managed
extensions should be installed in the `extensions` schema or another required
dedicated schema. A fresh read-only query must confirm the protected role owns zero
objects in `public`; do not treat a count that could not be read as zero.

The production audit for this release recorded all 37 application tables as owned by
`postgres` and zero `supabase_admin`-owned objects in `public`. Recheck those facts
immediately before the production migration. The production `postgres` connection
is non-superuser, but it can change its own defaults and is the intended owner-level
migration connection for this project.

Run the read-only gate with the exact connection that will run the migration:


```bash
DATABASE_URL='<production URL>' npm run db:release-check
```

With a capable connection, expect **`GO`**, a **9-entry ledger**, **ten pending**
migrations (`010, 012, 013, 014, 015, 016, 017, 018, 019, 020`), and an
informational note that tables are still readable through `anon` and
`authenticated`. A `lockdown-defaults-pending` informational finding is expected
before `014`; it describes defaults that this release will repair.

A non-superuser connection must have `USAGE` on `postgres` (normally true when it
is connected as the database owner). Missing that access produces
`lockdown-connection-insufficient` and is a no-go. A protected-role inventory query
that finds any `supabase_admin`-owned public object also produces a no-go; do not
silently skip those objects or attempt to grant membership in the reserved role.

`NO-GO` prints the blocker and the release stops. Each blocker is handled as follows:

- `testimonies-status-conflict`: a `testimonies_status` constraint exists with a
  different definition. Reconcile it by hand after review. Do not drop it from this
  check.
- `testimonies-bad-status`: non-null testimony rows hold a status outside the five
  allowed values. Correct those rows by hand after review. Do not delete them.
- `release-set-drift`: the code's release list no longer matches the inventory. Stop;
  this is a code problem, not a database problem.
- `unknown-migration` or `unexpected-pending`: the ledger does not match this codebase.
  Stop and investigate.
- `missing-role`: `anon`, `authenticated` or `service_role` does not exist. Stop.
- `lockdown-connection-insufficient`: the connected non-superuser lacks `USAGE`
  on the application creator `postgres`. Stop; use the owner-approved database
  owner connection and run a fresh check. There is no need or supported path to
  become a member of the reserved `supabase_admin` role.
- `lockdown-supabase-admin-public-objects`: the reserved Supabase role owns objects
  in `public`; move extension-owned objects to their required dedicated schema or
  ask Supabase Support to review non-extension objects.
- `lockdown-connection-client-role` or `lockdown-client-roles-incomplete`: the
  connection is a Data API client role, or only one of `anon`/`authenticated`
  exists. Stop and reconcile the roles; never skip the lockdown.
- `lockdown-defaults-still-exposed`: `014` is already recorded but a future-object
  default still names a client/`PUBLIC` grantee, is inherited by a client, or is
  missing the explicit safe function default. Stop for owner-reviewed remediation;
  do not delete the ledger row or call this release secure.

Things that are **not** blockers, because the migration repairs them itself:

- Null `author_name` values: 012 fills them from `member_name`, then `'Member'`.
- Null `status` values: 012 derives them from consent, publication and approval.

**New for 019 — inspect before applying:** its day-of-week updates are restricted to exact
Sunday `0`/`08:20`/`10:30` and Wednesday `3`/`19:20`/`21:00` rows with the approved labels and
Africa/Accra timezone. Read those rows first on any non-seeded database. A matching row that is
not one of the two confirmed OECI services is a blocker, not something the migration may rewrite.
The migration does not create events, locations, attendance, profiles or member accounts.

Also confirm that the project is not paused and that the application is serving pages.

## 1. A verified backup, before anything else

Run the single operator command on the owner's machine:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\backup-production.ps1 -Destination 'C:\OECI\backups' -AllowSystemDrive
```

It dumps, encrypts (AES-256, headers encrypted), writes and re-verifies a SHA-256,
proves a wrong passphrase is rejected, restores into a disposable cluster, compares
tables, row counts, row digests, RLS flags, grants, policies, constraints, sequences
and the migration ledger, then cleans up and writes a report.

**Do not continue unless the run ends `BACKUP PASSED`.**

Then:

1. Copy the `.7z` and its `.sha256` to storage that is **not this computer**.
2. Sign the report.

The report says `independent storage: no` until step 1 is done, and it is right to say
so. The release does not proceed on a backup that exists only on the machine that
produced it.

## 2. Apply the ten migrations

```bash
DATABASE_URL='<production URL>' npm run db:migrate
```

The runner applies each pending migration in its own transaction that also inserts its
ledger row, so a failure leaves nothing behind and the ledger stays truthful. It applies
exactly the pending set. There is no manual SQL and no partial file.

Before applying any pending step, the runner repeats the lockdown connection preflight
when `010` or `014` is pending. Thus a direct `npm run db:migrate` cannot bypass the
release gate or commit `010`/`012`/`013` and then discover at `014` that it cannot
protect the application defaults and public objects. Use the same owner connection that produced the fresh
`GO`; if you change `DATABASE_URL`, run `db:release-check` again with that exact URL.
If `014` is already recorded, the runner also refuses later pending steps when
its stored defaults have been reopened. A refused preflight stops before the
pending migration set is applied. The runner may still ensure its
`schema_migrations` bookkeeping table exists; that bookkeeping table is not a
schema migration.

Expected output: ten migrations applied, each recorded once, in the order listed above.

If a migration fails, stop. Read the error, fix its cause, and re-run
`npm run db:migrate`. The failed migration left nothing behind.

## 3. Verify the ledger (read-only)

```bash
DATABASE_URL='<production URL>' npm run db:release-check
```

Expect **`GO`**, **`pending: (none)`**, a **19-entry ledger**, a `release-complete`
note, and **`exposed to anon/authenticated: 0`**. There must be no
`lockdown-defaults-still-exposed` blocker and no `lockdown-defaults-pending` note;
the stored defaults for `postgres` and the connected migration role must be verified;
the reserved `supabase_admin` role must own no object in `public`.

## 4. Verify RLS and grants (read-only SQL)

```sql
-- every public table has row level security on
SELECT count(*) FILTER (WHERE NOT c.relrowsecurity) AS without_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r';

-- no table is granted to a client role
SELECT count(*) AS exposed
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r'
   AND (has_table_privilege('anon', c.oid, 'SELECT')
     OR has_table_privilege('authenticated', c.oid, 'SELECT')
     OR has_table_privilege('anon', c.oid, 'INSERT')
     OR has_table_privilege('authenticated', c.oid, 'INSERT'));

-- the tables created after 014 by 015, 016, 018 and 020 are closed like the rest
SELECT c.relname, c.relrowsecurity,
       has_table_privilege('anon', c.oid, 'SELECT')
         OR has_table_privilege('authenticated', c.oid, 'SELECT') AS client_readable
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relname IN (
   'audio_recordings', 'quiz_best_scores', 'visit_requests', 'promotion_campaigns', 'promotion_placements',
   'giving_categories', 'payment_transactions', 'payment_webhook_events', 'external_identities',
   'oauth_transactions', 'password_reset_tokens', 'mfa_pending_logins'
 );

-- inspect the application creator defaults and the reserved Supabase creator defaults (read-only; never attempt to change supabase_admin)
SELECT r.rolname AS creator,
       COALESCE(n.nspname, '<global>') AS scope,
       d.defaclobjtype::text AS object_type,
       d.defaclacl
  FROM pg_default_acl d
  JOIN pg_roles r ON r.oid = d.defaclrole
  LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
 WHERE r.rolname IN ('postgres', 'supabase_admin')
 ORDER BY r.rolname, scope, object_type;

-- approved service numbering, after 019
SELECT day_of_week, to_char(start_time, 'HH24:MI'), to_char(end_time, 'HH24:MI'), timezone
  FROM public.service_times
 WHERE content_status = 'verified' AND is_published
 ORDER BY label;

-- the application's own role still works
SELECT count(*) FROM public.profiles;

-- the 31st Night event exists exactly once
SELECT count(*) FROM public.events WHERE slug = '31st-night-service-2026-12-31';
```

Expected: `without_rls` = 0; `exposed` = 0; the 015/016/018/020 tables show `relrowsecurity`
= true and `client_readable` = false; `profiles` returns a number; the 31st Night count
is 1. In the default-ACL listing, no entry may grant `anon`, `authenticated`, or
`PUBLIC`; `service_role` may remain. Each existing creator must have explicit safe
function defaults in both the global and `public` scopes (an absent table/sequence
row is safe when no non-owner default remains). `db:release-check` performs the
authoritative effective-ACL and role-inheritance check; this listing is for human
review, not a substitute for it. Future-object creation probes belong in the
synthetic staging rehearsal, not as writes against production.

If the 31st Night count is 2, a row with the same title and a different slug already
existed. Stop and decide with the owner which record is canonical. Do not delete rows
from this step.

## 5. Production smoke test

Load these pages as an anonymous visitor: `/`, `/events`, `/about/pastor`, `/faq`,
`/live`, `/testimonies`, `/sermons`.

Then sign in as an administrator and open one workflow for each area:

- Contact inbox (`/admin`): open a message, add a note.
- Visitors (`/admin/visitors`): open the register and the public-request handoff.
- Audio library (`/admin/audio`): open the recordings list and an analyser-equipped preview.
- Media & Promotions Manager (`/admin/promotions`): submit a private campaign, approve it as Super Admin and check its scheduled public placement and artwork privacy.
- Academy leaderboard: open the leaderboard page.

A page that fails here is a real failure. The application connects as the table owner,
so `014` is not a valid explanation. Also check the host's logs for
`permission denied for table`. That message would mean a server-side query is running
as a client role, which the application never does.

## 6. Approval gate

Only after steps 0 to 5 are complete, with the backup signed and stored off-machine:

- PR #22 is already merged into `main`. Seek owner approval for the ten production migrations.
- Promote the integrated Vercel deployment only after the migration ledger, RLS/grants,
  public route smoke tests and admin workflows are verified.

## 7. Rollback

There are no down-migrations, deliberately. Two honest options:

1. **The release failed part-way.** Each migration is atomic with its ledger row, so
   nothing from the failed migration exists. Fix the cause and re-run
   `npm run db:migrate`.
2. **The release succeeded but must be undone.** Restore the step-1 archive into a new
   database and point `DATABASE_URL` at it. The restore has been proven to reproduce the
   source exactly, which is why it is the rollback.

Never delete rows from `schema_migrations` to force a re-run. That hides a half-applied
schema rather than undoing it.

## 8. What to watch afterwards

- The contact form still creates messages (`contact_messages` gains columns, so an old
  insert path is the most likely breakage).
- `/about/pastor`, `/faq`, `/live`, `/testimonies` render their empty states rather than
  500s, because their tables exist but are empty.
- The owner can still sign in and the MFA gate still applies.
- The 31st Night Service appears on `/events` once, not twice.
- No `permission denied for table` appears in the host's logs.

## Owner-only actions

- Running the backup script on the owner's machine.
- Copying the backup off-machine and signing the report.
- Running `db:release-check` and `db:migrate` against production, with the production
  connection string held by the owner.
- Approving the controlled production migration after backup and preflight.
- Approving promotion of the integrated Vercel deployment after post-migration verification.
