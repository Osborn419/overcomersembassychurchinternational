# Staging and migration readiness — rehearsal evidence

> **Superseded for hosted-Supabase release decisions (2026-12-29):** this was a
> historical synthetic rehearsal. Its claim that a table created by
> `supabase_admin` would be born closed relied on simulated role membership/default
> privileges that are not available to a hosted Supabase project owner. That single
> assertion is **not valid evidence for production**. The current code now treats
> any `supabase_admin`-owned object in `public` as a release blocker and locks down
> the application `postgres` creator. A fresh rehearsal of the corrected boundary
> must pass before production release; the historical 64/64 result is not being
> presented as that new evidence.
>
**Run:** 2026-12-28T23:25:43.444Z → 2026-12-28T23:25:54.652Z
**Result:** **all checks passed** — 64/64
**Database:** disposable PostgreSQL 19.0 on 127.0.0.1:55440, TLS self-signed certificate; verification disabled for this local process only (DB_SSL_NO_VERIFY)
**Production:** not touched. No write, migration, schema change, data change or deployment was made.

Every rehearsal figure below was produced by `scripts/staging/rehearsal.mjs` in this run. The
production ledger/table fixture is separately labelled with its actual observation date; it is not
presented as a new read of production.

## 1. What was built

A throwaway cluster in `/tmp`, deleted at the end of the run:

- loopback only, port 55440, ephemeral data directory, self-signed certificate;
- Supabase's `anon`, `authenticated` and `service_role` roles created **before** any migration, with
  the broad default grants a fresh Supabase project hands out — otherwise a security test proves nothing;
- five disposables: a fresh install, an upgrade from the recorded production baseline, a pre-014 comparison
  (dropped once measured), a dump source, and a restore target — the last two on a second,
  dump-capable cluster;
- synthetic records only: invented names, `example.invalid` addresses, fake phone numbers, and
  biography wording that says it is staging wording. No production credential, no real member data.

## 2. Migration results

| Phase | Result |
|---|---|
| Fresh installation from an empty database | 19 migrations, 62 application tables (63 with the ledger) |
| Upgrade from the recorded production baseline | 9 → 19 migrations; 36 → 62 tables |
| Re-run every migration against an existing schema | 19 re-executed on fresh, 19 on upgraded; ledger unchanged |
| Constraints | 663 constraints, 96 foreign keys, 0 unvalidated |
| Synthetic records | 3 profiles, 3 attendance rows, 2 visitors, 3 giving rows, 2 biography sections |
| Backup and restore | archive 197543 bytes; restored 62 tables, 27 rows, 19 migrations; **0 differences** |

Every check, in order:

```
PASS disposable PostgreSQL starts on loopback — postgres (PostgreSQL) 19.0
PASS fresh install applies every migration through the application runner — 19 of 19 migrations recorded
PASS fresh install creates the full schema — 62 application tables + schema_migrations = 63
PASS upgrade starts from the exact production state — 002_core, 003_engagement, 004_addenda, 005_content_integrity, 006_prayer_privacy, 007_owner_recovery, 008_event_media, 009_media_upload_sessions, 011_programme_confirmation
PASS the rehearsed production state is the production schema, table for table — 36 tables, production 36
PASS the runner applies exactly the pending migrations and nothing else — applied 010_message_delivery, 012_church_operations, 013_pastor_biography, 014_client_role_lockdown, 015_programme_promotion_audio, 016_academy_ai_and_best_scores, 017_announcement_revision, 018_payments_google_auth_password_reset, 019_service_and_visitor_integration, 020_media_promotions
PASS upgraded schema matches a fresh install table for table — 62 tables
PASS 019 normalizes only the exact legacy schedules and preserves expected-visit consent — {"sunday_normalized":1,"wednesday_normalized":1,"custom_untouched":1,"other_timezone_untouched":1,"legacy_request_preserved":1}
PASS every migration re-executes cleanly against an existing schema — 19 on fresh, 19 on upgraded
PASS re-running leaves the ledger untouched — 19 rows
PASS every constraint is validated — 663 constraints
PASS foreign keys exist across the operational tables — 96 foreign keys
PASS constraint rejects an attendance record for a session that does not exist — SQLSTATE 23503 (expected 23503)
PASS constraint rejects giving of zero pesewas — SQLSTATE 23514 (expected 23514)
PASS constraint rejects an unknown giving method — SQLSTATE 23514 (expected 23514)
PASS constraint rejects an unknown attendance status — SQLSTATE 23514 (expected 23514)
PASS constraint rejects visit-request consent without a contact method — SQLSTATE 23514 (expected 23514)
PASS constraint rejects visit-request contact without follow-up consent — SQLSTATE 23514 (expected 23514)
PASS constraint rejects two biography facts claiming the same code — SQLSTATE 23505 (expected 23505)
PASS constraint rejects two profiles with the same email — SQLSTATE 23505 (expected 23505)
PASS constraint rejects a profile with no email — SQLSTATE 23502 (expected 23502)
PASS synthetic records seeded — 3 profiles, 3 attendance rows, 2 visitors, 3 giving rows, 2 biography sections
PASS every attendance record belongs to a real session — 0 inconsistent row(s)
PASS guest records carry a name and no profile — 0 inconsistent row(s)
PASS member records point at a real profile — 0 inconsistent row(s)
PASS attendance statuses are a closed set — 0 inconsistent row(s)
PASS giving amounts are whole positive pesewas — 0 inconsistent row(s)
PASS verified giving records name a verifier and a time — 0 inconsistent row(s)
PASS unverified giving records claim no verification — 0 inconsistent row(s)
PASS giving totals add up per category — 0 inconsistent row(s)
PASS converted visitors link to a profile; others do not — 0 inconsistent row(s)
PASS published biography sections are approved and dated — 0 inconsistent row(s)
PASS no published biography section cites a blocked fact — 0 inconsistent row(s)
PASS biography revisions mirror their section — 0 inconsistent row(s)
PASS giving totals sum to the seeded amount — 125000 pesewas across 3 categories
PASS row level security is enabled on every protected table — 63 tables
PASS no RLS-enabled table is left with an owner-only policy gap — deny-by-default: RLS on, no policies, and the client grants revoked
PASS anon and authenticated cannot read any table through the Data API roles — every table denied
PASS a function created after the lockdown is born closed — postgres=X/postgres,service_role=X/postgres
PASS anon, authenticated and PUBLIC are refused a function born after the lockdown — every call denied (42501)
PASS the owner still calls the function born after the lockdown — 7
HISTORICAL / SUPERSEDED: the synthetic harness incorrectly assumed postgres could control supabase_admin-created objects; this result is not valid for hosted Supabase.
PASS control: the pre-014 function carries client-role and PUBLIC execute grants — =X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres
PASS the lockdown revokes client-role and PUBLIC execution on the existing function — postgres=X/postgres,service_role=X/postgres
PASS anon, authenticated and PUBLIC are refused the existing function after the lockdown — every call denied (42501)
PASS the owner — the application's connection — still calls the existing function — 42
PASS permissions: super_admin holds every permission
PASS permissions: super_admin may approve biography
PASS permissions: super_admin may manage members
PASS permissions: content_admin may draft biography
PASS permissions: content_admin may NOT approve biography
PASS permissions: content_admin may NOT view finance
PASS permissions: member may NOT manage the church
PASS permissions: a null actor may do nothing
PASS restore matches the source: migration history
PASS restore matches the source: table list
PASS restore matches the source: row counts and row digests
PASS restore matches the source: row level security flags
PASS restore matches the source: policies
PASS restore matches the source: table grants
PASS restore matches the source: constraints
PASS restore matches the source: sequence positions
PASS the restored database is identical to the source — 27 rows, 62 tables, 19 migrations
PASS recorded production baseline is 10 migrations behind the code — 9 applied in the recorded baseline, 10 pending
```

## 3. Consistency of the operational records

Seed data was written, then the rules the application enforces were asserted in SQL:

- every attendance record belongs to a real session: 0 inconsistent row(s)
- guest records carry a name and no profile: 0 inconsistent row(s)
- member records point at a real profile: 0 inconsistent row(s)
- attendance statuses are a closed set: 0 inconsistent row(s)
- giving amounts are whole positive pesewas: 0 inconsistent row(s)
- verified giving records name a verifier and a time: 0 inconsistent row(s)
- unverified giving records claim no verification: 0 inconsistent row(s)
- giving totals add up per category: 0 inconsistent row(s)
- converted visitors link to a profile; others do not: 0 inconsistent row(s)
- published biography sections are approved and dated: 0 inconsistent row(s)
- no published biography section cites a blocked fact: 0 inconsistent row(s)
- biography revisions mirror their section: 0 inconsistent row(s)

Giving totals: offering 5000 pesewas (1); seed 100000 pesewas (1); tithe 20000 pesewas (1) — 125000 pesewas in total.

## 4. RLS and roles

- Row level security: **63 of 63** tables after the full migration set.
- Policies: **0**. The design is deny-by-default: RLS on, no policy, and
  the client grants revoked — so there is no row a client role could reach even if a grant were
  restored by mistake.
- Access matrix as `anon` and `authenticated`: every application table (the ledger is the
  owner's bookkeeping and is not part of the surface), read attempt each —
  **62 tables × 2 roles = 124 attempts, all denied**.

### Finding — what was open before `014_client_role_lockdown`

With the schema at `013` — the state this branch was in before this rehearsal — **34
tables were readable through Supabase's client roles** (68 table/role pairs). Only
the tables whose own migration closed them were protected; everything from 002–009 kept the default
grants, including:

`achievements`, `activity_log`, `announcements`, `attempt_answers`, `attempts`, `branches`, `event_media`, `event_registrations`, `events`, `giving_channels`, `media_assets`, `media_links`, `media_upload_chunks`, `media_upload_sessions`, `ministries`, `monthly_scores`, `notifications`, `owner_recovery_codes`, `pages`, `permissions_catalogue`, `prayer_requests`, `profiles`, `questions`, `quizzes`, `recognition_cycles`, `roles`, `sermon_series`, `sermons`, `service_times`, `sessions`, `settings`, `teaching_progress`, `teachings`, `visit_requests`

`014_client_role_lockdown` is designed to revoke every application-owned table, sequence and function
from `anon`, `authenticated` and `PUBLIC`, close the application's future defaults, and enable row
level security. The corrected hosted-Supabase version does not claim to control reserved-role defaults;
it blocks if `supabase_admin` owns any object in `public`. A fresh rehearsal of this behavior is pending.

## 5. Permissions

From the application's own `rbac.ts`: **37** permissions.
Super Admin: 37. Content admin: 12.
Member: 0.

- PASS super_admin holds every permission
- PASS super_admin may approve biography
- PASS super_admin may manage members
- PASS content_admin may draft biography
- PASS content_admin may NOT approve biography
- PASS content_admin may NOT view finance
- PASS member may NOT manage the church
- PASS a null actor may do nothing

## 6. Backup and restoration proof

- `pg_dump --format=custom` of the seeded database, then `pg_restore --exit-on-error` into a
  **separate, empty** database on the disposable dump-capable cluster (a second loopback cluster).
- Compared, and identical: migration history, table list, row counts and per-table row digests, RLS flags, policies, table grants, constraints, sequence positions.
- The digest is `md5(string_agg(row::text ORDER BY row::text))` per table, so a row that changed
  content — not merely moved — would fail the comparison.

**This is honest about its scope.** It proves the procedure and the comparison, on synthetic data,
against a server the same client tools can read. It is **not** a verified backup of production:
production has no dump in this workspace, and the church's live backup path (Supabase Free, no
automated backups) still has to be run against the real database by an operator with the credentials.

## 7. Remaining risks and blockers

1. **The recorded baseline is 10 migrations behind the current schema** — `010_message_delivery`, `012_church_operations`, `013_pastor_biography`, `014_client_role_lockdown`, `015_programme_promotion_audio`, `016_academy_ai_and_best_scores`, `017_announcement_revision`, `018_payments_google_auth_password_reset`, `019_service_and_visitor_integration`, `020_media_promotions`. Re-read the live ledger before release; this run did not inspect production. The pre-014 rehearsal demonstrates the exposure that baseline had on 2026-12-03.
2. **No automated backups on Supabase Free.** The manual `pg_dump` procedure in
   `docs/OPERATIONS.md` is the backup. It is Windows/PowerShell and has not been run in this
   rehearsal; the rehearsal exercised the same dump/restore primitives on Linux.
3. **`012` tightens `testimonies`.** In the recorded baseline observed 2026-12-03,
   the table held **0 rows** and had no `author_name` column. Re-check the live database before applying it.
   On any database with rows, preflight them first:
   `SELECT count(*) FROM public.testimonies WHERE author_name IS NULL OR status NOT IN ('submitted','approved','published','private','rejected');`
   — it must return 0. Also confirm `testimonies_status` does not already exist before 012 runs.
4. **The two PostgreSQL builds available here cannot do both jobs**: the TLS-capable build has no
   `pg_dump`, and the `pg_dump`-capable build has no OpenSSL. So the application's runner was
   exercised on the TLS server, and the dump/restore on the second server. Both are the same
   migrations and the same seed; production itself is unaffected by this split.
5. **Supabase Free pauses idle projects.** A paused project cannot be migrated; check it is awake
   before starting.
6. **No down-migrations exist, by design.** Rollback means restoring a dump or applying a forward fix.

## 8. Recommended production sequence

Nothing here has been done. It is the plan this rehearsal supports, and each step is reversible up
to the point the next begins.

1. **Preflight, read-only.** Confirm the project is awake; run `npm run db:release-check` and
   `npm run db:preflight`; reconcile the live ledger with the recorded `002…009 + 011` baseline;
   run the `testimonies` preflight query from §7.3 and confirm 0. Apply 019's exact-row review too.
2. **Take a backup first.** Follow `docs/OPERATIONS.md` (Windows, `pg_dump`, SHA-256, restore into a
   scratch cluster and compare). Do not proceed without a restore that matched.
3. **Apply migrations once, from one place:** `npm run db:migrate` with `DATABASE_URL` set to
   production. The runner applies, in order, exactly the 10 pending migrations —
   `010_message_delivery`, `012_church_operations`, `013_pastor_biography`, `014_client_role_lockdown`, `015_programme_promotion_audio`, `016_academy_ai_and_best_scores`, `017_announcement_revision`, `018_payments_google_auth_password_reset`, `019_service_and_visitor_integration`, `020_media_promotions` — each in its own transaction with its ledger row.
4. **Verify immediately, read-only:** ledger has 19 rows
   (`19` migrations); `public` holds 62 application
   tables; every table has `relrowsecurity = true`; `anon`/`authenticated` hold no grant on any table;
   the site's public pages and sign-in still work.
5. **Rollback.** Because each migration commits atomically with its ledger row, a failure leaves
   nothing behind — fix the cause and re-run. If a migration succeeded and must be undone, restore
   the step-2 dump into a fresh database and point `DATABASE_URL` at it; do **not** delete rows from
   `schema_migrations` to force a re-run, which would let a half-applied schema look migrated.

## 9. Reproducing this

```bash
npm i --no-save --package-lock=false embedded-postgres
python3 -m venv /tmp/pgenv && /tmp/pgenv/bin/pip install pgserver  # dump/restore tools
node scripts/staging/rehearsal.mjs    # writes docs/reviews/staging/latest.json
node --experimental-strip-types --no-warnings --import ./scripts/register.mjs scripts/staging/report.ts
```

Set `STAGING_PG_BIN` to use a specific PostgreSQL installation. The run refuses any host that is not
loopback, refuses `NODE_ENV=production`, and refuses any URL that looks like Supabase.
