# Final quality and functionality review

Date: 14 December 2026 · Commit reviewed: `9e5ed32` (production) · Review branch:
`arena/56f524f6-overcomersembassychurchinterna`

## How this was tested

Two environments, kept apart on purpose:

- **Production build, served locally** — `next build && next start` on port 3100 against a real
  PostgreSQL (PGlite) database, driven by a headless browser at 1440×1000 and 390×844. This is the
  same code and the same server as production, without the deployment.
- **Production itself** — the `Production smoke test` workflow (`49180110143`, green on `9e5ed32`)
  and the `Production upload proof` workflow (`49179513380`, green), both run from GitHub against
  `https://overcomers-embassy-church.vercel.app`.

Because a Function cannot receive a body above ~4.5 MB, the media path in particular can only be
proved on the deployed site; that proof is recorded in `docs/PRODUCTION-VERIFICATION.md`.

Nothing was deployed or merged as part of this review. Two copy fixes were made in the working
tree and are described in §4.

## Verdict

| # | Item | Result |
| --- | --- | --- |
| 1 | Event media, admin → save → reload → public page | **Passes** on the production build locally; live-DB screenshots captured. Not yet exercised on the production domain (§7) |
| 2 | AI assistant provider | **Recommendation written**, nothing purchased or enabled. Production still fails closed with 503 |
| 3 | Tutorial | **Revision plan written**; the published tour continues to play and is byte-identical to the committed file |
| 4 | About accuracy | **Checked sentence by sentence**; two contradictions found and fixed |
| 5 | Mobile, 390 px, seven pages | **Passes**: no horizontal overflow, no broken images, no console errors |
| 6 | Media authorisation and visitor separation | **Passes**: 16 checks at the API and page level |
| 7 | Report | This document |

## 1. Event media, end to end

Temporary content was used throughout and is named as such: **TEST — Media Check (temporary)**,
venue “Test venue — not a real service”, summary “Temporary event used only to verify media. Not a
church service.” The second programme, **TEST — Draft Check (temporary)**, was never published.

| Step | Result |
| --- | --- |
| Super Administrator opens `/admin/events` and fills a new programme | Form accepted |
| Poster uploaded through the browser (**5,612,388 bytes**, over the 4.5 MB a single request may carry) | Uploaded in 3 MB parts, preview shown |
| Two photographs added (231,061 and 134,572 bytes) | Both accepted |
| Video added (5,698,835 bytes) | Uploaded in parts, player shown |
| Published and saved | “Event saved.” |
| Editor reopened from the list and reloaded | Poster, both photographs and the video all still there, same asset ids |
| Public page (`/events/test-media-check-temporary-…`) | 200; poster, 2 photographs and the video present |
| Playback | Video started (`currentTime` advanced, `readyState` 4), byte ranges served |
| Same page at 390 px | No overflow, all images decoded |
| Draft programme | Not in `/events`, no public address published |

Evidence: `/tmp/review/event/admin-after-reload.png`, `/tmp/review/event/public-desktop.png`,
`/tmp/review/event/public-mobile.png` (regenerated on every run of `.tmp-tools/review-run.mjs`,
which is not committed).

## 2. AI assistant

The assistant is present, guarded and honest; in production it is **not answering**, because no
provider key exists (`configured: false`, HTTP 503 with a plain explanation). Grounding and
refusal behaviour are unchanged. The recommendation — cheapest safe option, exact environment
variables, spend ceiling, rotation and rollback — is in
[`ai-provider-options.md`](./ai-provider-options.md). Nothing was bought, no key was created, and
neither the site nor this review contains key material.

## 3. Tutorial

Published and healthy: 39,979,349 bytes, H.264 1080p, 5:17.9, 77 caption cues, byte ranges working,
SHA-256 identical to the committed file. It predates the About facts card and does not show the
event media process.

The revision plan is in [`tutorial-revision-plan.md`](./tutorial-revision-plan.md). It keeps the
narrator and the existing audio for unchanged chapters, adds one still to chapter 4, adds an event
media chapter filmed from a real, clearly labelled temporary programme, and defers the assistant
chapter until production can genuinely answer. It also flags a real gap: the video assembly
pipeline lives outside the repository, so the tour cannot currently be rebuilt from the codebase.

## 4. About page accuracy

Checked sentence by sentence against the supplied facts. Two problems were found and fixed:

1. **Doctrine section promised a document it did not show.** “We teach from a published, public
   Christian document” appeared with nothing after it, and “we hold the historic Christian faith”
   is a claim the church had not supplied. It now says plainly that no statement of faith has been
   supplied and that the section stays empty until the church approves its own wording.
2. **“To be supplied” contradicted the vision above it**, listing “Vision, mission & beliefs” while
   the three aims are quoted in the Head Pastor's words higher up the page. It now reads “Approved
   vision, mission & beliefs statement”, with a note distinguishing the quoted aims from the formal
   statement that is still awaited.

Confirmed present and correct: name, Head Pastor, motto, venue and Plus Code, both service times in
Ghana time, telephone, WhatsApp, email, the three vision aims (aim 3 published in the wording the
church owner authorised, “To bring hope to the hopeless.”, with the recorded phrase preserved
internally), the Word of Faith quotation, and the explicit statement that no mission statement is
published. Nothing invents a biography, a history, a mission or a doctrine. The full table, plus the
editorial sentences the church may want to confirm, is in
[`about-accuracy-audit.md`](./about-accuracy-audit.md).

## 5. Mobile review at 390 px

Production build, 390×844, device pixel ratio 2, touch enabled.

| Page | Status | Horizontal overflow | Broken images | Height |
| --- | --- | --- | --- | --- |
| `/` | 200 | none | 0 | 9,665 px |
| `/about` | 200 | none | 0 | 6,334 px |
| `/events` | 200 | none | 0 | 5,061 px |
| `/giving` | 200 | none | 0 | 4,222 px |
| `/contact` | 200 | none | 0 | 3,986 px |
| `/services` | 200 | none | 0 | 2,930 px |
| `/help` | 200 | none | 0 | 24,703 px |

Also checked: the menu button is a 44×44 target and opens a full-screen menu whose links are all
large; the contact form renders four fields and a submit button; no console errors on any page; no
development overlay in the built app (the “1 Issue” badge seen in the dev server is Next.js's
development indicator and is absent from the build).

Contact sheet of the seven pages: [`mobile-390.jpg`](./mobile-390.jpg).

Two layout observations, neither a defect that blocks a visitor:

- The floating **“Ask”** button sits over the bottom-right corner of the content on every page. Text
  scrolls past it and remains readable, but on a narrow screen it does cover a line at a time. If
  the assistant is switched on, consider hiding it while scrolling or lifting it above the content
  inset.
- Footer links are 15–20 px tall, under the 24 px target the WCAG 2.2 guidelines prefer. They are
  comfortably spaced, so they pass the spacing exception, but giving them a little vertical padding
  would be a cheap improvement.

## 6. Authorisation and visitor separation

Checked against the running production build with real sessions for each kind of account.

| Actor | Attempt, attempt | Result |
| --- | --- | --- |
| Visitor | `GET /admin` | 307 → `/login?next=%2Fadmin` |
| Visitor | `GET /portal` | 307 → `/login?next=%2Fportal` |
| Visitor | `GET /admin/events` | 307 → sign-in |
| Visitor | `POST /api/admin/media/upload` | **401** “Sign in to upload media.” |
| Visitor | delete an asset | **401** |
| Member | `GET /admin` | 307 → `/portal?denied=admin` |
| Member | `POST /api/admin/media/upload` | **403** super administrator only |
| Member | delete an asset | **403** |
| Events administrator | `GET /admin/events` | 200 — the role may manage programmes |
| Events administrator | upload or delete media | **403** |
| Super admin without two-step verification | `GET /admin` | 307 → `/account/security?required=1` |
| Super admin without two-step verification | upload media | **403** “Two-step verification must be enabled…” |
| Admin who must change password | `GET /admin` | 307 → `/account/password?first=1` |
| Admin who must change password | upload media | **403** “Set your own password before uploading media.” |
| Super admin | `GET /admin` | 200 |
| Super admin | delete a poster still used by a saved event | **409** “That file is still used by a saved event, so it has been kept.” |

The rule itself is in one place (`src/lib/media/guard.ts`) and is applied by every media route, so
a new route cannot be written with a different opinion. Upload sessions are bound to the admin who
opened them; one administrator cannot write into another's upload (proved by the unit tests and the
production proof). Media for an unpublished programme is never listed, and its page is not published.

## 7. Production versus local

| Claim | Where it was tested |
| --- | --- |
| Deployed site serves every public page, refuses private ones, serves the tour with ranges, refuses an anonymous upload | **Production** — smoke `49180110143` |
| Files above 4.5 MB upload through parts, arrive byte-identical, serve ranges; unknown ids and abandoned uploads are refused | **Production** — upload proof `49179513380` |
| Anonymous chunk endpoint is 401; About carries the confirmed facts | **Production** — same smoke run |
| Admin creates a programme, uploads poster, photographs and video, saves, reloads, and the public page shows them | **Local production build** against a real database |
| Draft programmes stay invisible; member, events admin, unverified-MFA admin and must-change-password admin are all refused media access | **Local production build** against a real database |
| Mobile layout, menu, form, no console errors | **Local production build** |
| Assistant honesty (503, refusals, no key material) | **Production** — smoke run |

## Still incomplete

1. **No production programme carries media yet.** Production has one real event and no media on
   it, and a test poster was deliberately not put on the church's live event page. The first real
   upload will be the first production exercise of the event-media path; the mechanism it depends
   on is already proved in production.
2. **The assistant is unconfigured.** Until the church supplies a provider key it answers 503 —
   correct, but not useful to a visitor. See the recommendation.
3. **The tutorial is not re-cut.** The plan is written; the assistant chapter cannot be filmed
   until the assistant can answer, and the pipeline should be moved into the repository first.
4. **The “Ask” button overlaps content on mobile** and footer link targets are slightly small. Both
   are cosmetic; neither was changed in this review to avoid an unapproved design change.

## Reproducing this review

```bash
# production build, local, real database
OECI_ALLOW_PGLITE=1 NEXT_PUBLIC_SITE_URL=http://127.0.0.1:3100 npx next start -p 3100
node .tmp-tools/review-run.mjs          # event media, mobile, access control
```

`.tmp-tools/` holds the review fixtures and runners and is deliberately not committed. Unit tests
(`npm test`, 343) and `npx tsc --noEmit` were run after the two copy fixes and stayed green.
