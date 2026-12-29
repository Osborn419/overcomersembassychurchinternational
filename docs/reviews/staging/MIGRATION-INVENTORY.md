# Migration inventory

Generated from `src/lib/db/schema.ts` for the run that began 2026-12-28T23:25:43.444Z. The production
applied list and table list are a recorded baseline **observed read-only on
2026-12-03**; this rehearsal did not re-read or contact production. Nothing
was written, migrated or changed there. Re-read the baseline before any real release.

> **Hosted Supabase note (2026-12-29):** migration 014 closes `postgres` and the connected migration identity; it does not alter the reserved `supabase_admin` defaults. The release gate blocks if that role owns an object in `public`. The historical applied/table baseline below still needs fresh verification at release time.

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
| 13 | `014_client_role_lockdown` | — | yes | yes; closes `postgres` defaults; blocks if reserved `supabase_admin` owns a public object | **pending in baseline** |
| 14 | `015_programme_promotion_audio` | `audio_recordings` | yes | yes | **pending in baseline** |
| 15 | `016_academy_ai_and_best_scores` | `quiz_best_scores` | yes | yes | **pending in baseline** |
| 16 | `017_announcement_revision` | — | no | no | **pending in baseline** |
| 17 | `018_payments_google_auth_password_reset` | `giving_categories`, `payment_transactions`, `payment_webhook_events`, `external_identities`, `oauth_transactions`, `password_reset_tokens`, `mfa_pending_logins` | yes | yes | **pending in baseline** |
| 18 | `019_service_and_visitor_integration` | — | no | no | **pending in baseline** |
| 19 | `020_media_promotions` | `promotion_campaigns`, `promotion_placements` | yes | yes | **pending in baseline** |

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
17. `018_payments_google_auth_password_reset`
18. `019_service_and_visitor_integration`
19. `020_media_promotions`

Three dependencies are worth stating because they are the ones an operator could get wrong:

1. **`010_message_delivery` closes the tables it creates.** It must run before any migration that creates a
   table, or that table is born with Supabase's default grants. Migrations after it create tables
   (012, 013, 015, 016, 018 and 020), and each of those closes what it creates. **014_client_role_lockdown
   then closes everything that predates it**; later table-creating steps repeat that protection.
2. **`010` and `011` are independent**, which is why production can legitimately hold 011 without
   010. `010` adds columns to `contact_messages` and creates its own four tables; `011` only adds
   columns to `events`. Neither names an object the other creates. The recorded baseline is missing
   `contact_messages.reference`, so 010's `ADD COLUMN IF NOT EXISTS` will add it.
3. **`012_church_operations` tightens `testimonies`**: it adds `author_name`, sets it `NOT NULL`,
   sets `status NOT NULL` and adds a status CHECK. In the recorded baseline the table holds **0 rows**
   and has no `author_name` column, but it would fail on a deployment with rows. Re-check the live
   table and run the preflight query in the rehearsal report before applying 012 anywhere else.

## Recorded production baseline (observed 2026-12-03)

- Applied: `002_core`, `003_engagement`, `004_addenda`, `005_content_integrity`, `006_prayer_privacy`, `007_owner_recovery`, `008_event_media`, `009_media_upload_sessions`, `011_programme_confirmation`
- Pending: `010_message_delivery`, `012_church_operations`, `013_pastor_biography`, `014_client_role_lockdown`, `015_programme_promotion_audio`, `016_academy_ai_and_best_scores`, `017_announcement_revision`, `018_payments_google_auth_password_reset`, `019_service_and_visitor_integration`, `020_media_promotions`
- Tables in `public` (ledger excluded): **36**
- Pending relative to that baseline: 10
- Expected after applying those migrations: **62**

**018_payments_google_auth_password_reset** adds the seven payments/Google-auth tables, makes
`profiles.password_hash` nullable for Google-created members, and widens the giving status set for
online transaction outcomes. It enables RLS and revokes client roles on every new table. It creates
no provider account or credential and does not enable live checkout.

**019_service_and_visitor_integration** adds consent/contact and register-link fields plus an index;
it creates no table. Its service-day updates match only the two exact legacy seeded rows and leave
all confirmed times unchanged. Inspect matching rows before applying it to any non-seeded database.

**020_media_promotions** adds `promotion_campaigns` and `promotion_placements`, with RLS and
client-role revocation on both. The full array retains `016` and `017` in their existing positions;
`018` is immediately before `019`, and `020` follows `019`. Thus the coordinated chain is
**015 → 018 → 019 → 020**, without renumbering any migration. The earlier combined disposable check
is recorded in `COMBINED-MIGRATION-018-020.md`; this consolidated run's result is recorded in
`STAGING-REHEARSAL.md`. Release still requires every check to pass and a fresh live-ledger review.

The rehearsal rebuilt the recorded baseline from the migration history and got the same
**36** tables, table for table — which is the evidence that the
history is a faithful stand-in for the real schema.
