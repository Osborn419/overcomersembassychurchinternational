# Coordinated migration check — 015, 018, 019 and 020

**Recorded:** 2026-12-28T21:40:24Z

**Result:** **passed** — disposable loopback PostgreSQL only; no production connection, migration, data change or deployment.

## Scope

PR #40's own rehearsal applies its 18-migration inventory through `020_media_promotions` (64/64 checks; see `STAGING-REHEARSAL.md` and `latest.json`). Payments remains separate in PR #39. To check the order operators must use if both branches are released, a separate temporary harness applied the exact migration SQL from:

- PR #40 working tree used for this check, including the new `020_media_promotions` change. The previously pushed head was `a6c43f9bd9c474f75a134cd594fb110d22b8706f`, which did not include 020;
- PR #39 head: `ae843b48f5bdfbc57443c039e6f879d56d60987c`, migration `018_payments_google_auth_password_reset`.

The harness did not merge, cherry-pick, rename or commit either branch's code.

## Observed result

- Ordered chain: `015_programme_promotion_audio` → `018_payments_google_auth_password_reset` → `019_service_and_visitor_integration` → `020_media_promotions`.
- **19 migrations** applied in that order and then every migration re-executed cleanly.
- **62 application tables** created, including the audio, payment/auth and promotion tables.
- Every application table had row-level security enabled.
- Sampled anonymous reads of `payment_transactions` and `promotion_campaigns` were denied.
- The temporary cluster and database were removed afterwards.

This is a coordination check, not a claim that PR #39 is merged or that its payments implementation is part of PR #40. The recorded production baseline remains the separately dated fixture in `MIGRATION-INVENTORY.md`; it must be re-read before any real release.
