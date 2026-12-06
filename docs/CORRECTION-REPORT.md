# Controlled Website & App Correction — Inspection Report

> **CORRECTION (2026-12-06).** This document records the Sunday service as **07:20–10:30**. That time is **wrong**. The church has confirmed **08:20–10:30** (Wednesday remains 19:20–21:00). The corrected value lives in `src/lib/db/seed.ts`, `src/lib/confirmed-programmes.ts` and the README; this document is kept for its history only and must not be used as a time reference.

**Status:** INSPECTION ONLY · **NOTHING CHANGED** · no approval granted
**Branch:** `arena/56f524f6-overcomersembassychurchinterna` · HEAD `6e1bcdc`
**Prepared:** 2026-12-03
**Scope:** items A–F of the correction request, answered in report section G.

Read-only. No implementation file, migration, configuration or `data/pglite` byte
was modified. Database records were read from a **disposable copy** in `/tmp`,
deleted afterwards. Re-verified at close: `data/pglite` =
`e2aeec217fa7129e9de28bc136622d516cb0dd8bf725c1cc24b39a2b07e722e2`, 1136 files.
Migrations unchanged at 5 (`002`–`006`); **no `007` exists**. Nothing pushed,
merged or deployed.

---

## 0. Three findings that change the shape of the work

**1. There is no smoke programme. Not in code, not in seed data, not in the
database.** I searched every `.ts`/`.tsx`/`.json`/`.md`/`.sql`/`.js`/`.mjs` file and
read the local development database directly. **Every** occurrence of "smoke" is
the automated route test (`npm run smoke`, `scripts/smoke.mjs`) — test
infrastructure, not church content. The seeded programme is a single unpublished
placeholder titled *"Programme calendar — awaiting confirmation"*. Details in §2.

I am not going to "remove" something that does not exist, and I am not going to
remove the smoke **test script** — deleting it would weaken verification, which
item F forbids. If you have seen a smoke-themed programme anywhere, it was not in
this repository; tell me where you saw it and I will trace that specific source.

**2. No reference-derived design was ever implemented.** The reference site
appears **only** in `docs/DESIGN-REQUIREMENT.md`, a document that records the
requirement and explicitly authorises no work. There is no Shiloh code, colour,
typeface, layout, copy or image in `src/` or `public/`. The live UI is the
original gold-on-navy church design. §1 lists what is actually there.

**3. The three sermon summaries are not in the repository at all.** The database
holds **two** placeholder sermon rows, not three summaries. The content you
describe as "AI-generated summaries" was never persisted here. §3 names exactly
what is missing.

---

## 1. Current-state findings (A — design identity)

### 1.1 Original church design — present and intact

| Element | Location | State |
| --- | --- | --- |
| Colour system | `src/app/globals.css` `@theme` | `ink #070b16`, `navy #0b1428`, `gold #c8a45c`, `parchment #fbf9f4`, `mist #f5f3ee`, `stone`, `line` — the gold-on-navy identity |
| Typography | `globals.css` | Playfair Display Variable (display) + Inter Variable (sans), self-hosted |
| Logo | `src/components/brand/logo.tsx` | **Geometric reconstruction**, not the original artwork (§3.1) |
| Home structure | `src/app/(site)/page.tsx` | "An embassy of heaven, planted for the nations" → leadership → Academy → community — church-first narrative, no campaign intro |
| Honesty pattern | `src/components/ui/index.tsx` `PendingBadge`/`AwaitingConfirmation` | Unverified content visibly marked — a deliberate church-governance feature |
| Photography | — | **None. Zero photographic assets in `public/`** (§3.2) |

### 1.2 Reference-derived elements — none found

Searched `src/` and `public/` for the reference's identity markers: film intro,
`WAT`/`My time` toggle, nine-service programme grid, viewing-centre finder,
duotone gallery strip, editorial `01 / 02 / 03` numerals, "leave a message"
widget. **No matches.** `grep -ri shiloh` over source returns nothing.

**Conclusion for A:** there is nothing to strip out. The correction needed is not
removal of copied elements — it is (a) filling the identity gaps that make the
site look generic, and (b) removing the placeholder/admin language that damages
the visitor experience (§5).

### 1.3 What currently makes the site look unfinished rather than distinctive

Not copied elements — **absent** ones. The site reads as a template because the
real content is missing and the gaps are labelled in administrative language:

- the logo is a reconstruction;
- there is no photography at all;
- service times render as "Awaiting confirmation";
- the address, phone and GPS render as "Awaiting confirmation";
- the events page says "Dates, venues and speakers will appear here once the
  church confirms them. Nothing is invented to fill the space."

That last sentence is honest but it is a **developer's note shown to a visitor**.
Item E correctly identifies this as the priority.

---

## 2. The "smoke" investigation (B)

### 2.1 Complete occurrence list

| # | Path | Line | Content | Source | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | `package.json` | 17 | `"smoke": "node scripts/smoke.mjs"` | Automated route test | **Keep** |
| 2 | `scripts/smoke.mjs` | 2–5 | route smoke test header | Automated route test | **Keep** |
| 3 | `README.md` | 43 | `npm run smoke` usage | Docs | Keep |
| 4 | `docs/OPERATIONS.md` | 140, 143 | smoke run instructions | Docs | Keep |
| 5 | `docs/STAGE-1-INSPECTION.md` | 22 | "Route smoke test" in a table | Docs | Keep |
| 6 | `docs/DESIGN-REQUIREMENT.md` | 96, 186, 189 | smoke-verified route counts | Docs | Keep |
| 7 | `docs/PHASE-1-REVIEW.md` | 112–122, 426 | smoke results + caveat | Docs | Keep |
| 8 | `docs/PHASE-2-PLAN.md` | 306, 336 | "smoke-check" as a release step | Docs | Keep |
| 9 | `docs/PHASE-2-DECISIONS.md` | 297 | smoke run as a gate | Docs | Keep |

**Nine occurrences, all test infrastructure or its documentation. Zero church
content.** The word in this repository means "does every route respond without a
5xx", a standard software-testing term.

### 2.2 Database and seed check

| Check | Result |
| --- | --- |
| `events` rows in local DB | **1** — `programme-calendar-awaiting-confirmation`, `starts_at` NULL, `is_published = false` |
| `events` rows matching `%smoke%` (title/summary/slug) | **0** |
| `events` seed source | `src/lib/db/seed.ts:980–996` — the single placeholder above |
| Any second invented event | none |
| Event illustrations / images | none exist |
| Metadata or descriptions mentioning smoke | none |

### 2.3 Removal plan

**Nothing to remove.** Two conditional actions instead:

- **If** you can point to a page or screen showing a smoke programme, I will
  trace it. Given the evidence, the likeliest explanations are (a) confusion with
  the `npm run smoke` test output during a demo, or (b) a screenshot from a
  different project.
- **Do not** delete `scripts/smoke.mjs` or the `smoke` npm script. Item F forbids
  weakening verification, and `smoke` is load-bearing for every release check in
  `docs/OPERATIONS.md`.

**No unrelated church content will be deleted.** The single programme placeholder
is replaced by real confirmed records under §4 — not deleted-and-left-empty.

---

## 3. Assets and sermon content (C)

### 3.1 Logo — reconstructed, not the original

| Question | Answer |
| --- | --- |
| Is the actual logo present? | **No** |
| Is a generated/reconstructed logo in use? | **Yes** — `src/components/brand/logo.tsx:1–12` states it plainly: "reconstructed as a resolution-independent SVG from the supplied reference… The church's high-resolution original must replace this asset before final production" |
| Is the reconstruction accurate? | Unknown. It preserves composition and proportions (100:130) of a **cropped** reference; nobody has compared it to the original at size |
| Related files | `public/icons/logo-mark.svg`, `icon-192/512.png`, `apple-touch-icon.png`, `favicon-32.png`, `maskable-512.png`, `og-image.jpg` — all derived from the reconstruction |
| Outstanding requirement | `docs/CONTENT-CHECKLIST.md:7–10` lists the 2000px+ original as outstanding |

**I cannot fix this by design.** The only correct action is to receive the
original file. Every icon in the manifest must be regenerated from it.

### 3.2 Photographs — none exist

| Asset | Present |
| --- | --- |
| Head Pastor portrait(s) | **No** |
| Congregation photographs | **No** |
| Any photograph of any kind | **No** — `public/` contains 9 files: manifest, service worker, 7 icon/OG images. No `.jpg`/`.webp` content imagery |
| `next/image` usage for content photos | none — images are referenced only in `src/app/layout.tsx:34–37` for PWA icons |

The earlier conversation's supplied photographs are **not in this repository**.
They are not recoverable from it. I will not substitute stock or generated
imagery, and I will not claim integration that has not happened.

### 3.3 Sermon summaries — the specific gap

The database holds **two** rows, both placeholders, both unpublished:

| Slug | Title | Preacher | Date | Summary | `notes` | `media_status` | Published |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `sermon-placeholder-1` | "Latest Sunday message" | NULL | NULL | "Recordings are uploaded by the Media Administrator…" | NULL | `awaiting_asset` | **false** |
| `sermon-placeholder-2` | "Word for the week" | NULL | NULL | same generic text | NULL | `awaiting_asset` | **false** |

Seeded by `src/lib/db/seed.ts:957–978`.

**Missing — exactly what is required to create the three real records:**

| Field | Required | Currently |
| --- | --- | --- |
| `title` | 3 real sermon titles | missing |
| `preacher` | who preached each | missing |
| `preached_on` | date of each | missing |
| `summary` | the AI-generated summary text for each | **missing — not in repo, not in DB** |
| `notes` | the full notes/outline per sermon | **missing — `notes` is NULL on both rows** |
| `scripture_refs` | main texts | missing |
| `media_status` | whether a recording exists | `awaiting_asset` |

**Important correction to the assumption in item C:** the three summaries do not
exist anywhere in this project. They were not imported, not seeded, and not
stored in a document. Nothing was lost by this branch — they were never added.
To create them I need the three texts supplied again.

**Status handling when they do arrive.** `sermons` has **no `content_status`
column** (columns verified: `id, slug, title, preacher, series_id, preached_on,
summary, notes, scripture_refs, audio_url, video_url, media_status, is_published,
created_at, updated_at`). Draft state is therefore `is_published = false`, and
`getSermons()` (`src/lib/content.ts:388`) filters on `is_published = true`, so
unpublished summaries **cannot** leak to `/sermons` or `/portal/teachings`. That is
the existing mechanism and it is sufficient — no schema change needed.

Summary vs transcript: `summary` holds the summary; `notes` holds the fuller
notes. The AI-generated summaries go in `summary` with an explicit
`"AI-generated summary — pending church review"` marker in `notes`, so the
provenance is visible in the admin UI and never presented as a transcript.

---

## 4. Proposed event records (D)

Schema: `events` (`src/lib/db/schema.ts:367–387`) — `slug, title, summary,
description, category, starts_at, ends_at, timezone, venue, branch_id,
requires_registration, is_published, content_status`.

**Constraint adherence:** no times, themes, speakers, activities or schedules are
proposed. The regular Sunday service (07:20–10:30) is **not** assumed to be the
special-programme time and is deliberately left out of `starts_at`.

`Africa/Accra` is a fixed UTC+0 zone with no daylight saving, so a date-only
intention is representable without inventing a clock time.

### Proposed records

| # | Slug | Title | Date | `starts_at` | `ends_at` | Timezone | Category | Published | `content_status` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `pastor-appreciation-2026-12-06` | Pastor Appreciation | Sun 6 Dec 2026 | **NULL** | NULL | `Africa/Accra` | `programme` | **false** | `pending` |
| 2 | `pastor-appreciation-2026-12-13` | Pastor Appreciation | Sun 13 Dec 2026 | **NULL** | NULL | `Africa/Accra` | `programme` | **false** | `pending` |
| 3 | `thirty-first-night-2026-12-31` | 31st Night Service | Thu 31 Dec 2026 | **NULL** | NULL | `Africa/Accra` | `programme` | **false** | `pending` |

### Why `starts_at` is NULL, and why that needs a decision

`events.starts_at` is a `timestamptz`. A date with no time cannot be stored there
without choosing a time. Setting `starts_at = '2026-12-06T00:00:00+00:00'` would
render as **"12:00 AM"** on the events page — an invented midnight service time,
which is exactly what you forbade. Setting it to 07:20 would silently equate the
special programme with the regular service, also forbidden.

**Recommendation:** add a nullable `starts_on date` column (migration, additive,
one column) so a confirmed *date* can be published without a confirmed *time*.
Until then, the records stay unpublished and `starts_at` stays NULL — nothing is
shown, so nothing is misrepresented.

**Alternative if no migration is wanted:** hold the three programmes out of the
database entirely and treat this table as the specification. They stay invisible
either way; the difference is whether admins can see them queued in
`/admin/events`.

### Verified date facts

| Date | Weekday | Confirmed by |
| --- | --- | --- |
| 2026-12-06 | **Sunday** | Head Pastor (confirmed) |
| 2026-12-13 | **Sunday** | Head Pastor (confirmed) |
| 2026-12-31 | **Thursday** | Head Pastor confirmed *intention to include*; not yet a final schedule |

The 31st Night record should carry that distinction — intended, not confirmed —
in its `summary`, so an approver does not mistake intention for a fixed programme.

**Nothing is published.** `content_status = 'pending'` and `is_published = false`
until the approval state you specify is established.

---

## 5. Visitor experience (E)

Reviewed against the actual code, not a summary. Ordered by impact.

### 5.1 Confirmed facts are missing from the database, not the code

The site's weaknesses trace to empty tables, not broken components:

| Field | Table | State |
| --- | --- | --- |
| Service day/time | `service_times.day_of_week/start_time/end_time` | **all NULL** for both Sunday and Midweek |
| Address | `branches.address_line` | NULL (published placeholder) |
| City / region | `branches.city`, `region` | NULL |
| Phone | `branches.phone` | NULL |
| GPS | `branches.latitude/longitude` | NULL |
| Giving channels | `giving_channels` | none approved (correctly hidden) |

You have confirmed **Sunday 07:20–10:30** and **Wednesday 19:20–21:00** in
`Africa/Accra`, plus the HQ at **JWPW+398 Sakumono, Tema Metropolitan Assembly,
Greater Accra**. These are *facts you already gave me* and they belong in the
database. No invention is required — it is transcription.

`CHURCH.contact.phone` is intentionally empty (`src/lib/church.ts:26–32`). The
`+233 24 488 2105` number you supplied is **not a crisis line** and is not yet in
the code; publishing it needs your explicit confirmation of its public role.

### 5.2 Administrative language shown to visitors — exact locations

Both categories must be handled differently:

**(a) Remove entirely — the visitor should simply not see the gap.** When a
programme, sermon or branch is unapproved, omitting it is the correct experience.
Whole pages built as placeholders should be **hidden, not annotated**:

| Path | Line | Text |
| --- | --- | --- |
| `src/app/(site)/events/page.tsx` | 33 | "Nothing is invented to fill the space." |
| `src/app/(site)/events/page.tsx` | 91 | `<h2>Awaiting confirmation</h2>` |
| `src/app/(site)/services/page.tsx` | 117 | "The schedule will appear here as soon as the church confirms it." |
| `src/app/(site)/sermons/[slug]/page.tsx` | 57–58 | "Recording not yet published… still being prepared by the Media Team." |
| `src/components/site/footer.tsx` | 78 | the paragraph explaining what "Awaiting confirmation" means |
| `src/components/site/branch-map.tsx` | 129 | "GPS COORDINATES AWAITING CONFIRMATION" |
| `src/app/(site)/legal/privacy/page.tsx` | 72 | "(official contact details awaiting confirmation)" |

**(b) Fill with confirmed facts, then the label disappears naturally.**

| Path | Line | Current | Becomes |
| --- | --- | --- | --- |
| `(site)/services/page.tsx` | 64, 72, 85 | "Awaiting confirmation" | "Sunday, 7:20 AM – 10:30 AM" |
| `(site)/branches/page.tsx` | 81–90, 109 | "Awaiting confirmation" ×5 | JWPW+398 Sakumono etc. |
| `(site)/contact/page.tsx` | 55 | "Awaiting confirmation" | confirmed contact only |
| `(site)/page.tsx` | 168, 387, 395 | "Official portrait & biography awaiting confirmation" | remove until the portrait exists |
| `(site)/about/page.tsx` | 167 | "Awaiting confirmation" | remove or fill |

**(c) Keep — but only behind admin.** The `PendingBadge`/`AwaitingConfirmation`
components are correct for `/admin` and `/portal`. They should not render on public
pages. Item F requires the honesty pattern survives; this preserves it where it
belongs.

### 5.3 Prayer request without an account — already implemented

Good news, verified in code: `submitPrayerRequest`
(`src/lib/actions/public.ts:126`) resolves `getActor()` but **does not require**
it — an anonymous visitor supplies a name and the request is stored with
`profile_id = NULL` and `requester_label` set. `/prayer` is a public route.

Existing protections, all present:

| Requirement | Implementation |
| --- | --- |
| No account needed | confirmed — `profile_id` nullable, anonymous label captured |
| Privacy choice | `visibility` restricted to `pastoral_team` / `private` (`public.ts:142`) |
| Spam protection | `throttle("prayer", 6, 60*60)` — 6 per hour (`public.ts:132`) |
| Consent | `consent_publish` checkbox, stored explicitly |
| Pastoral access control | Phase 1 role filter + especially-private Head-Pastor-only rule + audit |
| Minimum content | 8-character floor to deter blank submissions |

**Gaps to close, not rebuild:** the throttle is **in-process only**
(`src/lib/ratelimit.ts`), so it resets on restart and does not span instances —
a real spam weakness for a public form. And there is no confirmation-of-receipt
email (blocked until the email abstraction exists, Phase 2 item 2.6). Proposal:
keep the flow as-is, add a database-backed or edge-backed throttle, and revisit
email confirmation once 2.6 lands.

### 5.4 Registration ≠ church membership

Real gap. `/register` creates a platform account; nothing anywhere states that
this is not church membership, and nothing collects an actual membership
decision. Proposed, without inventing a process for the church to run:

- one clear sentence on `/register` and `/login`: an account gives access to the
  Teaching Academy and member tools; it is **not** church membership;
- a "I would like to become a member / speak to a pastor" option that files the
  existing contact or prayer pathway — no new invented workflow, no automatic
  status change;
- `/portal/profile` shows the distinction explicitly.

**Decision needed:** does the church want a `membership_interest` flag, or is the
contact pathway sufficient? A flag is a migration; the contact pathway is not.

### 5.5 Contact experience

`/contact` posts via `submitContactMessage` (`public.ts:87`) with a 4/hour
throttle and correct validation. It is functional. Its weakness is identical to
§5.1 — it displays "Awaiting confirmation" where the phone and email should be.
No new machinery needed once you confirm which contact details may be published.

### 5.6 Not to be published (confirmed absent — keep it that way)

| Category | State |
| --- | --- |
| Payment numbers / MoMo | **none** — `giving_channels` has no approved row; `/giving` filters on `content_status = 'verified'` **and** `approved_at` |
| Social media links | **none** — seeded as platform names only (`seed.ts:347`), no URLs |
| Doctrine / statement of faith | `beliefs` page is `is_published = false`, `content_status = 'pending'` |
| Church history / founding story | absent; `vision` and `head-pastor` pages are `placeholder` |
| Unverified contact details | `CHURCH.contact` is empty strings — correct |

No giving functionality should be added until the church supplies exact account
details **and** written approval to publish them (`docs/CONTENT-CHECKLIST.md`).

---

## 6. Protected functionality (F) — verified untouched

| Feature | Evidence |
| --- | --- |
| Super Admin ownership | `src/lib/governance.ts` single-owner rules; `ASSIGNABLE_ROLES` excludes `super_admin` (`src/lib/actions/admin.ts:81–90`) |
| Role-based permissions | `src/lib/rbac.ts` — 9 roles, 22 permissions |
| MFA enforcement | Phase 1 gate: `governance.ts` `requiresMfaEnrolment`, `guards.ts` `enforceAdminMfa`, `assertSuperAdmin`, middleware backstop, `/account/security`; tests 24–27 |
| Prayer privacy | Phase 1 filter + especially-private rule + audit (`activity_log`, `last_private_read_*`) |
| Member accounts | 11 `/portal` routes |
| Sermon & teaching management | `/admin/academy/teachings`, `/admin/content`, `/sermons`, `/portal/teachings` |
| Quizzes & progress | `/academy`, attempts, `/admin/academy/quizzes`, `/portal/results`, `/portal/achievements` |
| Events & announcements | `/admin/events`, `/admin/announcements`, `/portal/events`, `/portal/announcements` |
| AI Assistant / Human Support Centre | **not implemented anywhere** — present only as a requirement in `docs/DESIGN-REQUIREMENT.md:4` and this report's protected list |

Test suite 27/27 passing at inspection time. Route count 55 (54 in `add43bc` + the
new `/account/security`). Nothing in this report proposes removing any of the above.

---

## 7. Files that would need modification

### A — design identity
| File | Change |
| --- | --- |
| `src/components/brand/logo.tsx` | replace reconstruction with the supplied original **when received** |
| `public/icons/*`, `public/og-image.jpg` | regenerate from the original mark |
| `docs/CONTENT-CHECKLIST.md` | tick items as assets arrive |

No token, typography or layout change is proposed. **The current design system
stays.** "Restore the original identity" here means supply the real assets, not
restyle.

### B — smoke
No file changes. Nothing to remove.

### C — assets and sermons
| File | Change |
| --- | --- |
| `public/images/` (new) | real logo + photographs, optimised, with alt text |
| `src/lib/db/seed.ts` | replace `seedSermons()` placeholders with the three real summaries (unpublished) |
| `docs/CONTENT-CHECKLIST.md` | record what arrived |

### D — programmes
| File | Change |
| --- | --- |
| `src/lib/db/seed.ts` | replace the single placeholder event with the three records, unpublished |
| `src/lib/db/schema.ts` | **only if** the `starts_on date` column is approved (a migration) |

### E — visitor experience
| File | Change |
| --- | --- |
| `src/lib/db/seed.ts` | confirmed service times, HQ address/GPS, confirmed contact |
| `src/app/(site)/page.tsx` | remove public `PendingBadge`; honest intro |
| `src/app/(site)/services/page.tsx` | real times; drop placeholder copy |
| `src/app/(site)/branches/page.tsx` | real address/GPS; drop repeated "Awaiting confirmation" |
| `src/app/(site)/events/page.tsx` | omit when empty; drop "Nothing is invented…" |
| `src/app/(site)/sermons/[slug]/page.tsx` | omit media notice for unpublished items |
| `src/app/(site)/contact/page.tsx` | confirmed details only |
| `src/app/(site)/about/page.tsx` | remove placeholder eyebrow |
| `src/app/(site)/legal/privacy/page.tsx` | correct contact reference |
| `src/components/site/footer.tsx` | remove the explanatory paragraph |
| `src/components/site/branch-map.tsx` | real GPS or no map |
| `src/app/(auth)/register/page.tsx`, `login/page.tsx` | account-vs-membership sentence |
| `src/lib/ratelimit.ts` | durable throttle for public forms |

### F — protected
No file removed or weakened.

---

## 8. Data and migration implications

| Change | Migration needed? |
| --- | --- |
| Three events, unpublished | **No** — `events` already supports every field except a time-less date |
| Confirmed service times, address, GPS, phone | **No** — columns exist, currently NULL |
| Three sermons, unpublished | **No** — `is_published = false` is the draft state |
| Photos and logo | **No** — filesystem/static |
| Date-without-time for events | **Yes** — one nullable `starts_on date` column (**recommended**, see §4) |
| Membership-interest flag | **Yes**, only if you want it (§5.4) |

**Migration numbering conflict — needs your decision.** Phase 2's plan reserves
`007_phase2_security`. A design/content migration would also want `007`. Options:
(a) content migration becomes `007`, Phase 2 becomes `008`; (b) Phase 2 stays
`007` and the content column follows as `008`; (c) avoid the migration entirely by
leaving `starts_at` NULL and keeping the programmes undocumented in the DB.

**My recommendation: (c) for now**, then (a) if you want the programmes visibly
queued. Nothing is published either way, so this is a convenience question, not a
correctness one — and it keeps the Phase 2 plan's numbering intact, which matters
more because that migration touches security.

No existing row is rewritten by any option above. **Nothing here comes near
migration 005**, which was the only migration that modified existing church
content.

---

## 9. Tests required

| Area | Test |
| --- | --- |
| Event dates | 2026-12-06 / 12-13 are Sundays; 2026-12-31 is a Thursday; all stored `Africa/Accra` |
| Event visibility | all three `is_published = false` → absent from `/events` and sitemap |
| No invented time | `starts_at` NULL → no time rendered anywhere |
| Sermon drafts | all three `is_published = false` → absent from `/sermons`, `/portal/teachings`, search |
| Sermon provenance | `notes` carries the AI-generated marker; `summary` ≠ transcript |
| Service times | `/services` and home render 07:20–10:30 and 19:20–21:00 from the DB, not hardcoded |
| Location | `/branches` renders the confirmed address and GPS; map only when coordinates exist |
| Public honesty | no "Awaiting confirmation" string on any `(site)` route (grep assertion) while admin keeps it |
| Giving | `/giving` shows no channel unless `verified` **and** `approved_at` |
| Social/contact | no social URLs, no payment numbers, no unapproved phone in rendered HTML |
| Prayer | anonymous submission works; throttle enforced; visibility restricted; audit row written |
| Registration | `/register` states account ≠ membership |
| Regressions | 27/27 existing tests, including MFA gate 24–27 and prayer privacy |
| Build | `npm run build` creates **0** database files; `data/pglite` checksum unchanged |
| Assets | every referenced image exists on disk; no broken `/images/*` |

---

## 10. Safe implementation sequence

Each step is separately revertible and independently reviewable.

| # | Step | Depends on | Risk |
| --- | --- | --- | --- |
| 0 | **Receive the original logo + photographs + the three sermon summaries.** Nothing in A or C can start without these | you | — |
| 1 | **Confirmed facts into the DB, unpublished**: service times, HQ address, GPS, contact — no code change, data only | your confirmation of publishable contact details | low |
| 2 | **Remove admin language from public pages** (§5.2a) and drop the public `PendingBadge` | 1 | low |
| 3 | **Three event records**, unpublished; decide `starts_on` (§8) | your decision | low |
| 4 | **Three sermon records**, unpublished, with AI-summary marker | step 0 summaries | low |
| 5 | **Logo + photography integration** — regenerate icons, add real images with alt text | step 0 assets | medium — affects every page header |
| 6 | **Visitor experience**: registration ≠ membership, contact clarity, prayer confirmation | 1, 2 | low |
| 7 | **Durable rate limiting** for public forms | — | medium — touches an existing control |
| 8 | **Verification pass**: full test matrix, `tsc`, build (0 DB files), smoke, `data/pglite` checksum | all | — |

**Ordering rationale.** Step 1 before step 2: filling the data makes the labels
disappear honestly, so step 2 removes only the labels that remain genuinely
unfilled. Doing it the other way leaves visitors with silent gaps. Steps 3–4 are
invisible to the public (unpublished), so they can be reviewed without a release
window. Step 5 is last among content because it is the only one that changes every
page's appearance.

**What is explicitly not in this plan:** no redesign, no token or typography
change, no new page, no reference-inspired composition, no invented programme, no
stock photography, no giving functionality, no social links.

---

## 11. Decisions needed before any implementation

1. **Smoke programme** — point me to where you saw it; otherwise I proceed on the
   evidence in §2 that it does not exist.
2. **The three sermon summaries** — they are not in the repository; please supply
   the texts again.
3. **Original logo and photographs** — not in the repository; please re-supply.
4. **Publishable contact details** — which phone/email may appear publicly, and is
   `+233 24 488 2105` public-facing?
5. **Migration numbering** — §8, recommend (c) for now.
6. **`starts_on date`** — add the column, or keep programmes out of the DB?
7. **Membership interest** — flag in the database, or contact pathway only?
8. **Approval state for programmes** — what must be true before the three records
   are published? (e.g. a named approver, a `verified` status, or your written
   confirmation in this conversation.)

Awaiting explicit approval. **G3 remains unapproved.**
