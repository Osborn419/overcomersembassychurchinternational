# Migration inventory

Generated from `src/lib/db/schema.ts` for the run that began 2026-12-28T20:10:11.481Z. The production
applied list and table list are a recorded baseline **observed read-only on
2026-12-03**; this rehearsal did not re-read or contact production. Nothing
was written, migrated or changed there. Re-read the baseline before any real release.

Migrations are applied **in array order** and tracked by **name** in `schema_migrations`.
The numbers are labels, not a sort key: they must never be renumbered, because the ledger
records names. `001` does not exist — the ledger starts at `002_core`.

| # | Migration | Tables it creates | Enables RLS | Revokes client roles | Recorded baseline |
|---|---|---|---|---|---|
| 1 | `002_core` | `settings`, `profiles`, `sessions`, `roles`, `permissions_catalogue`, `activity_log`, `branches`, `service_times`, `ministries`, `pages`, `testimonies`, `teachings`, `quizzes`, `questions`, `attempts`, `attempt_answers`, `monthly_scores`, `recognition_cycles`, `achievements` | no | no | in baseline |
| 2 | `003_engagement` | `sermon_series`, `sermons`, `media_links`, `events`, `event_registrations`, `announcements`, `notifications`, `visit_requests`, `prayer_requests`, `giving_channels`, `contact_messages`, `teaching_progress` | no | no | in baseline |
| 3 | `004_addenda` | — | no | no | in baseline |
| 4 | `005_content_integrity` | — | no | no | in baseline |
| 5 | `006_prayer_privacy` | — | no | no | in baseline |
| 6 | `007_owner_recovery` | `owner_recovery_codes` | no | no | in baseline |
| 7 | `008_event_media` | `media_assets`, `event_media` | no | no | in baseline |
| 8 | `009_media_upload_sessions` | `media_upload_sessions`, `media_upload_chunks` | no | no | in baseline |
| 9 | `010_message_delivery` | `contact_message_notes`, `contact_message_events`, `message_outbox`, `contact_message_write_failures` | yes | yes | **pending in baseline** |
| 10 | `011_programme_confirmation` | — | no | no | in baseline |
| 11 | `012_church_operations` | `attendance_sessions`, `attendance_records`, `visitor_records`, `visitor_visits`, `visitor_follow_ups`, `live_streams`, `faqs`, `giving_records` | yes | yes | **pending in baseline** |
| 12 | `013_pastor_biography` | `pastor_biography_facts`, `pastor_biography_sections`, `pastor_biography_revisions` | yes | yes | **pending in baseline** |
| 13 | `014_client_role_lockdown` | — | yes | yes | **pending in baseline** |
| 14 | `015_programme_promotion_audio` | `audio_recordings` | yes | yes | **pending in baseline** |
| 15 | `016_academy_ai_and_best_scores` | `quiz_best_scores` | yes | yes | **pending in baseline** |
| 16 | `017_announcement_revision` | — | no | no | **pending in baseline** |
| 17 | `019_service_and_visitor_integration` | — | no | no | **pending in baseline** |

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
17. `019_service_and_visitor_integration`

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

## Recorded production baseline (observed 2026-12-03)

- Applied: `002_core`, `003_engagement`, `004_addenda`, `005_content_integrity`, `006_prayer_privacy`, `007_owner_recovery`, `008_event_media`, `009_media_upload_sessions`, `011_programme_confirmation`
- Pending: `010_message_delivery`, `012_church_operations`, `013_pastor_biography`, `014_client_role_lockdown`, `015_programme_promotion_audio`, `016_academy_ai_and_best_scores`, `017_announcement_revision`, `019_service_and_visitor_integration`
- Tables in `public` (ledger excluded): **36**
- Pending relative to that baseline: 8
- Expected after applying those migrations: **53**

**019_service_and_visitor_integration** adds consent/contact and register-link fields plus an index;
it creates no table. Its service-day updates match only the two exact legacy seeded rows and leave
all confirmed times unchanged. Inspect matching rows before applying it to any non-seeded database.

The rehearsal rebuilt the recorded baseline from the migration history and got the same
**36** tables, table for table — which is the evidence that the
history is a faithful stand-in for the real schema.
