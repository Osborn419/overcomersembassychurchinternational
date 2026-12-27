# Visual consistency, photography and content fidelity — verification record

> **CORRECTION (2026-12-06) — one statement below is now wrong.** This record was written
> before the church's written confirmation of 2026-12-06 and is kept for audit history.
> §2.1 and §2.2 say that written publication permission "has never been captured" and that
> identifiable people's "consent is not on file". **That is no longer true.** The church has
> authorised publication of every photograph it supplied, so
> permission is **confirmed and settled** — nothing is owed by the church or any photographer.
> What remains outstanding is the **separate decision to release them publicly**, which is why
> the photographs are still behind the environment gate and still not shown in the default
> build. The historical wording is preserved rather than rewritten. Current record:
> `docs/ASSETS.md` §Permission status and `docs/premium-visual-review/PHOTOGRAPHS.md` §5.

Session: branch `arena/56f524f6-overcomersembassychurchinterna`
Working copy: `/tmp/pub-candidate`

## Preview handoff

The earlier report described verification on a separate port while the browser
preview continued to show the pre-existing application. That gap is now closed.

| | Fallback (unchanged) | **Updated review build** |
| --- | --- | --- |
| Port | 4200 | **4400** |
| Preview name | — | **OECI — Updated Visual Review** |
| Directory | `/tmp/pub-candidate` | `/tmp/pub-candidate` |
| Build output | `.next` (built before this pass) | **`.next-themecheck`** |
| Demonstration data | `/tmp/preview-db-4200` | **`/tmp/oeci-review-db`** (isolated copy) |
| Theme system | none | System / Light / Dark |

The two builds sit in the same working copy but in **separate output directories**,
selected by `distDir` in `next.config.ts`
(`THEME_CHECK_DIST=1` → `.next-themecheck`). That is what makes it possible to serve
the updated build without rebuilding `.next` underneath the fallback server.

The 4200 server was **not** stopped or replaced — it remains available as the
fallback until the updated preview is approved. It was never restarted and its
database was never written to.

The review build reads a **copy** of the seeded demonstration database, not the live
one — PGlite is single-process, so two servers cannot share a data directory. The
same security posture applies: strict CSP with a per-request nonce, `/api/dev/session`
returns 404, and `/admin`, `/portal` and `/account/*` redirect (307) when anonymous.

All changes remain **local and uncommitted**. Nothing was pushed, merged, deployed,
migrated or re-seeded.

---

## 1. What this pass changed, and why

### 1.1 A real theme system did not exist before

The earlier "mixed light and dark" concern was a misdiagnosis: there was no theme
mechanism at all, only hard-coded colours. This pass adds one.

| Requirement | How it is met |
| --- | --- |
| Exactly System / Light / Dark | `ThemeChoice = "system" \| "light" \| "dark"` — no fourth option |
| System is the default | Absent `localStorage["oeci.theme"]` resolves to `system` |
| Persistent manual selection | Written to `localStorage["oeci.theme"]`; survives navigation and reload |
| Applies everywhere | One provider at the root layout; public, auth, Academy, portal and admin all inherit it |
| No flash of wrong theme | CSP-allowed inline bootstrap runs before paint |

**Corrected 3 Dec 2026 (Phase 1b).** The pre-paint script was served through
`ThemeScript({ nonce })`, fed by `(await headers()).get("x-nonce")`. That worked — the strict CSP
(`script-src 'self' 'nonce-…' 'strict-dynamic'`, no `unsafe-inline`) would otherwise have blocked a
naive inline `<script>` and every load would have flashed white — but it also caused a genuine
hydration failure: a browser hides the `nonce` attribute after parsing, so the client never agreed
with the server and React warned on every page. The script is now a constant in
`src/lib/theme-bootstrap.ts`, allowed by **SHA-256 hash**, with no `nonce` attribute at all. The CSP
is no weaker: it still carries a per-request nonce for everything Next.js generates.

**Verified:** Chrome, both `prefers-color-scheme` values, `data-theme` present on
`<html>` before first paint.

### 1.2 Light is white and cool neutral — not cream

That distinction was an explicit constraint, and it is the reason a set of components
had to be rebuilt rather than re-tinted:

| Token | Light | Dark |
| --- | --- | --- |
| `--t-canvas` | `#fbfcfd` | `#070b16` |
| `--t-subtle` | `#f4f6f8` | `#0b1428` |
| `--t-surface` | `#ffffff` | `#0e1729` |
| `--t-raised` | `#ffffff` | `#131f36` |
| `--t-fg` | `#070b16` | `#f2f4f8` |
| `--t-fg-soft` | `#2c3040` | `#d5dae4` |
| `--t-muted` | `#616675` | `#9aa4b8` |
| `--t-rule` | `#e2e6eb` | `#22304a` |
| `--t-accent` | `#82622a` | `#e4ce9b` |

Light surfaces are pure white on a cool near-white canvas. No cream, no warm paper
tone. Dark is deep navy with restrained gold.

### 1.3 The defects the browser actually found

Passing HTTP checks would have missed every one of these. Each was caught by looking
at a rendered screenshot, then fixed, then re-photographed.

**a) The Head Pastor card was a cream box with unreadable text in dark mode.**
`AwaitingConfirmation` mixed gold with literal `white`
(`color-mix(in oklab, var(--color-gold) 7%, white)`), so it painted a near-white
panel on a navy page and its own muted text vanished into it. Fixed by mixing with
`var(--t-surface)` and `var(--t-rule)` instead. The same anti-pattern appeared in
**13 more files** and was eliminated everywhere: any `color-mix(... white)` is now a
theme-aware mix.

**b) Body prose was painted `#2a3142` regardless of theme.**
`.prose-sacred` hard-coded a dark slate, so on navy it rendered as barely-visible
mud — clearly visible in the About screenshot. Now `var(--t-fg-soft)`, and its
blockquote uses `var(--t-fg)` instead of `--color-navy-700`.

**c) The About page's sticky section nav was a bright band in dark mode.**
`bg-parchment/95` on a navy page looked like an accidental theme switch — exactly
what the brief warned against. Now `bg-surface/90` with blur. Three other
`bg-parchment` / `bg-mist` stragglers in the portal, admin and quiz runner were
fixed the same way.

**d) Every status badge was light-only.**
`amber-50` / `emerald-50` / `rose-50` chips with `-900` text are legible on white
and glaring on navy. Introduced three theme-aware status token groups — `ok`, `warn`,
`danger`, each with `bg` / `fg` / `bd` — and migrated **18 files**. A repo-wide scan
for `emerald-[0-9]`, `amber-[0-9]` and `rose-[0-9]` now returns nothing.

**e) The Head Pastor caption plate overlapped the crest on mobile.**
At 390px the absolutely-positioned plate landed on top of the frame and repeated the
name that was already inside it. The plate is now in normal flow below the frame on
small screens and only floats at `lg` and up.

**f) The header row was wider than the viewport at every desktop size.**
This one was under-reported the first time round. A first fix narrowed the labels, but
measurement showed the row still overflowed: `header.scrollWidth` was 1481 against a
1440 viewport, so the CTA was clipped to "Join the Emba" *and* the page had no
horizontal scrollbar to reveal it — the header's own overflow hid the evidence.

The cause was a genuine space shortage, not wrapping. The container caps at 1200px,
and the row needed ~1330px:

| Element | Width |
| --- | --- |
| logo lockup | 196px |
| primary nav (9 items) | 654px |
| action cluster (toggle + Sign in + CTA) | 447px |
| gaps | ~33px |

The fix moves the breakpoint to where the row provably fits rather than assuming it
does: the full nav and cluster now appear at `xl` (≥1280px), the drawer and
hamburger cover everything below that, the CTA reads "Join" until `2xl` (≥1536px)
and "Join the Embassy" above it, and the selector labels appear at `2xl`.

**Measured after the fix** — `scrollWidth` equals the viewport width at every size,
and the correct navigation mode is active at each one:

| Viewport | header scrollWidth | drawer / hamburger | full nav |
| --- | --- | --- | --- |
| 1024 | 1024 | yes | hidden |
| 1200 | 1200 | yes | hidden |
| 1279 | 1279 | yes | hidden |
| 1280 | 1280 | hidden | yes |
| 1440 | 1440 | hidden | yes |
| 1600 | 1600 | hidden | yes |
| 1920 | 1920 | hidden | yes |

---

## 2. Photography — and why there is placeholder art instead

This is the part of the brief that could not be satisfied by design work, because the
source material does not exist in an approved state.

### 2.1 Head Pastor photographs — present, but not publishable

Three `.webp` portraits exist in `private-assets` (outside the public image tree).
They are **not** published here, because `docs/CONTENT-CHECKLIST.md:20` records that
written publication permission has never been captured. Publishing a photograph of a
named person without a recorded permission is not something a visual pass should
override, however good the photograph is.

What was built instead is the *machinery*, so the switch is one line:

- `src/lib/portraits.ts` — `PORTRAITS_PUBLISHABLE = false`; `portraitFor(slot)`
  returns `null` while gated, and the real dimensions/crop focus when it is not.
- `src/components/brand/pastor-portrait.tsx` — a real `next/image` with true
  intrinsic dimensions, responsive `sizes`, `objectPosition` from the portrait's
  focus, and a **visible credit figcaption** (never stripped, never overlaid away).
- `src/components/brand/crest-panel.tsx` — an engraved typographic crest used while
  no portrait is publishable.
- `src/components/brand/pastor-visual.tsx` — chooses portrait or crest at an
  **identical aspect ratio**, so turning the photograph on causes no reflow at all.

Header rows, the About page, the Head Pastor section and the portal do not branch on
publication state; they call `PastorVisual` and get whichever is correct today.

**To go live:** capture written permission, set `PORTRAITS_PUBLISHABLE = true`, and
confirm each portrait's `src`, dimensions and credit line. No layout work is needed.

### 2.2 Congregation photography — nothing suitable exists

Every available location was searched: the consolidated recovery repo, the M2
integration tree and the private asset folder. `private-assets` is empty. There are
no Facebook screenshots in the tree, and if there were they would not qualify —
they carry third-party interface chrome and identifiable people whose consent is
unresolved.

So rather than dress the site in stock or generated people, `src/lib/gallery.ts`
records the six frames the church actually needs, each with an `intent` and an exact
`requirement`:

| # | Slot | What it must be |
| --- | --- | --- |
| 01 | worship | Wide, atmospheric — room full, hands raised, warm light |
| 02 | congregation | Portrait orientation — a group of members after service |
| 03 | teaching | Landscape — pulpit, or a teaching session in progress |
| 04 | prayer | Intimate — members praying together |
| 05 | premises | Exterior or interior of the building |
| 06 | community | Members in conversation, connection between people |

`GalleryGrid` renders these as numbered, engraved hatch panels — clearly *reserved
space*, not a broken image and not a lie. The section copy says plainly that every
frame will be a genuine OECI photograph published with the consent of the people in
it. The first cell spans two columns and two rows on `lg` so the composition reads as
an editorial gallery rather than a grid of empty boxes.

**Nothing in this repo depicts stock or generated people as OECI members.**

---

## 3. Content fidelity

### 3.1 The Academy disclaimer

The six Academy lessons (`foundations-of-faith`, `overcoming-by-the-word`,
`prayer-that-avails`, `character-before-platform`, `stewardship-of-time`,
`leadership-in-the-embassy`) are seeded demonstration content. They are marked
`verified` and published in the database, carry no author, and were **not** supplied
or approved by the Head Pastor.

`/academy` now carries an explicit "Awaiting review" notice above the curriculum
saying exactly that, and stating that the Head Pastor's own sermon summaries are held
separately and are not published until he approves them. See
`academy-dark.png`.

**These six lessons need Head Pastor approval before they can be presented as
official OECI teaching.** This pass did not alter, retitle or delete any of them.

### 3.2 The three sermon summaries

Present and unpublished (`awaiting_asset`), dated 2026-12-02, 2026-11-29 and
2026-11-25. They remain unpublished, and `/sermons` shows a prepared-library empty
state with an "Awaiting confirmation" panel naming the missing inputs: uploaded audio
or video (or an official channel URL), confirmed titles, speakers and dates.

No sermon title, quotation, speaker, Bible reference or doctrine was invented
anywhere in this pass.

---

## 4. Verification actually performed

### 4.1 Automated checks — run against the review build on port 4400

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | clean |
| `npm test` | **46 / 46 pass**, 0 fail, 0 skipped |
| `npm run verify:retired-credential` | PASSED |
| Public routes | **17 / 17 → 200** |
| Six seeded Academy lessons | all → 200 |
| `/admin`, `/portal`, `/account/password` anonymous | 307 (redirect to auth) |
| `/api/dev/session` in production | 404 |
| CSP header | present, `script-src` with per-request nonce, no `unsafe-inline` |
| Header overflow, 1024–1920px | none — `scrollWidth` = viewport at every size |
| Horizontal overflow, 390px mobile | none (scrollWidth 390 = clientWidth 390) |

### 4.1b Elements confirmed present in the live review build

Checked in the DOM of the running server, not inferred from source:

| Requirement | Evidence |
| --- | --- |
| Theme selector | three radios labelled **System, Light, Dark** |
| Theme-aware header | `header` background resolves per theme |
| Theme-aware footer | `footer` present, background resolves per theme |
| Redesigned pastor section | "Led with integrity, taught with clarity." + crest panel |
| Church-life gallery | "The family, in the frame" section renders |
| Academy provenance notice | "AWAITING REVIEW" banner above the curriculum |

### 4.2 Measured contrast (WCAG AA)

| Pair | Ratio | Normal-text requirement | |
| --- | --- | --- | --- |
| light accent on canvas | 5.48 | 4.5 | pass |
| light fg on canvas | 19.13 | 4.5 | pass |
| light muted on canvas | 5.58 | 4.5 | pass |
| light muted on white surface | 5.73 | 4.5 | pass |
| dark accent on canvas | 12.73 | 4.5 | pass |
| dark fg on canvas | 17.85 | 4.5 | pass |
| dark muted on canvas | 7.84 | 4.5 | pass |
| dark muted on surface | 7.14 | 4.5 | pass |
| dark muted on raised | 6.56 | 4.5 | pass |

Every token pair clears AA with margin, in both themes.

### 4.3 Theme behaviour

| Test | Result |
| --- | --- |
| No stored choice + OS light | `data-theme=system`, canvas `#fbfcfd` |
| No stored choice + OS dark | `data-theme=system`, canvas `#070b16` |
| Manual dark, navigate Home → About → Academy → Contact | stays dark |
| Manual dark, full reload | stays dark |

### 4.4 Visual review

22 screenshots in this folder, each rendered in a real Chromium at the stated
viewport. They are the source of truth for the claims above; several defects listed
in §1.3 were found only by looking at them.

| File | Shows |
| --- | --- |
| `home-light.png`, `home-dark.png` | Homepage, 1440px, both themes; header fits |
| `home-system.png` | System mode with no stored preference |
| `pastor-light.png`, `pastor-dark.png` | Head Pastor section, crest fallback, readable card |
| `gallery-light.png`, `gallery-dark.png` | "Church life" reserved frames |
| `about-light.png`, `about-dark.png` | About; dark subnav and readable prose |
| `academy-dark.png` | "Awaiting review" provenance notice |
| `sermons-light.png` | Prepared-library empty state + required inputs |
| `events-dark.png` | Programme-calendar empty state |
| `services-light.png`, `branches-dark.png`, `contact-light.png` | Interior pages |
| `form-contact-dark.png`, `form-login-dark.png`, `form-login-light.png` | Auth + forms in both themes |
| `footer-light.png`, `footer-dark.png` | Footer, both themes |
| `mobile-home-light.png`, `mobile-nav-dark.png` | 390px home; drawer with theme selector |
| `mob-pastor-dark.png`, `mob-gallery-dark.png` | 390px; caption no longer overlaps |

---

## 5. State of the repository

- Branch `arena/56f524f6-overcomersembassychurchinterna`; all work **local and
  uncommitted**, awaiting review.
- **Port 4400** — `OECI — Updated Visual Review`, serving `.next-themecheck` against
  the isolated demo DB `/tmp/oeci-review-db`.
- **Port 4200** — pid `129648`, fallback, still serving the pre-existing build from
  `.next`. Never restarted; `/tmp/preview-db-4200` never written to.
- The review build is compiled with `THEME_CHECK_DIST=1` so the running fallback
  server's `.next` is never rebuilt underneath it. `.next-themecheck/` is a build
  artefact and is listed in `.gitignore`.
- No migrations, no seeding, no database writes. Phase 2's inventory was read from a
  copy of the database, never the live one (PGlite is single-process).

## 6. What still needs a human decision

1. **Head Pastor publication permission** — written consent, then flip
   `PORTRAITS_PUBLISHABLE`. Layout is already ready.
2. **Six congregation photographs** with consent from the people in them, per the
   slot table in §2.2.
3. **Head Pastor approval of the six Academy lessons** before they stand as official
   teaching.
4. **Sermon media and metadata** — recordings, confirmed titles, speakers, dates.
5. Anything the church has not confirmed stays labelled "Awaiting confirmation" and
   displays nothing invented in its place.
