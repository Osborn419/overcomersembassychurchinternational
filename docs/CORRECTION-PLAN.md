# Correction Plan — Decisions, Migration Coordination, Sermons, Assets, Homepage, Tests

> **CORRECTION (2026-12-06).** This document records the Sunday service as **07:20–10:30**. That time is **wrong**. The church has confirmed **08:20–10:30** (Wednesday remains 19:20–21:00). The corrected value lives in `src/lib/db/seed.ts`, `src/lib/confirmed-programmes.ts` and the README; this document is kept for its history only and must not be used as a time reference.

**Status:** PLANNING ONLY · **NOTHING CHANGED** · G3 unapproved
**Companion to:** `docs/CORRECTION-REPORT.md` (the inspection) — this document is
the plan that follows from it.
**Branch:** `arena/56f524f6-overcomersembassychurchinterna` · HEAD `6e1bcdc`
**Prepared:** 2026-12-03

Read-only. No file, migration, configuration or `data/pglite` byte modified.
Re-verified at close: `e2aeec217fa7129e9de28bc136622d516cb0dd8bf725c1cc24b39a2b07e722e2`,
1136 files. Migrations still 5 (`002`–`006`); **no `007` exists**. Nothing pushed,
merged or deployed.

**Your eight decisions are accepted as given.** Where a decision creates a
consequence you may not have intended, I say so rather than absorbing it silently —
see §1.2 and §3.2.

---

## 1. The eight decisions in straightforward language

These were §11 of the inspection report. Your answers are recorded against each.

### 1.1 Smoke programme — *no such programme found*

**Plain terms.** I searched every file and read the development database. The word
"smoke" appears nine times and always means the automated route test (`npm run
smoke`) — a check that no page crashes. There is no smoke-themed church event.

**Your decision:** keep the test infrastructure; keep investigating only if you
supply a screenshot or location.

**Recorded.** No removal. `scripts/smoke.mjs` and the `smoke` npm script stay.
**I recommend closing this item** unless you supply evidence — leaving it open
implies an unresolved defect where there is none.

---

### 1.2 The three sermon summaries — *they are not in this repository*

**Plain terms.** The database holds **two** placeholder sermons with no preacher,
no date, and generic boilerplate text. The three AI-generated summaries you
supplied earlier are not here — not in code, not in seed data, not in a document.
To restore them I need the **text** again.

**Your decision:** restore them as complete draft records, AI-generated not
transcripts, unpublished, invent nothing.

**Recorded — but I cannot execute it yet.** "Restore" implies recovering something
that exists. Nothing was deleted by this branch; the summaries were never added.
**Please supply the three texts** (§4 lists the fields I need).

**Consequence to accept:** if the texts are re-supplied, I can create the records
immediately. If instead the intent is "the summaries exist elsewhere and the app
should fetch them", that is a different and much larger piece of work.

---

### 1.3 Logo and photographs — *neither is in the repository*

**Plain terms.** `src/components/brand/logo.tsx` is a geometric reconstruction the
code itself flags as interim. `public/` has **no photographs at all** — no Head
Pastor portrait, no congregation images. All seven icons derive from the
reconstruction.

**Your decision:** don't use the reconstruction as final; don't generate
replacements; prepare the integration plan.

**Recorded — with your later clarification.** The clarification that replacements
will be *similar, not identical* changes one thing materially: **it removes the
"official logo" claim for good**, rather than until a file arrives. A replacement
that is not the original can never be presented as the church's official mark.
§3.2 handles this properly.

---

### 1.4 Events — *date-only support*

**Plain terms.** `events.starts_at` requires a time. Storing 6 December without a
time forces midnight (renders "12:00 AM") or 07:20 (equates the programme with the
normal service). Both are inventions you forbade.

**Your decision:** add a nullable `starts_on` date; assign neither midnight nor the
service time; keep all three unpublished.

**Recorded.** Needs a migration — §5 and §6.

---

### 1.5 Prayer — *already anonymous, one known weakness*

**Plain terms.** The public prayer form already works without an account and is
already privacy-controlled. The weakness: the spam throttle lives in server memory,
so it resets when the server restarts and does not span multiple instances.

**Your decision:** preserve the functionality; document the weakness; propose a
durable fix separately.

**Recorded.** Documented in §9 and `docs/CORRECTION-REPORT.md` §5.3. Durable fix is
a separate proposal, not part of this work.

---

### 1.6 Contact information — *nothing published without approval*

**Plain terms.** `CHURCH.contact` contains empty strings. No phone, email, social
link or payment number is in the rendered site. `/giving` correctly shows nothing
because no channel is marked verified and approved.

**Your decision:** publish nothing without explicit approval.

**Recorded.** This is why §7's homepage proposal has no contact block and no social
row. The number `+233 24 488 2105` stays out until you confirm its public role.

---

### 1.7 Design identity — *preserve, don't reproduce*

**Plain terms.** No Shiloh code, colour, typeface or layout exists in the
repository. The gold-on-navy identity, Playfair/Inter pairing and component system
are original and intact. The site looks unfinished because content is missing, not
because it copies anything.

**Your decision:** preserve the identity; the reference is inspiration only; make
our own identity distinctive, premium and content-rich.

**Recorded.** §7 makes the identity *more* itself: no token, typeface or palette
change. Distinctiveness comes from real content, photography and structure — not
from restyling.

---

### 1.8 Protected features — *verified intact*

**Plain terms.** Super Admin protections, 9 roles / 22 permissions, the MFA gate,
prayer privacy, member accounts, sermons, quizzes, events and announcements are all
present and passing 27/27 tests.

**Your decision:** preserve all of them.

**Recorded.** Nothing in this plan removes or weakens any. The AI Assistant and
Human Support Centre remain **planned only** — they exist in the requirements
document, not in code, and this plan does not claim otherwise.

---

## 2. Exact files requiring changes

### 2.1 Migration (one file, one entry)

| File | Change |
| --- | --- |
| `src/lib/db/schema.ts` | add `EVENTS_DATE_ONLY` SQL constant; append `{ name: "008_events_date_only", sql: … }` to `MIGRATIONS` (see §6 for the number) |

### 2.2 Data / seed

| File | Change |
| --- | --- |
| `src/lib/db/seed.ts` | `seedEvents()` — replace the single placeholder with the three real records, unpublished, `starts_at` NULL, `starts_on` set |
| `src/lib/db/seed.ts` | `seedSermons()` — replace the two placeholders with the three real summaries, unpublished |
| `src/lib/db/seed.ts` | `seedServiceTimes()` — write the confirmed 07:20–10:30 / 19:20–21:00 |
| `src/lib/db/seed.ts` | `seedBranches()` — HQ address, city, region, GPS (only details you approve) |

### 2.3 Library

| File | Change |
| --- | --- |
| `src/lib/content.ts` | `getEvents()` — select `e.starts_on`, map to `startsOn`; order by `COALESCE(starts_at, starts_on::timestamptz)` |
| `src/lib/content.ts` | `EventRecord` type — add `startsOn: string \| null` |
| `src/lib/church.ts` | `PENDING_VERIFICATION` — add asset-status entries (§3.2) |

### 2.4 Public pages — visitor experience

| File | Change |
| --- | --- |
| `src/app/(site)/events/page.tsx` | render date-only events; **stop rendering `drafts` publicly**; remove "Nothing is invented to fill the space" and the "Awaiting confirmation" section |
| `src/app/(site)/events/[slug]/page.tsx` | show the date without a time; remove the `PendingBadge` for unpublished details |
| `src/app/(site)/services/page.tsx` | real times; remove three "Awaiting confirmation" fallbacks and the placeholder paragraph |
| `src/app/(site)/branches/page.tsx` | confirmed address/GPS; remove five fallbacks |
| `src/app/(site)/contact/page.tsx` | confirmed details only |
| `src/app/(site)/page.tsx` | remove public `PendingBadge` (lines 168, 395) and the placeholder sentence (387) |
| `src/app/(site)/about/page.tsx` | remove the "Awaiting confirmation" eyebrow (167) |
| `src/app/(site)/sermons/[slug]/page.tsx` | keep the media notice only for published items |
| `src/app/(site)/legal/privacy/page.tsx` | remove "(official contact details awaiting confirmation)" |
| `src/components/site/footer.tsx` | remove the explanatory paragraph (78) |
| `src/components/site/branch-map.tsx` | render only when coordinates exist; no "AWAITING CONFIRMATION" overlay |
| `src/components/site/page-hero.tsx` | optional image slot for the photography work (additive, no layout change) |
| `src/app/(auth)/register/page.tsx` | account ≠ church membership sentence |
| `src/app/(auth)/login/page.tsx` | same, one line |

### 2.5 Admin

| File | Change |
| --- | --- |
| `src/app/admin/events/page.tsx` | date-only display for `starts_on`; approval control for publication |
| `src/lib/actions/admin-extras.ts` | accept `starts_on`; validate it is a date, not a timestamp |

### 2.6 Assets

| File | Change |
| --- | --- |
| `public/images/` | **new directory** — the only place church photographs may live |
| `public/icons/*`, `og-image.jpg` | regenerated **only** from a supplied file |
| `docs/CONTENT-CHECKLIST.md` | asset status tracking |

### 2.7 Docs

| File | Change |
| --- | --- |
| `docs/OPERATIONS.md` | asset replacement runbook |
| `docs/PHASE-1-REVIEW.md` | not modified |
| `docs/CORRECTION-REPORT.md` | findings already recorded; update status as items close |

**Files explicitly not touched:** `src/lib/governance.ts`, `src/lib/rbac.ts`,
`src/lib/auth/*`, `src/lib/actions/mfa.ts`, `src/middleware.ts`, `src/lib/prayer.ts`,
`public/sw.js`, and every migration `002`–`006`.

---

## 3. Assets — exactly what is needed

### 3.1 The list

| # | Asset | Purpose | Minimum spec | Priority |
| --- | --- | --- | --- | --- |
| 1 | Church logo | header, footer, OG image, all 7 icons | SVG preferred, or PNG ≥2000px on transparent | **highest** |
| 2 | Head Pastor portrait | home "Our shepherd", `/about` | ≥1200px on the long edge, portrait orientation | high |
| 3 | Head Pastor photograph (secondary) | about/leadership | optional | medium |
| 4 | Congregation — worship | home hero or gallery | ≥1600px wide | high |
| 5 | Congregation — 3–6 further images | gallery strip | ≥1200px wide each | medium |
| 6 | HQ building or exterior | `/branches`, `/visit` | ≥1600px wide | medium |
| 7 | Ministry/outreach images | `/ministries` | optional | low |

**Constraints that cannot be relaxed:**

- **Genuine photographs of this congregation and this pastor.** Not stock, not
  AI-generated, not another church's building.
- **Permission for every image of a person**, and parental consent for minors — a
  photograph of a child on a public website is a safeguarding matter, not a design
  choice.
- **No EXIF GPS** in published files (strip on ingest).
- Alt text describing what is actually shown.

### 3.2 The logo problem your clarification creates

You will supply *similar replacements* for the original files. That has one
important consequence: **a replacement mark is not the church's official logo, and
never becomes official merely by being uploaded.** Stated plainly — if the
replacement differs from the real mark, publishing it under the church's name is a
misrepresentation, however good it looks.

**Proposal — three permanent states, visible in code and admin:**

| State | Meaning | Can appear publicly? |
| --- | --- | --- |
| `official` | the church's actual artwork, supplied and confirmed by leadership | yes, as the official mark |
| `interim` | a reconstruction or a similar replacement | **yes, but only as an unmarked temporary stand-in** — never captioned or claimed as official |
| `missing` | nothing supplied | fall back to a wordmark; no invented symbol |

Concretely:

- `PENDING_VERIFICATION.logo` (`src/lib/church.ts`) already exists — it is extended
  to record the state and the date last reviewed.
- `src/components/brand/logo.tsx` keeps the reconstruction but gains an explicit
  `status: "interim"` prop, and its header comment stops saying the geometry
  should be replaced "before final production" (it currently implies a fixed
  deadline that has now slipped) and instead states the standing rule.
- **No "temporary logo" badge is shown to visitors.** A public visitor should not
  be told the church's identity is provisional — that is our internal problem, and
  labelling it would be worse than the plain mark. The honesty requirement applies
  to *content claims*, not to our own asset workflow. **Flagging this as a
  judgement call you may overrule:** if you would rather see a visible marker, it
  is one component away.
- Admin (`/admin/content`) shows the state, so leadership can see at a glance
  whether the mark is official.

**Why this keeps the website replaceable later.** All references go through
`LogoMark` and a single `public/images/` convention. Replacing assets is a file
drop plus a state change — **no page redesign, no component rewrite**. That is the
"organised so originals can be replaced later" requirement, satisfied structurally.

### 3.3 Incorporation order

| Step | Action | Blocked by |
| --- | --- | --- |
| 1 | Create `public/images/` and the manifest of expected filenames | nothing |
| 2 | Build image components with alt text and dimensions, rendering a neutral placeholder when a file is absent | nothing |
| 3 | Integrate photographs as files arrive, one surface at a time | assets |
| 4 | Regenerate icons from the supplied mark | asset 1 |
| 5 | Flip the logo state to `official` | leadership confirmation |

Steps 1–2 can proceed **now** and are why this work does not block the project.

---

## 4. The sermon records — exactly what is missing

### 4.1 What exists today

| Slug | Title | Preacher | Date | Summary | `notes` | Published |
| --- | --- | --- | --- | --- | --- | --- |
| `sermon-placeholder-1` | "Latest Sunday message" | NULL | NULL | generic admin text | NULL | false |
| `sermon-placeholder-2` | "Word for the week" | NULL | NULL | identical generic text | NULL | false |

Seeded at `src/lib/db/seed.ts:957–978`. Neither is a real sermon.

### 4.2 What is required to create the three real records

For **each** of the three:

| Field | Column | Needed from you | If absent |
| --- | --- | --- | --- |
| Sermon title | `title` | **yes** | cannot create the record |
| Who preached | `preacher` | **yes** | leave NULL, do not guess |
| Date preached | `preached_on` | **yes** | leave NULL; order becomes unreliable |
| **The AI-generated summary text** | `summary` | **YES — the actual text** | **blocks the record** |
| Fuller notes | `notes` | optional | NULL; provenance marker still written |
| Scripture references | `scripture_refs` | optional | empty |
| Series | `series_id` | optional | NULL |
| Recording | `audio_url`/`video_url` | optional | `media_status = 'awaiting_asset'` |

**The blocking gap is the summary text itself.** Everything else can be left NULL
honestly; the summary cannot be invented, because it is the content.

### 4.3 Provenance handling

- `summary` holds the AI-generated summary **verbatim as supplied**.
- `notes` begins with `AI-generated summary — pending church review. Not a transcript.`
  so the origin is visible in admin and cannot be mistaken for a transcript.
- `is_published = false` — `getSermons()` filters `is_published = true`
  (`src/lib/content.ts:388–412`), so drafts cannot appear on `/sermons`,
  `/portal/teachings` or the sitemap. **No schema change needed** — `sermons` has no
  `content_status` column and does not need one.
- Publication requires a named church reviewer. That is a process control, recorded
  in `docs/OPERATIONS.md`, not a database constraint.

---

## 5. Is a migration necessary for date-only events? **Yes.**

`events.starts_at` is `timestamptz NOT NULL`? No — it is nullable, but it is a
*timestamp*. A date cannot be stored in it without a time. Verified against
`src/lib/db/schema.ts:367–387`.

Alternatives considered:

| Option | Verdict |
| --- | --- |
| Store midnight, hide the time in the UI | **Rejected** — the data lies, and any consumer (admin, calendar export, sitemap) or future developer reads a midnight service |
| Store 07:20 | **Rejected** — asserts the special programme runs at the normal service time |
| Store date as text in `summary` | **Rejected** — unqueryable, unsortable, unformattable |
| **Add nullable `starts_on date`** | **Chosen** — a date is a date; no information is fabricated |

### The migration (proposed, not created)

```sql
-- 008_events_date_only
ALTER TABLE events ADD COLUMN IF NOT EXISTS starts_on date;
CREATE INDEX IF NOT EXISTS events_starts_on_idx ON events (is_published, starts_on);
```

Two statements, both additive. No row is rewritten, no column is dropped or
retyped, no default is applied, and existing rows keep `starts_on = NULL`. Nothing
in the database changes meaning.

**Consistency guard (code, not schema).** In `admin-extras.ts` and the seed: if
`starts_at` is present, `starts_on` must equal its date in `events.timezone`;
setting both inconsistently is a validation error. Without this rule, two date
fields would eventually disagree.

---

## 6. Coordinating the date-only migration with security migration `007`

### 6.1 The conflict

Phase 2's plan reserves `007_phase2_security`. This migration also wants the next
free number. Migrations here are a **forward-only array** in `src/lib/db/schema.ts`
and are tracked by **name** in `schema_migrations` — so the numbers are labels, not
ordering logic, but a duplicate label would be confusing and the array order is
what actually applies them.

### 6.2 Recommendation: number by dependency, not by arrival

| Migration | Number | Why |
| --- | --- | --- |
| `007_phase2_security` | **007** | Reserved in an approved-by-you plan; touches security. **Do not renumber it** |
| `008_events_date_only` | **008** | Content, no security impact, and independent of 007 |

**Order of application matters more than order of authorship.** Both are additive
and touch disjoint tables, so either sequence is safe. Applying `007` then `008` is
simplest because it matches the numbers.

### 6.3 If you approve the content work before Phase 2

Then `008` would be applied while `007` does not yet exist. **The array is ordered,
so a gap is fine** — `schema_migrations` records names, and `007` is simply applied
later, appended *before* `008` in the array. Two rules keep this clean:

1. **Never renumber an applied migration.** A name in `schema_migrations` is
   permanent; changing it re-runs or skips work.
2. **Insert new entries in dependency order in the array**, not chronological
   arrival order. The array is the source of truth for a fresh install.

**The alternative I recommend against:** making the content work `007` and pushing
security to `008`. It renumbers a migration you have already reviewed in a
security plan, for a content column. Not worth the confusion.

### 6.4 How the two are tested together

- Fresh empty database → `npm run db:migrate` → asserts `002`…`008` all apply in one
  pass and `schema_migrations` has 7 rows.
- Existing database at `006` → apply `007` then `008` → assert both land, no data
  change.
- Existing database at `006` → apply `008` only → assert success, then `007` later →
  assert success.

---

## 7. Proposed homepage and navigation structure

**Nothing here restyles the site.** Tokens, typefaces and palette are unchanged.
The change is **structure and content order**, using what already exists.

### 7.1 Homepage — current vs proposed

| # | Current | Proposed | Rationale |
| --- | --- | --- | --- |
| 1 | Hero: "An embassy of heaven, planted for the nations" | **Keep**, with an optional congregation photograph behind it | Already strong and original; photography is the one upgrade |
| 2 | "Who we are" | **Keep** | Establishes the church immediately |
| 3 | "Our shepherd" — Head Pastor block | **Keep, with the real portrait** | Removes the only public `PendingBadge` |
| 4 | "Grow in the Word" — Teaching Academy | **Keep** | Genuine differentiator; no other church site has it |
| 5 | "Come as you are" — first-time visitor | **Keep** | |
| 6 | Contact strip with placeholders | **Replace** with *This week at the Embassy*: the next confirmed service time and the next confirmed programme **only if both exist**; otherwise the section does not render | Never show an unconfirmed item |

**Additions proposed (all conditional on real content):**

- **A. A confirmed programme strip** between hero and "Who we are" — appears only
  when an event is published and verified. Until then, absent.
- **B. A gallery strip** near the end — appears only when ≥4 approved photographs
  exist.
- **C. A short "Plan your visit" summary** on the home page, linking to `/visit`,
  once service times and the address are real.

**Deliberately not proposed:**

- a cinematic intro sequence, a countdown timer, a service-programme grid with
  calendar links, a viewing-centre finder, or a persistent message widget —
  **all of these are recognisable features of the reference**, and adopting them
  would reproduce its identity rather than express ours;
- any statistic, testimonial, "since 19xx" claim, or leadership quote that we do
  not have in writing.

### 7.2 Navigation

Current primary nav is **nine items** (`src/lib/church.ts:114–125`): Home, About,
Services, Sermons, Events, Academy, Branches, New Here, Contact.

**Problem:** nine top-level items on a phone is a wall of text, and "New Here"
sits ninth — the one item a first-time visitor most needs.

**Proposed — six items:**

| Order | Label | Route | Change |
| --- | --- | --- | --- |
| 1 | Home | `/` | — |
| 2 | **New Here** | `/visit` | moved up; first-time entry point |
| 3 | About | `/about` | — |
| 4 | **Services** | `/services` | merges Branches content? **No** — see below |
| 5 | Sermons | `/sermons` | — |
| 6 | Events | `/events` | — |
| 7 | **Academy** | `/academy` | — |
| 8 | Contact | `/contact` | — |

**Correction — that is eight, not six.** Proposing a six-item nav would require
merging or hiding routes, and **hiding `/branches` or `/services` removes
functionality**, which item F forbids. So the honest proposal is:

- **keep all nine routes** — they all exist and all serve a purpose;
- **reorder** so `New Here` is second and `Academy` sits after `Sermons`;
- **feature Academy with more prominence** in the hero or a dedicated band, since it
  is the platform's genuine differentiator;
- **on mobile, group** Services / Branches / Contact under a "Visit" subsection
  rather than flattening nine items into one list.

That is a navigation refinement, not a cut. If you want a genuinely shorter top
level, the decision of *which routes stop being top-level* is yours, not mine —
every option involves demoting a working page.

**Footer navigation stays as-is** (`NAVIGATION.footer`): Church / Grow / Connect /
Members. It is already well organised.

---

## 8. Complete test plan

### 8.1 Migration and schema

| # | Test |
| --- | --- |
| 1 | Fresh DB: `002`…`008` apply in one pass; `schema_migrations` has 7 rows |
| 2 | DB at `006` → `007` → `008`: both apply, no data change |
| 3 | DB at `006` → `008` only: applies; `007` later still applies |
| 4 | `008` is additive: row counts and checksums for `profiles`, `prayer_requests`, `sermons`, `events`, `pages`, `beliefs` identical before/after |
| 5 | Re-running `008` is a no-op (`IF NOT EXISTS`) |
| 6 | `npm run build` creates **0** database files |

### 8.2 Events

| # | Test |
| --- | --- |
| 7 | 2026-12-06 and 2026-12-13 are Sundays; 2026-12-31 is a Thursday |
| 8 | All three store `starts_on` in `Africa/Accra` with `starts_at` NULL |
| 9 | No rendered hour appears anywhere for a date-only event (grep for `12:00 AM`, `00:00`) |
| 10 | All three remain unpublished → absent from `/events`, sitemap, `/portal/events` |
| 11 | Validation rejects `starts_on` disagreeing with `starts_at`'s date |
| 12 | Ordering: date-only and timestamped events interleave correctly by date |
| 13 | Empty state: no published events → no "Awaiting confirmation" section renders |

### 8.3 Sermons

| # | Test |
| --- | --- |
| 14 | Three records exist with `is_published = false` |
| 15 | Absent from `/sermons`, `/portal/teachings`, sitemap |
| 16 | `notes` carries the "AI-generated, not a transcript" marker |
| 17 | `summary` is the supplied text, unmodified |
| 18 | Placeholder rows `sermon-placeholder-1/2` are gone; no real record is deleted |

### 8.4 Assets

| # | Test |
| --- | --- |
| 19 | Every referenced image path resolves on disk (no 404s) |
| 20 | Logo state is `interim`; no code path labels it "official" |
| 21 | `/admin/content` displays the asset state |
| 22 | No stock or generated image in `public/images/` (provenance recorded per file) |
| 23 | All content images have non-empty alt text |
| 24 | Replacing a file with the same path requires no code change (structural test) |

### 8.5 Public honesty

| # | Test |
| --- | --- |
| 25 | `grep` finds no "Awaiting confirmation" / "awaiting approval" on any `(site)` route |
| 26 | `PendingBadge` still renders in `/admin` and `/portal` (pattern preserved, relocated) |
| 27 | No phone, email, social URL or payment number in rendered HTML without approval |
| 28 | `/giving` shows no channel unless `verified` **and** `approved_at` |

### 8.6 Preserved functionality

| # | Test |
| --- | --- |
| 29 | 27/27 existing tests still pass, including MFA gate tests 24–27 |
| 30 | Prayer: anonymous submission works; visibility restricted; audit row written |
| 31 | RBAC: 9 roles / 22 permissions unchanged |
| 32 | Single-owner rule: `ASSIGNABLE_ROLES` still excludes `super_admin` |
| 33 | Academy, quizzes, leaderboard, events, announcements all reachable |
| 34 | `tsc --noEmit` clean; `npm run build` succeeds; smoke 0 5xx |

### 8.7 Regression on the app's own integrity

| # | Test |
| --- | --- |
| 35 | `data/pglite` checksum unchanged after the whole pass |
| 36 | No file deleted (`git diff --diff-filter=D` empty) |
| 37 | Route count does not decrease (55 today) |

---

## 9. Documented weakness — prayer rate limiting

Recorded because you asked for it separately.

**Current state.** `src/lib/ratelimit.ts` holds counters in a module-level `Map`.
The public prayer form is throttled to 6 submissions per hour
(`src/lib/actions/public.ts:132`) via `throttle("prayer", 6, 60*60)`.

**Weakness.** The counter lives in the process. A restart clears it; a second
instance has its own; nothing is shared. A determined spammer can exceed the
intended limit by restarting the service or by distributing across instances.

**Impact.** Public forms only — prayer and contact. No authenticated control
depends on it: login lockout uses `profiles.failed_login_count` in the database,
which is durable.

**Durable options (not implemented, for separate approval):**

| Option | Shape | Cost |
| --- | --- | --- |
| A | `rate_limit_events` table + window query | one migration, no new infrastructure |
| B | Edge/WAF rate limiting at the host | no schema, host-specific config |
| C | Both — coarse at the edge, fine in the DB | strongest, most work |

**Recommendation: A**, because it keeps the control in the application where it is
testable, and the table is small and prunable. It also needs a decision about
privacy: counting by hashed IP reuses `hashIp()` and stores no address.

This is **out of scope for the current correction work** and is listed so it is not
lost.

---

## 10. What can start now, and what is blocked

| Work | Status |
| --- | --- |
| Confirmed service times, address, GPS into the DB | **ready** — needs your approval of publishable contact details |
| Remove admin language from public pages | **ready** |
| Three event records + `008` migration | **ready**, pending your decision on numbering (§6) |
| Image components + `public/images/` structure (§3.3 steps 1–2) | **ready** — no assets needed |
| Sermon records | **blocked** — the three summary texts are not in the repository |
| Photography integration | **blocked** — assets not available (school computer) |
| Logo replacement | **blocked** — assets not available; reconstruction stays marked `interim` |
| Durable rate limiting | **separate proposal** (§9) |

**Nothing is delayed by the assets.** The two content items that matter most —
confirmed church facts and honest public presentation — need no images at all.

---

## 11. Still needed from you

1. **The three sermon summary texts** (title, preacher, date, summary) — the one
   hard blocker.
2. **Which contact details may be published**, and whether `+233 24 488 2105` is
   public-facing.
3. **Migration numbering** — confirm `008_events_date_only` after `007`.
4. **Logo-state proposal (§3.2)** — accept the three states, and the judgement call
   that visitors see no "temporary" badge.
5. **Navigation** — reorder only, or genuinely reduce the top level (which means
   demoting working pages)?
6. **Approval state for the three programmes** — what must be true before they go
   live?

**G3 remains unapproved.** Awaiting explicit approval before any implementation.
