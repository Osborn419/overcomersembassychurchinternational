# Migration inventory

Generated from `src/lib/db/schema.ts` for the run that began 2026-12-25T22:31:48.275Z. Production's
applied list and table list were read **read-only** through the Supabase connection on the day of
the run; nothing was written, migrated or changed there.

Migrations are applied **in array order** and tracked by **name** in `schema_migrations`.
The numbers are labels, not a sort key: they must never be renumbered, because the ledger
records names. `001` does not exist — the ledger starts at `002_core`.

| # | Migration | Tables it creates | Enables RLS | Revokes client roles | Production |
|---|---|---|---|---|---|
| 1 | `002_core` | `settings`, `profiles`, `sessions`, `roles`, `permissions_catalogue`, `activity_log`, `branches`, `service_times`, `ministries`, `pages`, `testimonies`, `teachings`, `quizzes`, `questions`, `attempts`, `attempt_answers`, `monthly_scores`, `recognition_cycles`, `achievements` | no | no | applied |
| 2 | `003_engagement` | `sermon_series`, `sermons`, `media_links`, `events`, `event_registrations`, `announcements`, `notifications`, `visit_requests`, `prayer_requests`, `giving_channels`, `contact_messages`, `teaching_progress` | no | no | applied |
| 3 | `004_addenda` | — | no | no | applied |
| 4 | `005_content_integrity` | — | no | no | applied |
| 5 | `006_prayer_privacy` | — | no | no | applied |
| 6 | `007_owner_recovery` | `owner_recovery_codes` | no | no | applied |
| 7 | `008_event_media` | `media_assets`, `event_media` | no | no | applied |
| 8 | `009_media_upload_sessions` | `media_upload_sessions`, `media_upload_chunks` | no | no | applied |
| 9 | `010_message_delivery` | `contact_message_notes`, `contact_message_events`, `message_outbox`, `contact_message_write_failures` | yes | yes | **pending** |
| 10 | `011_programme_confirmation` | — | no | no | applied |
| 11 | `012_church_operations` | `attendance_sessions`, `attendance_records`, `visitor_records`, `visitor_visits`, `visitor_follow_ups`, `live_streams`, `faqs`, `giving_records` | yes | yes | **pending** |
| 12 | `013_pastor_biography` | `pastor_biography_facts`, `pastor_biography_sections`, `pastor_biography_revisions` | yes | yes | **pending** |
| 13 | `014_client_role_lockdown` | — | yes | yes | **pending** |
| 14 | `015_programme_promotion_audio` | `audio_recordings` | yes | yes | **pending** |
| 15 | `016_academy_ai_and_best_scores` | `quiz_best_scores` | yes | yes | **pending** |
| 16 | `017_announcement_revision` | — | no | no | **pending** |
| 17 | `018_payments_google_auth_password_reset` | `giving_categories`, `payment_transactions`, `payment_webhook_events`, `external_identities`, `oauth_transactions`, `password_reset_tokens`, `mfa_pending_logins` | yes | yes | **pending** |

*Neither `015`, `016`, `017` nor `018` has been applied to production or any preview database — all four remain pending until the combined release.*

## Re-checked against the code (2026-12-27, release integration)

The pending names were re-derived from `MIGRATIONS` in `src/lib/db/schema.ts` and match this
table exactly: `010_message_delivery`, `012_church_operations`, `013_pastor_biography`,
`014_client_role_lockdown`, `015_programme_promotion_audio`, `016_academy_ai_and_best_scores`,
`017_announcement_revision`, `018_payments_google_auth_password_reset`.
Nothing was applied, and production was not contacted for this check — it reads the repository.

**`018_payments_google_auth_password_reset` (added 2026-12-28, payments/Google-auth workstream)**
adds seven tables (`giving_categories`, `payment_transactions`, `payment_webhook_events`,
`external_identities`, `oauth_transactions`, `password_reset_tokens`, `mfa_pending_logins`), makes
`profiles.password_hash` nullable for Google-created members, widens `giving_records.status` to
cancelled/expired/refunded, and seeds the default giving categories. It enables RLS on every table
it creates and revokes the Supabase client roles, like 015/016. It remains **pending** until the
combined release and must not be applied outside it; no provider credential or live checkout is
created by applying it.

**`017_announcement_revision` (added 2026-12-28)** adds one column, `announcements.revision`
(`integer NOT NULL DEFAULT 0`), plus its `>= 0` CHECK. It is additive and read-only in effect: no
existing row is rewritten, no table is created, and no announcement's content changes. Existing
rows read as revision 0, which is exactly how they behaved before. The column exists so the public
announcement pop-up can tell an unchanged announcement from an edited one — see
`src/lib/announcements/popup-dismissal.ts`. It remains **pending** until the combined release and
must not be applied outside it.

One row above was wrong, and is corrected here: **`012_church_operations` creates eight tables, not
six.** `visitor_visits` (the visit history, with its `UNIQUE (visitor_id, visited_on)` one-visit-per-day
constraint) and `visitor_follow_ups` (the follow-up task list) were missing from the original row.
`docs/runbooks/migration-release-010-014.md` listed all eight correctly, so the two documents had
drifted apart. The omission matters operationally: the visitor register workflows
(`scripts/prove-visitors.ts`, `visitor-screenshots.yml`) exercise both tables, and a release run
that expected six would have treated two created tables as unexpected drift.

Statement counts re-read from each migration's SQL, for the record:

| Migration | `CREATE TABLE` | `ENABLE ROW LEVEL SECURITY` | `REVOKE` |
|---|---|---|---|
| `010_message_delivery` | 4 | 5 | 4 |
| `012_church_operations` | 8 | 9 | 1 |
| `013_pastor_biography` | 3 | 3 | 1 |
| `014_client_role_lockdown` | 0 | 1 | 5 |
| `015_programme_promotion_audio` | 1 | 1 | 1 |
| `016_academy_ai_and_best_scores` | 1 | 1 | 1 |
| `017_announcement_revision` | 0 | 0 | 0 |
| `018_payments_google_auth_password_reset` | 7 | 7 | 1 |

`012` also carries the `testimonies` tightening described below (`author_name`, the status CHECK and
the backfill), which is why its preflight row count must be read before it is applied anywhere:
production's `testimonies` held 0 rows on the day this inventory was generated, and that is the only
reason the `NOT NULL` steps are safe.

The read-only go/no-go procedure for these seven is `DATABASE_URL=... npm run db:release-check`
(`docs/runbooks/migration-release-010-014.md`); it never writes, never migrates, and exits 0 for GO,
1 for NO-GO and 2 when the ledger cannot be read.

## Order and dependencies

The order below is the order in `MIGRATIONS`; the runner applies it exactly.

1. `002_core`
2. `003_engagement`
3. `004_addenda`
4. `005_content_integrity`
5. `006_prayer_privacy`
6. `007_owner_recovery`
7. `008_event_media`
8. `009_media_upload_sessions`
9. `010_message_delivery`
10. `011_programme_confirmation`
11. `012_church_operations`
12. `013_pastor_biography`
13. `014_client_role_lockdown`
14. `015_programme_promotion_audio`
15. `016_academy_ai_and_best_scores`
16. `017_announcement_revision`

Three dependencies are worth stating because they are the ones an operator could get wrong:

1. **`010_message_delivery` is the RLS step.** It must run before any migration that creates a
   table, or that table is born with Supabase's default grants. Migrations after it create tables
   (012, 013), and each of those closes what it creates. **014 then closes everything else**,
   which is what the staging rehearsal proved was still open.
2. **`010` and `011` are independent**, which is why production can legitimately hold 011 without
   010. `010` adds columns to `contact_messages` and creates its own four tables; `011` only adds
   columns to `events`. Neither names an object the other creates. Production is missing
   `contact_messages.reference`, so 010's `ADD COLUMN IF NOT EXISTS` will add it.
3. **`012_church_operations` tightens `testimonies`**: it adds `author_name`, sets it `NOT NULL`,
   sets `status NOT NULL` and adds a status CHECK. That is safe on production today — the table
   holds **0 rows** and has no `author_name` column — but it would fail on a deployment with rows.
   The preflight query in the rehearsal report must be run before applying 012 anywhere else.

## Production state (read-only, same day as this run)

- Applied: `002_core`, `003_engagement`, `004_addenda`, `005_content_integrity`, `006_prayer_privacy`, `007_owner_recovery`, `008_event_media`, `009_media_upload_sessions`, `011_programme_confirmation`
- Pending: `010_message_delivery`, `012_church_operations`, `013_pastor_biography`, `014_client_role_lockdown`, `015_programme_promotion_audio`, `016_academy_ai_and_best_scores`
- Tables in `public` (ledger excluded): **36**
- Expected after applying the pending five: **50**

The rehearsal rebuilt the production state from the migration history and got the same
**36** tables, table for table — which is the evidence that the
history is a faithful stand-in for the real schema.

> **Snapshot, not a live list.** The bullets above are the state read on the day of the
> 2026-12-25 run and are deliberately left as they were recorded. `017_announcement_revision`
> was added on 2026-12-28, after that run, so it is **not** in the "Pending" line above.
> The release that is actually pending today is the **seven** migrations
> `010, 012, 013, 014, 015, 016, 017` — see `RELEASE_MIGRATIONS` in
> `src/lib/db/release-check.ts` and the runbook
> `docs/runbooks/migration-release-010-014.md`, which are the living sources. Production's
> applied list is unchanged: still the nine migrations above. The current schema
> inventory has **16** migrations and **53** public tables excluding the ledger
> (36 + 4 + 8 + 3 + 1 + 1); the historical projection of 50 is not a current check.
