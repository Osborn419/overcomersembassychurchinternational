# Migration release 010, 012, 013, 014

**Not yet applied to production.** This is the procedure to apply them, and the
procedure to undo the release if it goes wrong. Nothing here is a suggestion: every
step has a fail-closed check, and a step that fails stops the release.

## What the release contains

| Migration | What it adds | Why it cannot be skipped |
|---|---|---|
| `010_message_delivery` | `contact_message_notes`, `contact_message_events`, `message_outbox`, `contact_message_write_failures`; four columns on `contact_messages`; RLS on its own tables | The contact inbox, message notes and delivery queue are built on these tables |
| `012_church_operations` | `attendance_sessions`, `attendance_records`, `visitor_records`, `live_streams`, `faqs`, `giving_records`; testimony moderation columns and CHECK | Attendance, visitors, giving, live streaming and the FAQ/testimony pages read them |
| `013_pastor_biography` | `pastor_biography_facts`, `pastor_biography_sections`, `pastor_biography_revisions` | `/about/pastor` and the biography approval workflow |
| `014_client_role_lockdown` | Schema-wide `REVOKE` from `anon` and `authenticated`, default-privilege withdrawal, RLS on every `public` table | Production currently lets the client roles read every table, including `profiles`, `sessions` and `owner_recovery_codes` (`docs/reviews/production/database-audit.md`) |

Order is fixed by the `MIGRATIONS` array: `010` before `012` before `013` before `014`.
`014` must be last, because it is what makes "no table is born exposed" true for
anything a later migration creates.

## 0. Preflight (read-only)

```bash
DATABASE_URL='<production URL>' npm run db:release-check
```

Expect `GO`, with the nine-record ledger, four pending migrations, and a note that
tables are still exposed. `NO-GO` prints the blocker and the release stops.

If it reports `testimonies-null-author`, `testimonies-bad-status` or
`testimonies-status-exists`, do not edit the migration: fix the data (or remove the
duplicate constraint from the database after recording why), then re-run the check.

Also confirm the project is not paused, and that the app is currently serving pages.

## 1. A verified backup, before anything else

Run the single operator command on the owner's machine:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\backup-production.ps1 -Destination 'C:\OECI\backups' -AllowSystemDrive
```

It dumps, encrypts (AES-256, headers encrypted), writes and re-verifies a SHA-256,
proves a wrong passphrase is rejected, restores into a disposable cluster, compares
tables, row counts, row digests, RLS flags, grants, policies, constraints, sequences
and the migration ledger, then cleans up and writes a report.

**Do not continue unless the run ends `BACKUP PASSED`.** Then copy the `.7z` and its
`.sha256` to storage that is not this computer, and sign the report. The report says
`independent storage: no` until that is done, and it is right.

## 2. Apply the migrations

```bash
DATABASE_URL='<production URL>' npm run db:migrate
```

The runner applies each pending migration in one transaction that also inserts its
ledger row, so a failure leaves nothing behind and the ledger stays truthful. It
applies exactly the pending set — no manual SQL, no partial file.

Expected: four migrations applied, each recorded once.

## 3. Verify (read-only)

```bash
DATABASE_URL='<production URL>' npm run db:release-check
```

Expect `GO`, `pending: (none)`, thirteen ledger entries, and
`exposed to anon/authenticated: 0`.

Then, in SQL, confirm the properties the rehearsal proved:

```sql
-- every public table has row level security on
SELECT count(*) FILTER (WHERE NOT relrowsecurity) AS without_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r';

-- no table is granted to a client role
SELECT count(*) AS exposed
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r'
   AND (has_table_privilege('anon', c.oid, 'SELECT')
     OR has_table_privilege('authenticated', c.oid, 'SELECT'));

-- the application's own role still works
SELECT count(*) FROM public.profiles;
```

All three must return 0, 0 and a number.

Finally, load the site: `/`, `/about/pastor`, `/faq`, `/live`, `/testimonies`, sign in,
open `/admin` and one admin workflow. A page that fails here is a real failure: the
application connects as the table owner, so `014` is not a valid explanation.

## 4. Rollback

There are no down-migrations, deliberately. Two honest options:

1. **The release failed part-way.** Each migration is atomic with its ledger row, so
   nothing from the failed migration exists. Fix the cause, re-run `npm run db:migrate`.
2. **The release succeeded but must be undone.** Restore the step-1 archive into a new
   database and point `DATABASE_URL` at it. The restore has been proven to reproduce
   the source exactly, which is why it is the rollback.

Never delete rows from `schema_migrations` to force a re-run: that hides a half-applied
schema rather than undoing it.

## 5. What to watch afterwards

- The contact form still creates messages (`contact_messages` gains columns, so an old
  insert path is the most likely breakage).
- `/about/pastor`, `/faq`, `/live`, `/testimonies` render the empty states rather than
  500s, because their tables exist but are empty.
- The owner can still sign in and the MFA gate still applies.
- No `permission denied for table` appears in the host's logs: that would mean a
  server-side query is running as a client role, which the application never does.
