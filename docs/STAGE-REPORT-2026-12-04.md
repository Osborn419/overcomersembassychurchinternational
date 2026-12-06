# Stage report — design system hardening and the missing Sermons page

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

**Date:** 2026-12-04
**Branch:** `arena/56f524f6-overcomersembassychurchinterna` · HEAD `64cf544` (unchanged)
**Status:** work complete in the temporary preview. **Nothing committed, pushed, merged, deployed or published.**
No database touched. No Phase 2 / G3 code written.

---

## 1. What I completed

### 1.1 Portrait task closed and the approval recorded

The church approved the three derivatives and their framed presentation. Recorded in
`docs/PRESENTATION-DERIVATIVES.md` §9, with the six approved decisions, the standing conditions, the verification
performed at the point of approval, and a note on the near-miss where a bulk replacement briefly repointed the hero.

The portrait work is now closed. It will not be revisited without a genuine technical issue.

### 1.2 A missing page was found and built

The shared header has always carried a **Sermons** link. `sermons.html` **did not exist** — the link was dead on
every page. The canonical application has `src/app/(site)/sermons/page.tsx`, so the omission was in the preview only,
but it meant one of the five primary navigation destinations led nowhere.

`sermons-page` is now built to the same standard as the rest: Dark and Light, no invented content.

What the page does, and deliberately does not do:

| Element | Treatment |
| --- | --- |
| Recordings | **None published.** An explicit "library is being prepared" state. No placeholder audio or video. |
| Three draft teachings | Listed as **unpublished, awaiting review**, labelled as written from the church's own summaries. Not presented as sermons, not presented as recordings. |
| Dates, speakers, quotations | **Absent.** Not inferred, not invented. |
| Social accounts, phone number | **Not published.** States that permission has not been given. |
| Location | Sakumono, Greater Accra Region — the confirmed fact, nothing more. |

Attribution on the three drafts carries the AI-assistance disclosure, so no reader can mistake them for supplied
material.

### 1.3 Navigation repaired and audited

- `chrome.js` pointed **Home** at `index.html` (the preview landing list) rather than the actual homepage. Fixed.
- **Portraits** added to the navigation, so the approved portrait work is reachable from every page.
- `index.html` had a corrupted nested anchor (`Before <a …>amp; after`) left by an earlier edit. Fixed.

### 1.4 Three real contrast failures found by audit, and fixed

The theme tokens had never been checked against **every surface they actually sit on**. Auditing properly found three
failures that had been shipping:

| Token | Was | Failure | Now | Result |
| --- | --- | --- | --- | --- |
| light `--border` | `#e2e5ea` | **1.26:1** on white — a hairline nobody can see | `#c9ced8` | 1.58:1 |
| light `--border-strong` | `#8b93a1` | **2.91:1** on `--surface` — below the 3:1 UI minimum | `#7d8593` | 3.50:1 |
| dark `--border-strong` | `#566a90` | **2.88:1** on `--surface-2` | `#5e7399` | 3.27:1 |

Dark `--border` also moved `#263349 → #303f59` so it clears 1.4:1 on all three dark surfaces (was 1.23:1 on
`--surface-2`).

**The audit script now parses `theme.css` directly** instead of holding a hardcoded copy of the values. The first
version of the audit was checking my own constants, which is not a check at all — it reported stale numbers and would
have kept passing while the real file drifted.

**Result: 40/40 PASS.** Every pair re-verified against the file that is actually served.

### 1.5 Link and asset audit

All eight pages, every `href` and `src`, plus the links `chrome.js` injects at runtime. **0 broken.** Two stale
references to a deleted `final/framing/` directory were found and repointed at the real review images.

---

## 2. Visual previews

There is **no browser and no headless renderer in this sandbox** (no Chromium, no Firefox, no Playwright, no cairo).
I will not claim to have screenshotted the site. Instead the two images below were **composited from the real
`theme.css` token values**, parsed out of the file at render time, with the header, notice, card, chip and
selector treatments reproduced from the actual CSS rules quoted in the render script.

They are faithful to the design system but they are **not browser output**. Layout decisions that depend on a real
layout engine — exact wrapping, flex behaviour, the mobile drawer — are not represented and must be judged in the
browser.

| File | Shows |
| --- | --- |
| `final/review/sermons-page-light.png` | The new Sermons page, Light theme |
| `final/review/sermons-page-dark.png` | The new Sermons page, Dark theme |
| `final/review/framed-light.png` | Approved portraits, Light theme |
| `final/review/framed-dark.png` | Approved portraits, Dark theme |

Accessible at `https://4100-iffvosbhkqfr9r0o54y54.e2b.app/final/review/<file>`, all verified 200.

---

## 3. What remains

### 3.1 Design and site work — can proceed without new approval

| # | Item |
| --- | --- |
| 1 | Remaining preview pages do not exist yet: `/academy`, `/events`, `/contact`, `/give`, `/portal`, `/admin`. Only the six navigation destinations are built |
| 2 | Mobile visual verification of the drawer and selector — needs a real browser, which this sandbox lacks |
| 3 | Typography and spacing refinement across all pages |

### 3.2 Blocked on you or the church — cannot proceed

| # | Item | Blocked on |
| --- | --- | --- |
| 1 | Official high-resolution logo | The 2000 px+ original. `logo.tsx` is still a reconstruction |
| 2 | Further congregation photography | Supplied images; no stock, no fabrication |
| 3 | Studio written publication permission | Superseded — church has authorised publication |
| 4 | Head Pastor's full name in the caption | Currently unassigned |
| 5 | Sermon recordings, titles, dates, speakers | The Media Team |
| 6 | Social accounts and `+233 24 488 2105` publication | Explicit go-ahead not given |
| 7 | Statement of faith wording | Church approval |
| 8 | Founding dates and history | Leadership verification |

### 3.3 Awaiting G3 — will not be touched

Phase 2 security (§2.1–2.10 of `docs/PHASE-2-PLAN.md`), migration `007_phase2_security`, and the migration chain
`008_events_date_only` → `009_content_origin`. **G3 has not been granted.** No Phase 2 code, migration or
configuration exists, and none will be written without written approval and answers to the decisions in §4 of that
plan.

---

## 4. Boundaries respected

| Boundary | Status |
| --- | --- |
| Production assets | Untouched — `public/images/people/` holds only the three originals |
| Live website | Not touched |
| Database / migrations | Not touched |
| Commits / pushes / merges / deployments | None. HEAD `64cf544`; only `M README.md` tracked |
| Destructive cleanup | None |
| Canonical repository | Unmodified |
| Phase 2 / G3 | Nothing written |
| Approved portraits | Not redesigned; approval recorded and the work closed |
| Gold-on-navy identity and System/Light/Dark | Preserved; three border tokens adjusted only to reach stated minimums |
| Untracked working tree | Preserved as instructed |

All work remains inside `docs/preview/` and `docs/`.

---

## 5. Addendum — Multi-AI collaboration policy adopted, and a repository finding

The owner issued a Multi-AI Collaboration Policy. Its most actionable clause is §3: *a new model should be able to
understand the project without relying on undocumented conversation history.* This project could not meet that
standard, so two things were done.

### 5.1 `docs/PROJECT-CONTEXT.md` created

A single model-agnostic document covering: verified repository state, verified church facts and the explicit list of
things that must not be invented, approved design decisions including the full token table and the portrait rulings,
architecture and protected features, database state and the frozen migration chain, what can and cannot be verified
in this environment, the approval boundaries, the collaboration rules, and known defects.

**44/44 factual claims in it were verified programmatically against the repository** — git refs, commit contents,
every design token parsed out of `theme.css`, all three asset hashes, all eight pages, all twelve referenced documents.
It is not a summary written from memory; it is a checked document.

`README.md` now opens with a pointer to it, so a new model lands on it first.

### 5.2 A repository finding that must be resolved by the owner

Investigating §4 (canonical repository/branch/commit) surfaced an inconsistency that had not been documented:

| Ref | Commit | Contents |
| --- | --- | --- |
| `origin/arena/56f524f6-…` (remote) | **`add43bc`** | the complete platform, 154 files |
| local `arena/56f524f6-…` | **`64cf544`** | same name, **different commit** |
| `main` (local and remote) | `64cf544` | **`README.md` only** |
| `/home/user/oeci-clean` | `add43bc` | detached worktree |

Consequences, verified rather than assumed:

- `add43bc` is **not an ancestor of `main`** and is **not reachable from any local branch**. It survives on the
  remote and in the second worktree.
- The entire working tree — `src/`, `public/`, `docs/`, `package.json`, `scripts/` — is **untracked**. Any
  `git clean -fd`, `git stash`, `git reset --hard` or `git checkout` destroys it.
- **38 files in the working tree differ from `add43bc`**, and exist nowhere else: the production owner-bootstrap
  script, the production seeding refusal, the corrected `church.ts` PENDING_VERIFICATION copy, six migrations across
  `schema.ts`/`db/migrate.ts`, the `.gitignore` rules that keep private assets out of git, and hardening across
  `middleware.ts`, `auth/*`, `actions/*`, `rbac.ts`, `env.ts` and twelve page components.

So `add43bc` is **not** the current state of the work, and the "baseline commit" language used in earlier documents is
too generous. A new model cloning `add43bc` gets a working platform but not these improvements.

**This is flagged, not fixed.** Resolving it means committing work, which is outside the approval boundary. The
options belong to the owner:

1. Commit the 38 changes on a branch and push — needs explicit approval, and the branch strategy needs care because
   the local and remote branch names already disagree.
2. Keep the current arrangement and treat this working directory as the only source of truth, accepting that it is
   one careless command from loss.
3. Establish a new, clearly-named branch from `add43bc`, apply the 38 changes, and retire the ambiguous branch name.

I recommend (3) before any further implementation work, because every additional uncommitted change increases the
exposure. I have not done it, and will not without approval.

### 5.3 Policy adopted as project rule

The policy is now recorded as a standing project rule in `docs/PROJECT-CONTEXT.md` §8, including the requirement that
no model assumes another's work is correct, that previews be labelled as real-asset / CSS-composited / browser
screenshot, and that every major contribution report what changed, which files, what was tested, what passed and
failed, what remains unresolved, and the exact commit status.
