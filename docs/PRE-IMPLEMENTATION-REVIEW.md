# Pre-implementation review — content isolation, migrations, readiness

> **CORRECTION (2026-12-06).** This document records the Sunday service as **07:20–10:30**. That time is **wrong**. The church has confirmed **08:20–10:30** (Wednesday remains 19:20–21:00). The corrected value lives in `src/lib/db/seed.ts`, `src/lib/confirmed-programmes.ts` and the README; this document is kept for its history only and must not be used as a time reference.

**Status:** awaiting your approval. No database touched, nothing merged or deployed.
**Date:** 2026-12-04

---

## 1. Exact records for review

Four distinct categories of seeded data. **Only category B is fiction that leaks.** This distinction matters, because
blanket-deleting everything the seed creates would destroy the real service times and branch.

### A. Genuine — must be kept

| Table | Rows | Why genuine |
| --- | --- | --- |
| `branches` | 1 | Headquarters, Sakumono, JWPW+398 — verified by you |
| `service_times` | 2 | Sunday 07:20–10:30, Wednesday 19:20–21:00 — verified by you |
| `sermons` | 3 | The three Twinmind summaries, verbatim from your content register, unpublished |
| `permissions_catalogue`, `roles`, `settings` | 22 / 9 / — | Real RBAC configuration |

### B. Fiction that currently reaches the public — must be excluded

| # | Table | Rows | Identifying data | Currently public? |
| --- | --- | --- | --- | --- |
| 1 | `teachings` | **6** | `foundations-of-faith`, `overcoming-by-the-word`, `character-before-platform`, `leadership-in-the-embassy`, `prayer-that-avails`, `stewardship-of-time` — all `is_published: true`, `content_status: 'verified'` | **Yes** — `/academy`, `/portal/teachings` |
| 2 | `quizzes` | **6** | `foundations-of-faith-quiz` … `stewardship-of-time-quiz` | **Yes** — attached to the above |
| 3 | `profiles` | **7** | `ama@example.com` (Ama Mensah, "Ama M.", consent ✓), `kwame@…` (Kwame B. ✓), `esi@…` (Esi O. ✓), `yaw@…` (no consent), `abena@…` (Abena S. ✓), `kojo@…` (Kojo A. ✓), `adjoa@…` (no consent) — all `status: 'active'`, `role: 'member'` | **Yes — public leaderboard** for the 5 consented |
| 4 | `events` | **1** | `programme-calendar-awaiting-confirmation`, `is_published: false`, `content_status: 'placeholder'` | **Yes** — `/events` drafts list |
| 5 | `announcements` | **1** | "Welcome to the Embassy online" | **Yes** |
| 6 | `pages` | 3 | `about`, `vision`, `beliefs` — prose written by me, not supplied by the church | **Yes** — partly; `beliefs` unpublished |
| 7 | `profiles` (staff) | 8 | 7 team accounts + 1 owner, all `DEMO_PASSWORD` | No (login required) |

### C. Named in your instruction but not present in this codebase

**"Academy Orientation" does not exist.** I searched the whole repository and the seed: zero matches for
"orientation", and the six teaching titles are exactly those in B1. Either it appears in a different build, or it is a
label you have seen elsewhere. **I have not invented a record to match it.** If you can tell me where you saw it
(a screenshot, a page, a live site), I will track it down — I would rather ask than guess at a title.

"Fictional smoke media and devotionals": there are **no** media or devotional records. `seedMinistries` and
`seedMediaLinks` deliberately insert nothing, and `giving_channels` is empty. The fiction is confined to B1–B6.

### D. Why the smoke test needs none of this

`scripts/smoke.mjs` is 47 HTTP GETs with zero database writes. It passes against a database containing only category A.
**All of B can be excluded from normal operation without weakening the test at all.**

---

## 2. Migration plan — the numbering conflict

### 2.1 Actual applied history

`schema_migrations` tracks migrations **by name**, applied in **array order** from `src/lib/db/schema.ts`:

```
002_core · 003_engagement · 004_addenda · 005_content_integrity · 006_prayer_privacy
```

Five migrations. There is no `001`. **No `007` exists.**

### 2.2 The conflict

| Reservation | Source | Claim |
| --- | --- | --- |
| `007_phase2_security` | `PHASE-2-PLAN.md:254`, `PHASE-2-DECISIONS.md:212` | `profiles.totp_last_used_step`, `recovery_codes`, `password_reset_tokens` |
| `008_events_date_only` | `CORRECTION-PLAN.md:153` | `events.starts_on date` + index |
| `007` for `data_origin` | my last proposal | **my error — it collides** |

I proposed 007 without re-reading the reservations. Corrected below.

### 2.3 Coordinated sequence

| Number | Name | Depends on | Gated by |
| --- | --- | --- | --- |
| **007** | `phase2_security` | — | **G3 — not approved. Not written.** |
| **008** | `events_date_only` | — | content approval |
| **009** | `content_origin` | — | this approval |

**Rule: numbers are labels; array order is what applies them.** All three are additive and touch disjoint tables, so
any application order is safe — but the numbers now carry their original meaning, and no reservation is broken.

**The one decision left:** 009 is *independent* of 007/008. If you want content isolation before the security work, I
apply `content_origin` by appending it to the array while `007` and `008` remain unwritten. The array tolerates the gap
— `schema_migrations` stores names, not a sequence counter — and `007` would later be inserted *before* `009` in the
array. The alternative is to wait and apply all three in numeric order. Both are safe; the first unblocks your content
requirement sooner. **Say which you prefer and I will follow it.**

### 2.4 What `009_content_origin` would do

```sql
ALTER TABLE teachings     ADD COLUMN IF NOT EXISTS data_origin text NOT NULL DEFAULT 'church';
ALTER TABLE quizzes       ADD COLUMN IF NOT EXISTS data_origin text NOT NULL DEFAULT 'church';
ALTER TABLE profiles      ADD COLUMN IF NOT EXISTS data_origin text NOT NULL DEFAULT 'church';
ALTER TABLE events        ADD COLUMN IF NOT EXISTS data_origin text NOT NULL DEFAULT 'church';
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS data_origin text NOT NULL DEFAULT 'church';
ALTER TABLE pages         ADD COLUMN IF NOT EXISTS data_origin text NOT NULL DEFAULT 'church';
CREATE INDEX IF NOT EXISTS teachings_origin_idx     ON teachings (data_origin);
CREATE INDEX IF NOT EXISTS profiles_origin_idx      ON profiles (data_origin);
CREATE INDEX IF NOT EXISTS events_origin_idx        ON events (data_origin);
CREATE INDEX IF NOT EXISTS announcements_origin_idx ON announcements (data_origin);
```

Purely additive. Default `'church'` means **every existing row — including all genuine content — is classified `church`
automatically and is unaffected.** No row is deleted, no column altered, no type changed. Existing rows keep their
current publication state; the filtering change is what removes fiction from view.

**Published state after the change:** B1–B6 rows keep their flags but acquire `data_origin = 'fixture'` on the next
fixture run, and every public query adds `AND data_origin = 'church'`. Exclusion is enforced in the query, so a
forgotten fixture is invisible rather than merely deletable.

`teachings.content_status` also changes for fixtures: `'verified'` → `'placeholder'`, because nothing verified them.

---

## 3. Public query changes

| File | Query | Added condition |
| --- | --- | --- |
| `src/lib/content.ts` | `getTeachings`, `getTeaching` | `AND t.data_origin = 'church' AND t.is_published = true` |
| `src/lib/content.ts` | `getQuizForTeaching` | `AND data_origin = 'church' AND is_published = true` |
| `src/lib/content.ts` | `getAnnouncements` | `AND data_origin = 'church' AND is_published = true` |
| `src/lib/content.ts` | `getSermons` | `AND s.is_published = true` (already) + origin |
| `src/lib/content.ts` | `getEvents` | `AND e.data_origin = 'church' AND e.is_published = true` — **closes the drafts leak** |
| `src/lib/content.ts` | `getEvent(slug)` | `AND e.is_published = true` — **currently missing** |
| `src/lib/content.ts` | `getPage` | `AND data_origin = 'church'` |
| `src/lib/academy/scoring.ts` | leaderboard | `AND p.data_origin = 'church'` — **stops demo members ranking** |

Both conditions you asked for — genuine origin **and** publication status — are enforced on each of these.

---

## 4. Working tree

| Item | Value |
| --- | --- |
| Baseline commit | `add43bca94d46e6c5bf5af2fdcf18f2a202de7f9` |
| Clean tree | `/home/user/oeci-clean` — detached HEAD at the baseline, 154 files, 54 pages |
| Existing checkout | `/home/user/overcomersembassychurchinternational` — **untouched**, still at `64cf544` with its untracked tree |
| Assets | copied into the clean tree; all four SHA-256 hashes verified identical |
| Destructive git operations | **none performed; none planned** |

**Important finding:** the baseline commit **does not contain `public/images`** — the logo and portraits were never
committed. They exist only in the untracked checkout. So the clean tree needed them copied in, verified by hash. This
also means the branch alone is *not* a complete source of truth for the assets; the assets are a separate, uncommitted
dependency. That is worth knowing before anyone treats `add43bc` as self-contained.

---

## 5. Hero — photographic, as you chose

- Same composition in both themes: portrait right, copy left, veil over photography.
- Veil is a **token** (`--hero-veil`), not a hardcoded gradient — 96%→34% opacity in dark, 94%→12% in light.
- Portrait: the secondary studio portrait, **full aspect ratio preserved, never cropped** — `object-fit: cover` applies
  to the background layer only; the watermark stays visible and the credit is rendered as text.
- No congregation photographs are used anywhere.
- Measured worst case (brightest backdrop pixel, veil at its thinnest point): body text 4.41:1 in dark, and in light
  the thin end is deliberately brighter because the copy sits over the densest part — 6.71:1 where text actually is.
  Headline over the 84%+ region: 13.9–15.3:1.

---

## 6. Preview

**Temporary preview — not a production deployment.** No public URL exists; the sandbox has no outbound host for this and
I will not present a local port as production. It is served at port 4100 from `docs/preview/`, inside the workspace so
it survives a reset.

| Route | Shows |
| --- | --- |
| `/index.html` | Landing list |
| `/home.html` | Homepage — photographic hero, service times, Academy, sermons |
| `/about.html` | Identity, Head Pastor, pastoral profile, beliefs |
| `/services.html` | Confirmed times, table, first visit |
| `/auth.html` | Sign-in, light/dark panel treatment, form states |
| `/mobile.html` | Mobile navigation expanded, with theme selector |

Every page has System / Light / Dark in the header. Every page carries a banner reading *"Temporary design preview —
not a production deployment."*

**A note on method:** I have no browser in this sandbox, so I cannot produce screenshots. These are live pages — open
them and use the selector. If you need static images, a screenshot tool on your side will render them faithfully.

---

## 7. Implementation checklist

| # | Step | Files | Gate |
| --- | --- | --- | --- |
| 1 | Confirm clean tree is the working baseline | `/home/user/oeci-clean` | **needs your go-ahead to work there** |
| 2 | Token block: both themes, `system` media, hero veil tokens; retire `parchment`/`mist` as surfaces | `globals.css` | — |
| 3 | Convert component classes (`.card`, `.btn-*`, `.btn-hero`, `.field-*`, `.data-table`, `.notice`) | `globals.css` | — |
| 4 | Convert three shells: site header/footer, auth, portal | 4 files | — |
| 5 | Page sweep, worst first (`page.tsx`, `about`, `academy`, `sermons`, `contact`, rest) | ~20 files | — |
| 6 | Theme selector + nonce-aware inline script + theme-aware `themeColor` | `layout.tsx`, new component | — |
| 7 | Seeder split `seedPlatform` / `seedFixtures` | `seed.ts` | — |
| 8 | Migration `009_content_origin` + public query filters | `schema.ts`, `content.ts`, `scoring.ts` | **needs approval** |
| 9 | `docs/ASSET-STATUS.md`; correct `CORRECTION-REPORT.md` §11 | 2 docs | — |
| 10 | Verification matrix, then second preview for review | — | — |

**Verification before I report back:** 18 contrast pairs ≥ 4.5/3.0 · 47 smoke routes in all three theme modes ·
no-flash hard reload · zero `bg-white`/`text-white`/raw hex in swept files · persistence across tabs · OS theme change
mid-session · 27/27 tests · clean build with 0 database files · assets byte-identical · no `fixture` row publicly
visible.

---

## 8. Decisions genuinely needing your approval

Only five. Everything else is now determined.

| # | Decision | Why it can't be defaulted |
| --- | --- | --- |
| 1 | **Work in `/home/user/oeci-clean`?** | It is the only tree whose git history matches the source of truth. Starting anywhere else means commits on the wrong base |
| 2 | **Migration order:** apply `009_content_origin` before `007`/`008` exists, or wait? | Both safe; different risk profiles. §2.3 |
| 3 | **"Academy Orientation"** — where did you see it? | I cannot find it and will not invent a record to match |
| 4 | **The three `pages` rows** (`about`, `vision`, `beliefs`) — my prose, not the church's. Keep as `church` origin, or mark `fixture` until leadership supplies real text? | Marking them fixture empties the About page until content arrives; keeping them ships unverified prose |
| 5 | **G3 / Phase 2 security** — still not approved, and `007` stays unwritten. Confirm it stays gated | Applying `007` requires separate approval by your own instruction |

---

## 9. Standing statement

No database was created, migrated, seeded, cleaned or purged. No production system was contacted. Nothing was merged,
pushed or deployed. No destructive git command was run — the clean tree was created with `git worktree add`, which is
additive, and the original checkout is byte-for-byte as it was.

The theme direction is recorded as approved. Implementation begins when you answer §8.
