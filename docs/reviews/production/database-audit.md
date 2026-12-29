# Production database audit (read-only)

**When:** the day of the staging rehearsal run recorded in
`docs/reviews/staging/latest.json`.
**How:** read-only queries through the Supabase connection (session pooler, TLS 1.3,
certificate verified). No write, no migration, no schema change, no data change, no
deployment. Nothing in this document was inferred: every figure comes from a query
whose result is quoted below.

> **Current procedure note — updated 2026-12-29:** the original figures below are
> historical snapshots, not the latest production counts. A separate read-only
> check on 2026-12-29 confirmed 37 public application tables, all owned by
> `postgres`, with RLS disabled and client SELECT grants still present on all 37.
> It also confirmed zero `supabase_admin`-owned objects in `public`. Hosted
> Supabase reserves that role; project owners cannot join it or change its default
> privileges. The corrected release code now protects `postgres` defaults and
> refuses release if the reserved role owns anything in `public`. PR #22 is
> already merged into `main`, but production traffic remains on the previous
> deployment until the ten migrations are safely released. No production write
> or migration was made by these checks.

## 1. Migration ledger

`SELECT name, applied_at FROM public.schema_migrations ORDER BY name` — **9 rows**:

| # | Migration | Applied (UTC) |
|---|---|---|
| 1 | `002_core` | 2026-12-07 11:06:32 |
| 2 | `003_engagement` | 2026-12-07 11:06:33 |
| 3 | `004_addenda` | 2026-12-07 11:06:34 |
| 4 | `005_content_integrity` | 2026-12-07 11:06:35 |
| 5 | `006_prayer_privacy` | 2026-12-07 11:06:37 |
| 6 | `007_owner_recovery` | 2026-12-07 11:06:38 |
| 7 | `008_event_media` | 2026-12-13 22:34:01 |
| 8 | `009_media_upload_sessions` | 2026-12-13 22:59:01 |
| 9 | `011_programme_confirmation` | 2026-12-24 02:34:24 |

This matches the rehearsal's expected production state exactly, name for name:
**`010_message_delivery`, `012_church_operations`, `013_pastor_biography` and
`014_client_role_lockdown` are not applied.** `001` has never existed; the ledger starts
at `002_core`. `011` was applied on its own, which is legitimate: it only adds columns to
`events` and shares no object with `010`.

## 2. Table inventory

`SELECT relname, relrowsecurity, relacl FROM pg_class ... WHERE relkind = 'r'` — **37
relations**: the **36** application tables listed in the migration inventory, plus
`schema_migrations`. Every name matches the rehearsal's production-shaped database, table
for table.

Absent, as expected: `attendance_sessions`, `attendance_records`, `visitor_records`,
`live_streams`, `faqs`, `giving_records`, `contact_message_notes`,
`contact_message_events`, `message_outbox`, `contact_message_write_failures`,
`pastor_biography_facts`, `pastor_biography_sections`, `pastor_biography_revisions`.

Also `SELECT count(*) FROM pg_policies WHERE schemaname = 'public'` → **0**, and
`pg_sequences` → **1** sequence, `pg_proc` in `public` → **0** functions.

## 3. `testimonies`, for the 012 preflight

| Check | Result |
|---|---|
| Rows | **0** |
| `author_name` column present | **no** |
| `status` column present | **no** |

So `012_church_operations` can add `author_name text NOT NULL`, set `status NOT NULL` and
add the `testimonies_status` CHECK without violating any existing row: there are none.
That is a property of today's data, not of the migration. Any database with testimony
rows must run the preflight query in the release runbook first.

## 4. The finding: the client roles can read production

`relacl` on **every one of the 37 relations** is:

```
postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres
```

and `relrowsecurity` is **false** on every table. In other words, this is not a marginal
gap: `anon` and `authenticated` hold ALL privileges on all 37 relations, and no table has
row level security enabled.

Proved rather than inferred, with a read-only transaction:

```sql
BEGIN READ ONLY;
SET LOCAL ROLE anon;
SELECT (SELECT count(*) FROM public.profiles)            AS anon_profiles,
       (SELECT count(*) FROM public.sessions)            AS anon_sessions,
       (SELECT count(*) FROM public.owner_recovery_codes) AS anon_owner_codes,
       (SELECT count(*) FROM public.contact_messages)    AS anon_contact_messages,
       (SELECT count(*) FROM public.prayer_requests)     AS anon_prayer_requests;
ROLLBACK
```

Result: `3 | 13 | 10 | 2 | 2`. The unauthenticated client role read **every** one of
those tables, including the owner's recovery codes, session records, contact messages and
prayer requests. (Counts only; no row content was read, selected or recorded.)

**Why the staging rehearsal did not find this in production:** it found exactly this in
its own production-shaped database — 34 of 36 tables readable through `anon` and
`authenticated` — and `014_client_role_lockdown` closes it. Production has never received
014, so production still carries the exposure.

**Exposure depends on the API keys.** The application itself connects with the database
owner role (`postgres`) over TLS; it does not use the Supabase Data API, and no anon key
is served to browsers by this codebase. The exposure is therefore reachable through the
project's REST endpoint by anyone holding the project's anon key, not by ordinary
visitors of the website. That difference changes the likelihood, not the severity: the
keys exist, are long-lived, and the grant is unconditional.

**The main branch contains the original `014_client_role_lockdown`; a follow-up hosted-Supabase correction is under review** — it will revoke
tables, sequences and functions from `anon` and `authenticated`, withdraws the matching
default privileges so new tables are born closed, and enables row level security on every
`public` table. The corrected version will revoke grants from client roles and PUBLIC, close future application defaults, enable RLS on each public table, and block if any object in `public` belongs to the reserved `supabase_admin` role. It is **not applied**. A fresh verified backup and a passing read-only preflight are still required before the owner approves any write.

## 5. What this audit did not do

- It did not read member rows, emails, phone numbers, password hashes or giving records.
- It did not change any setting, grant, policy, row or migration.
- It did not test the Data API with a key; the grant and the `SET ROLE` result are the
  evidence, and either alone is sufficient.

## 6. What the owner has to decide

Use the current ten-migration runbook, not the earlier four-migration sequence:
a fresh release check must pass with the database-owner connection, the backup must
be restored/compared and stored independently, and the owner must approve the
migration and deployment. PR #22 is already in `main`; do not promote its failing
production deployment until the schema and smoke tests are verified.

No production migration has been run, and none will be until the runbook's gates
and owner approval are complete.
