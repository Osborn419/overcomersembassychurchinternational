# Announcement and homepage highlight validation — 2026-12-28

Local production-mode validation only. No production database, migration, or deployment was touched.

## Rendered checks

- A long published announcement was inserted into the isolated local PGlite database.
- The public homepage was rendered at 1440 px and 390 px with a real Chromium browser.
- The complete seven-line announcement body matched the stored text exactly, including intentional line breaks and the long URL.
- `white-space: pre-wrap` was active; the announcement body had no horizontal overflow and the document had no sideways scroll at either width.
- The three homepage highlights were present and linked to `/sermons`, `/academy`, and `/about`; the old “6 teachings / 6 quizzes / 1 global family” text was absent.

## Artifacts

- `desktop-announcement.png`
- `mobile-announcement.png`
- `desktop-highlights.png`
- `mobile-highlights.png`

## Commands

- Full suite: `npm test` — 833 passed, 0 failed, 0 skipped.
- Types: `npm run typecheck` — passed.
- Build: `npm run build` with isolated local PGlite settings — passed.
- Existing mobile-layout script: every layout assertion passed; its console-error gate reported pre-existing `ERR_SSL_PROTOCOL_ERROR` prefetch attempts to `https://127.0.0.1:3000/login...` in this local preview environment.
