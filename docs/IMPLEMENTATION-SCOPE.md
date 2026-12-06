# Final implementation scope — theme system and source preservation

> **SUPERSEDED — read this first (2026-12-06).**
> This record predates the church's written confirmation of 2026-12-06 and is kept for
> audit history only. Two of its statements are now **wrong** and must not be relied on:
>
> 1. **The photographer's identity is unknown, and no attribution is guessed.** The church
>    has confirmed that the signature graphic is not the photographer's name and that it does
>    not know who made the portraits. No attribution is invented or published anywhere on the
>    site. Earlier drafts of this file speculated a studio name; that guess is retired and is
>    not recorded here.
> 2. **Permission is no longer outstanding.** The church has authorised publication of every
>    photograph it supplied. All twelve supplied files are accounted for in
>    `docs/premium-visual-review/PHOTOGRAPHS.md`, and ten are published.
>
> The current, authoritative records are `docs/ASSETS.md` and
> `docs/premium-visual-review/PHOTOGRAPHS.md`.

**Status:** awaiting approval. Nothing modified, merged, cleaned or deployed.
**Date:** 2026-12-04
**Companion:** `docs/THEME-SYSTEM-PROPOSAL.md` (design), live preview at port 4100.

---

## 1. Source preservation — verified

You asked for the exact branch and commit, and proof it holds the whole application. Here it is.

| Item | Value |
| --- | --- |
| Branch | `arena/56f524f6-overcomersembassychurchinterna` |
| Remote commit | **`add43bca94d46e6c5bf5af2fdcf18f2a202de7f9`** |
| Files in tree | **154** |
| `page.tsx` routes | **54** |
| Key entries present | `package.json`, `next.config.ts`, `src/lib/db/seed.ts`, `scripts/` (11 files) |
| `main` | `64cf54413c42aab72b46bd48db3fee10e5af65e2` — README only |

**Finding:** the full application exists at `add43bc` on the remote branch. It is intact. The local workspace being
reset to `64cf544` says nothing about the remote — the remote was never touched, and `git ls-remote` confirms both refs
are where they should be.

**This is the source of truth.** Operations that would still be forbidden even with approval: force-push, branch
deletion, history rewrite, and merging. I have done none of them and will not.

**Practical consequence:** the local checkout is currently a *clone of `main` plus an untracked working tree*. The
working files happen to be the full platform (they survived the reset), but git does not know that. When implementation
is approved, the first step must be to **restore the local branch to `add43bc`** so the working tree and history agree —
otherwise every future commit sits on the wrong base and the first push would look like a 154-file rewrite of `main`.

Until then I am not running `git reset --hard`, `git pull`, or any branch operation.

---

## 2. Smoke content — investigation and safe approach

I inspected the actual scripts, not just the seed file. Findings:

### 2.1 What the smoke test actually is

| Item | Finding |
| --- | --- |
| `scripts/smoke.mjs` | **47 route checks over HTTP GET.** Zero database writes — no `INSERT`, no `DELETE`, no `TRUNCATE`, no seed call |
| `scripts/db-seed.ts` | Developer-run seeding; refuses to run in production (`assertSeedAllowed`, no override) |
| `scripts/dev-session.ts` | Dev-only session cookie endpoint; `next start` disables it (404) |
| `scripts/create-owner.ts` | Interactive real-owner creation; refuses if an owner exists |

So the test harness is already isolated and read-only. **The problem is not the test — it is the seed data.**

### 2.2 What the seed inserts, and which parts are fictional

| Seeder | Content | Fictional? | Reaches public? |
| --- | --- | --- | --- |
| `seedPermissions`, `seedRoles`, `seedSettings` | RBAC, 9 roles, 22 permissions | No — real config | n/a |
| `seedSuperAdmin`, `seedTeam` | Accounts with `DEMO_PASSWORD` | **Yes** | No (login required) |
| `seedPages` | About, vision, mission text | **Partly** — the prose is written by us, not supplied | **Yes** |
| `seedBranches` | HQ + confirmed service times | No — verified facts | Yes ✓ |
| `seedMinistries` | **Nothing** — deliberately empty | — | — |
| `seedGivingChannels`, `seedMediaLinks` | Empty placeholders | — | — |
| `seedTeachings` | **6 teachings published `true`, `status: 'verified'`** | **Yes — invented courses** | **Yes** |
| `seedQuizzes` | Quizzes attached to those teachings | **Yes** | **Yes** |
| `seedSermons` | 3 real summaries (from the register) | No — supplied, unpublished | No ✓ |
| `seedEvents` | 1 "Programme calendar — awaiting confirmation" | **Yes**, but labelled | **Yes** |
| `seedAnnouncements` | "Welcome to the Embassy online" | **Yes** | **Yes** |
| `seedDemoMembers` | **7 invented people** (`ama@example.com`, Ama Mensah, Kwame Boateng…) | **Yes** | **Yes — leaderboard** |

### 2.3 The three concrete leaks

1. **Demo members are eligible for the public leaderboard.** `seedDemoMembers` sets `status:'active'` and
   `leaderboard_consent:true` on four of the seven. `src/lib/academy/scoring.ts` selects exactly
   `WHERE p.status = 'active'` and renders any consented profile by display name. So **"Ama M.", "Kwame B.", "Esi O.",
   "Abena S.", "Kojo A." can appear on the public leaderboard as if they were real congregants.** This is the most
   serious finding — it would put invented people in front of visitors on a page about church achievement.
2. **Six teachings marked `verified` and published.** The Academy publicly presents "Foundations of Faith",
   "Overcoming by the Word", "Character Before Platform", "Servant Leadership in the Embassy", "Prayer That Avails",
   "Stewardship of Time" — all written by me, none supplied by the church, all labelled *verified*. That word is doing
   work it should not: "verified" should mean the church confirmed it.
3. **`/events` renders its `drafts` array publicly.** `events/page.tsx:19` splits confirmed from drafts and then
   renders `drafts` at line 89 in a "Not yet scheduled" list. It is labelled, so it is honest — but it is still
   rendering unpublished records on a public page, which is the shape you asked to close.

### 2.4 Proposed safe approach

Principles: tests keep working, fictional data becomes disposable, public pages can only show church-confirmed data,
nothing genuine is deleted, production is never touched.

**A. Separate the two seeders.** Split `seedAll()` into:

- `seedPlatform()` — permissions, roles, settings, pages skeleton, branch and service times. Real configuration. Runs
  anywhere that is not production.
- `seedFixtures()` — demo accounts, demo members, sample teachings and quizzes, sample announcements, the placeholder
  event. **Disposable by definition.** Never runs against a database that holds real content.

They are separate functions, separate npm scripts (`db:seed` vs `db:fixtures`), and `seedAll` becomes an explicit
composition so nothing silently gets both.

**B. Mark fixture data at the data layer, not by convention.** Add a `data_origin` column
(`'church' | 'fixture'`) with default `'church'`, plus a partial index on `data_origin = 'fixture'`. Then:

- every `seedFixtures` insert sets `'fixture'`;
- a single `purgeFixtures()` deletes `WHERE data_origin = 'fixture'` — a targeted delete that **cannot** touch a
  church record, because genuine content defaults to `'church'`;
- public queries add `AND data_origin = 'church'`, so even a forgotten fixture is invisible rather than deleted.

This is the key design choice: **the exclusion is enforced in the query, not in a developer's memory.** If a future
fixture gets inserted and nobody purges it, it still cannot appear publicly.

**C. Fix the two labelling lies immediately once approved.** `seedTeachings` currently writes `status:'verified'` for
content nobody verified → change to `'placeholder'` with `is_published:false`. The leaderboard gains a
`data_origin = 'church'` filter, so demo members can never rank publicly regardless of consent flags.

**D. Isolated disposable test data.** Tests and smoke runs get a throwaway directory per run
(`PGLITE_DATA_DIR=/tmp/oeci-test-$$`), migrated and destroyed afterwards. Each PGlite directory is prefixed on the same
command line, per the standing rule, and `data/pglite` is never the target. Production is unreachable: seeding refuses
under `NODE_ENV=production`, and `assertSeedAllowed` has no override.

**E. What this deliberately does not do.** It does not delete the existing fictional rows in any database — there is no
database to delete them from, and the workspace reset did not delete any records; it removed the files entirely. It does
not touch production. It does not delete the three real sermon drafts.

**Scope note:** `data_origin` needs a migration — number **`007`** (next free). It is additive: one nullable-safe column
with a default, plus an index. No existing column changes, no renumbering, no `378b30c`/`6e1bcdc` history touched.

---

## 3. The six decisions, settled

Your message resolves five of the six outright. Here is each, with what I will build.

| # | Decision | Your instruction | What I will implement |
| --- | --- | --- | --- |
| 1 | **Gold tokens** | `#c8a45c` for brand gold and gold fills; `#7a5c1e` for gold text/links on light; dark navy text on gold buttons | Two tokens: `--accent` (always `#c8a45c`) and `--accent-text` (`#c8a45c` dark / `#7a5c1e` light). `--on-accent` = `#070b16` — the established ink, not a new colour |
| 2 | **Hero & auth in light mode** | No arbitrary dark blocks; both respond to the theme; light treatment with adaptive overlays; layouts/branding/content consistent | Hero gradient becomes a token (`--hero-bg`): navy ramp in dark, white→`#eef1f5` neutral wash in light. Auth brand panel becomes `--surface` in light, `--surface` navy in dark. Same grid, same copy, same portraits |
| 3 | **GitHub preservation** | Identify branch + commit, confirm completeness, preserve, no force-push/delete/rewrite/merge | Done in §1. `add43bc` is source of truth. Zero destructive git operations |
| 4 | **Original assets** | Preserve logo + 3 derivatives; don't regenerate; keep photographer attribution, aspect ratios, watermarks; **record that originals are missing**; don't call derivatives masters | A `docs/ASSET-STATUS.md` recording exactly that. No regeneration. Attribution and full aspect ratio retained. Derivatives described as *derivatives*, never as masters |
| 5 | **Smoke content** | Keep tests working; isolated disposable data; no fictional programmes/media/devotionals in normal data; don't delete genuine content; don't touch production | §2 in full — seeder split, `data_origin`, query-level exclusion, per-run temp DBs |
| 6 | **Preview + scope** | Accessible preview of six surfaces in both themes; label temporary; then six decisions + final scope | Preview live on port 4100 (four pages, three theme modes, mobile drawer). This document is the scope |

**One decision remains open, and I need a word from you:** the auth brand panel and the homepage hero now follow the
theme. That means **in light mode there is no large dark surface anywhere on the public site.** That is exactly what you
asked for, but it does change the homepage's character noticeably. The alternative — a photographic hero with a dark
overlay over the portrait rather than a flat panel — is also available and arguably stronger in light mode. I have built
the version you specified and will show it before committing to either.

---

## 4. Final implementation scope

### 4.1 In scope

| # | Work | Files | Risk |
| --- | --- | --- | --- |
| 1 | Token block in `globals.css` — roles for both themes, `system` media queries, retire `parchment`/`mist` as surfaces | `src/app/globals.css` | none alone (nothing consumes it yet) |
| 2 | Convert component classes to roles (`.card`, `.btn-*`, `.chip`, `.field-*`, `.prose-sacred`, `.data-table`, `.notice`) | `globals.css` | low, contained |
| 3 | Convert three shells: site header/footer, auth layout, portal shell | 4 files | medium — every page |
| 4 | Sweep page bodies, worst first (`page.tsx` 7/24/11, `about`, `academy`, `sermons`, `contact`, rest) | ~20 files | medium — visual regression |
| 5 | Theme selector component, nonce-aware inline script, theme-aware `themeColor` | `layout.tsx`, `middleware.ts` (read-only use of nonce), new component | medium — CSP |
| 6 | Seeder split + `data_origin` migration `007` + query filters | `seed.ts`, `content.ts`, `scoring.ts`, `schema.ts`, new migration | medium — schema |
| 7 | `docs/ASSET-STATUS.md`, correct `CORRECTION-REPORT.md` §11 | 2 docs | none |

### 4.2 Explicitly out of scope

Redesign, new pages, new features, navigation reordering, copy changes, photography changes, giving functionality,
social links, contact publication, `prefers-contrast` tuning, deleting `LegacyLogoMark`, merging, deploying, and any
operation against a production database.

### 4.3 Verification I will run before asking you to accept it

| Check | Bar |
| --- | --- |
| Contrast, both themes | 18 defined pairs, all ≥ 4.5 text / ≥ 3.0 non-text (already passing in the preview) |
| Routes | 47 smoke routes respond, in each of the three theme modes |
| No-flash | hard reload in each mode; no white flash for a dark-mode visitor |
| No hardcoded colour left in converted files | `grep` for `bg-white`, `text-white`, raw hex → 0 in swept files |
| Persistence | manual choice survives a new tab; System follows an OS change mid-session |
| Both-theme visual pass | homepage, about, services, auth, portal, forms — dark and light |
| Tests | 27/27 |
| Build | clean, 0 database files created |
| Artwork | 4 assets byte-identical; aspect ratios unchanged; watermark present |
| Data | no published row with `data_origin = 'fixture'`; no fixture on the leaderboard |

### 4.4 Sequence and gates

1. Restore local branch to `add43bc` (needs your approval — it is a git operation).
2. Tokens + component classes. Nothing visible changes.
3. Shells + selector + script. Theme switching works; pages still use tokens.
4. Page sweep, worst first.
5. Seeder split + migration `007` + query filters.
6. Full verification matrix, then a second preview for your review in both themes.

Each gate is a stopping point. I will not move past 1 without approval, and I will not merge or deploy at any point
without a separate, explicit instruction.

---

## 5. Standing statement

**Nothing implemented, deleted, merged or deployed.** No database was created, migrated, seeded or cleaned. No
application file changed: `globals.css` and all `.tsx` files are as they were. The only new artefacts are this document,
`docs/THEME-SYSTEM-PROPOSAL.md`, and the preview served from `/tmp/preview` — which is temporary, local, and not
reachable as a production site.

The remote branch `add43bc` remains untouched and is the source of truth. G3 remains unapproved.
