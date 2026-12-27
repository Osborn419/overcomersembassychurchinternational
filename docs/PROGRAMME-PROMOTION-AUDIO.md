# Programme promotion, editable programmes & audio publishing (migration 015)

Implemented on top of the existing programme read model (`mergeProgrammes`)
and the existing database-backed media store — no second programme source
and no new storage service.

## 31st Night Service is an ordinary editable programme

Migration `015_programme_promotion_audio` seeds
`31st-night-service-2026-12-31` as a published `events` row with the
confirmed details (31 Dec 2026, 19:20 → midnight 1 Jan 2027, Africa/Accra,
church venue). `mergeProgrammes` now gives **published records precedence**
over the confirmed overlay (same slug or same date+title), so editing that
row in `/admin/events` — title, times, description, venue, poster/media,
featured state, publication — updates the homepage, `/events`, the detail
page, calendar, sitemap and assistant with no code change. The overlay
entry remains only as the no-database preview fallback. Existing approval
governance is unchanged (Super Admin publishes; events administrators
submit for confirmation).

## Promotion & countdown

`events` gains `is_featured`, `promotion_starts_at`, `promotion_ends_at`,
`promotion_headline`. The poster is the promotional artwork. Featured +
in-window programmes lead the homepage featured card and are badged on
`/events`; the headline is shown on the homepage, list and detail pages.

`src/lib/countdown.ts` computes upcoming/live/completed from the real
start/end instants (never fabricated: a date-only programme renders no
countdown). `ProgrammeCountdown` ticks every second, is labelled for
screen readers (state changes announced once via a live region), and is
shown on the homepage, `/events` cards and programme detail pages.

## Audio library

`audio_recordings` (migration 015) stores metadata; bytes reuse
`media_assets` as `audio` assets through the existing chunked-upload
pipeline (MP3/M4A/WAV/Ogg sniffed from magic bytes, 60 MB limit).
Permissions: `audio.manage` (upload/edit/replace/preview/organise) and
`audio.publish` (publish/unpublish/delete), granted to Media and Content
Administrators (plus Super Admin). A recording links to at most one
sermon, teaching or programme. Unpublished audio and covers are refused
by `/media/[id]/…` to everyone except `audio.manage` holders previewing
in `/admin/audio`.

Public surfaces: `/audio` library, the sermons page, sermon detail,
teaching detail and programme detail ("Listen again"). The player has
play/pause, ±15s, a seek slider, time display, a decorative waveform and
equalizer bars that stop under `prefers-reduced-motion`, and no autoplay.

## Proof

- `npm test` — incl. `src/lib/countdown.test.ts`, `src/lib/audio.test.ts`
  (validation, permissions, publish lifecycle, 31st Night editability
  against real PGlite), and the updated migration table-count assertion.
- `node … scripts/prove-audio-publishing.ts [--leave-published]` —
  end-to-end administrator → publish → public-read-model proof.
- `npm run typecheck`, `npm run build`.

Production note: migration 015 must be applied with `npm run db:migrate`
in the normal release step; nothing here migrates or writes production
data automatically.
