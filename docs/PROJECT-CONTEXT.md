# PROJECT CONTEXT — read this first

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

**Purpose:** everything a new AI model or a new human collaborator needs in order to work on this project without
relying on conversation history. If this document and the chat disagree, **this document is the source of truth about
state** and the chat is not.

**Last verified:** 2026-12-04. Re-verify §1 before trusting anything else — repository state can change between
sessions.

---

## 1. Repository state — VERIFY BEFORE CHANGING ANYTHING

| Item | Value |
| --- | --- |
| Canonical repository | `github.com/Osborn419/overcomersembassychurchinternational` (private) |
| Working directory | `/home/user/overcomersembassychurchinternational` |
| Working branch | `arena/56f524f6-overcomersembassychurchinterna` |
| Branch HEAD (local) | `64cf54413c42aab72b46bd48db3fee10e5af65e2` |
| `main` (local + remote) | `64cf544` |
| `origin/arena/56f524f6-…` | `add43bca94d46e6c5bf5af2fdcf18f2a202de7f9` |
| Second worktree | `/home/user/oeci-clean` — detached at `add43bc`, 154 files |
| Tracked modification | `M README.md` only — uncommitted by design |

### 1.1 The serious repository finding — read before any git operation

**The entirety of this project is untracked.** Because of this, any `git stash`, `git clean -fd`, `git checkout`,
`git reset --hard`, `git restore` or `git add -A` can destroy the work irrecoverably.

Established 2026-12-04 by direct inspection:

- The **remote branch** `origin/arena/56f524f6-…` points at **`add43bc`** — the complete platform, 154 files.
- **`main`** points at **`64cf544`**, which contains **only `README.md`** (it is literally the initial commit).
- The **local branch** named `arena/56f524f6-…` sits at **`64cf544`**, *not* at `add43bc`. The local branch name
  and the remote branch of the same name resolve to **different commits**.
- `add43bc` is therefore **not reachable from any local branch**. It exists on the remote and in the second
  worktree. If the remote were lost and the worktree removed, the work would be gone.
- The working directory's `src/`, `docs/`, `public/`, `package.json`, `scripts/`, configs — **all untracked**.

So although `add43bc` is backed up on the remote, **a careless local git command destroys the checkout.** The safe
way to add a new model or machine is to clone fresh from the remote branch `add43bc`, not to manipulate this
directory.

### 1.2 Untracked files also differ from `add43bc`

116 tracked files are byte-identical to `add43bc`; **38 differ**. These are real, deliberate improvements made after
that commit and they exist **only** in this working directory:

- `scripts/create-owner.ts` + an `owner:create` npm script — production owner bootstrap that refuses the demo password.
- `seed.ts` — refuses to seed when `NODE_ENV=production`, no override.
- `src/lib/church.ts` — PENDING_VERIFICATION text corrected (bio outstanding, photography supplied).
- 6 migrations across `schema.ts` / `db/migrate.ts` (see §5).
- `.gitignore` — `/private-assets` and `google_drive/` never committed or served.
- `src/middleware.ts`, `src/lib/auth/*`, `src/lib/actions/*`, `src/lib/rbac.ts`, `src/lib/env.ts`, and 12 page
  components — hardened since `add43bc`.

**Consequence for a new model:** `add43bc` is *not* the current state of the work. Cloning it gets you a working
platform, but you will not have these 38 changes. Ask the owner which line is canonical before you build on either.

---

## 2. Verified church information

Only these facts may be stated as fact. Everything else is marked "awaiting confirmation" on the site.

| Fact | Value | Status |
| --- | --- | --- |
| Name | Overcomers Embassy Church International | verified |
| Motto | **WE ARE ON TOP** | verified |
| Head Pastor | Prophet Robert Darko Frimpong | verified |
| Sunday service | 07:20 – 10:30, `Africa/Accra` | verified |
| Wednesday service | 19:20 – 21:00, `Africa/Accra` | verified |
| HQ | JWPW+398, Sakumono, Greater Accra Region, Ghana | verified |
| Photographer | unknown — church has confirmed no attribution is to be made | verified |
| Telephone `+233 24 488 2105` | exists | **MUST NOT BE PUBLISHED** |
| Social accounts | exist | **MUST NOT BE PUBLISHED** |

**Not verified — must not be invented:** founding date and history, statement of faith wording, the Head Pastor's
biography/calling/ministry history, sermon recordings/titles/dates/quotations, congregation photography, the
meaning behind the motto.

### 2.1 Content rules

- Never invent a transcript, date, quotation, biography or historical fact.
- Any AI-generated prose must be **labelled as AI-generated** and left **unpublished** until approved.
- Public queries must filter on **both** genuine origin and publication status (see §5.3).
- Fictional/demo content must never be reachable from a public page.

---

## 3. Approved design decisions

### 3.1 Identity

- **Gold on navy**, confirmed by the owner. Gold is split by role:
  - `#c8a45c` — fills and accents
  - `#7a5c1e` — gold **text/links on light surfaces**
  - dark navy text on gold fills
- Light surfaces are white / cool-neutral. **Never cream, never orange.**
- Hero is photographic with a dark veil — not an arbitrary dark panel, not congregation photos.

### 3.2 Themes

Three modes: **System / Light / Dark**, in every page header. Tokens live in one place per implementation.

Current values (as served by `docs/preview/theme.css`, verified 2026-12-04):

| Token | Dark | Light | Role |
| --- | --- | --- | --- |
| `--bg` | `#070b16` | `#ffffff` | page |
| `--surface` | `#0f1a2e` | `#f7f8fa` | cards |
| `--surface-2` | `#16233d` | `#eef1f5` | raised/quiet |
| `--text` | `#f2f4f8` | `#101828` | body |
| `--text-muted` | `#a8b0c0` | `#5a6274` | secondary |
| `--accent` | `#c8a45c` | `#c8a45c` | fill |
| `--accent-text` | `#c8a45c` | `#7a5c1e` | gold text |
| `--border` | `#303f59` | `#c9ced8` | hairline |
| `--border-strong` | `#5e7399` | `#7d8593` | UI component edge |
| `--focus` | `#e4ce9b` | `#9d7c37` | focus ring |
| `--matte` | `#16233d` | `#f7f8fa` | photo mount |
| `--frame-ring` | `#5e7399` | `#6b7382` | photo hairline |

**Contrast gate: 40/40 PASS.** The audit script parses `theme.css` at run time — it must never hold a hardcoded copy
of the values, because that was tried and it silently reported stale numbers.

History worth knowing: `light --border #e2e5ea` measured **1.26:1** on white (an invisible hairline) and
`--border-strong #8b93a1` measured **2.91:1** on `--surface`, below the 3:1 UI minimum. Both were shipping before the
audit that found them. Do not "soften" these back.

### 3.3 Photographs — APPROVED, DO NOT REDESIGN

Three supplied portraits, carrying a studio watermark. Treated as **Option A**: opaque crops that keep the original
studio backdrop and the photographer's signature, because the signature is painted *on* the backdrop and cannot
survive background removal without recolouring or a visible patch — both forbidden by the owner.

| Portrait | Original | Derivative | Signature |
| --- | --- | --- | --- |
| Primary | 611 × 836 `431bf4aa…` | 554 × 831 | 1,161 stroke px, 100% exact |
| Secondary | 646 × 876 `91d6f392…` | 591 × 831 (taskbar removed) | 581 core stroke px, 100% exact |
| Tertiary | 623 × 819 `144a0fbd…` | 576 × 819 | none in source, none added |

**Standing rules, all owner-approved:**

1. Originals are **byte-for-byte untouched** and remain the only files in `public/images/people/`.
2. Derivatives are **separate files**, clearly labelled as presentation derivatives, **not masters**.
3. **No** watermark removal, modification, recreation, recolouring or addition. Ever.
4. Attribution line beneath each portrait, as **text**, not baked in — now the church's own name, since no
   photographer is to be credited.
5. Homepage and mobile hero point at the **original** `img/head-pastor-secondary.webp`.
6. Derivatives are encoded **lossless** — lossy shifted signature pixels by up to 20 levels.
7. Portrait work is **closed**. Reopen only for a genuine technical issue.

Full detail: `docs/PRESENTATION-DERIVATIVES.md`.

### 3.4 Logo — a known compromise

The supplied logo is a **cropped reference**; `src/components/brand/logo.tsx` contains a geometric
*reconstruction*. A 1200 px+/vector original is outstanding. Do not build a premium identity on the reconstruction
without flagging it.

---

## 4. Architecture

| Layer | Choice |
| --- | --- |
| Framework | Next.js 15 App Router, React 19 |
| Styling | Tailwind v4, tokens in `globals.css` |
| Database | PostgreSQL — PGlite embedded locally, node-postgres in production. **No ORM**; raw parameterised SQL |
| Auth | Opaque session tokens, SHA-256 hashed at rest, httpOnly cookies |
| Validation | zod at every server-action boundary |

```
src/app/(site)/   public website       src/lib/db/       schema, migrations, driver, seed
src/app/(auth)/   sign-in/register     src/lib/auth/     sessions, guards, credentials
src/app/portal/   members, dynamic     src/lib/academy/  marking, periods, scoring, recognition
src/app/admin/    admin, gated         src/lib/actions/  server actions by audience
```

**Preserve these — they are protected features:** Teaching Academy (`/academy`, `/portal/academy`, attempts,
results); monthly leaderboard and the collect → prepare → approve → publish recognition flow; the single protected
owner model (`src/lib/governance.ts`); AI Assistant and Human Support Centre; prayer privacy ("especially private /
Head Pastor only") and its audit trail.

Security invariants: scores are never trusted from the browser (`markAttempt` recomputes); permissions checked
server-side in every action; CSP nonce per request in `src/middleware.ts`; rate limiting on public forms; activity
logging excludes prayer content; `/api/dev/session` 404s unless `NODE_ENV !== production && ALLOW_DEV_SESSION=1`.

---

## 5. Database — frozen until G3

### 5.1 Applied migrations (in `schema.ts` array order)

`002_core` → `003_engagement` → `004_addenda` → `005_content_integrity` → `006_prayer_privacy`

### 5.2 Planned, NOT applied

| Seq | Migration | Gate |
| --- | --- | --- |
| 007 | `phase2_security` | **G3 — not granted** |
| 008 | `events_date_only` | after 007 |
| 009 | `content_origin` | after 008 |

Never renumber an applied migration. The old 007/008 conflict was resolved from real history — do not reopen it.

### 5.3 Fixture leakage — identified, not yet fixed

Six `teachings` are **published and verified** but fictional; six quizzes; seven demo members `*@example.com` on a
public leaderboard; one placeholder event visible in drafts; one announcement; three `pages`. Public query sites
needing `origin AND published` filters: `src/lib/content.ts` lines 113, 156, 174, 212, 255, 277, 352, 406, 450, 629
(629 lacks the published check) and the leaderboard in `src/lib/academy/scoring.ts`.

**"Academy Orientation" does not exist** anywhere in the repository. It was named in an owner instruction; a search
returns zero matches. Do not invent it — ask.

### 5.4 PGlite rules (learned the hard way)

Parent directory must exist first; `JSON.stringify(...)::jsonb`; no `pgcrypto`; single statement per `q()` call;
`email_normalised` is GENERATED. Schema traps: `service_times.label`; `sermons` has no `content_status`;
`events.starts_at` is timestamptz; the quiz table is `questions`.

Always run against a throwaway directory — `PGLITE_DATA_DIR=/tmp/<name>` inline. **Never** reseed, restore or reset
`data/pglite`.

---

## 6. Preview and verification

### 6.1 Preview

Served from `docs/preview/` at **port 4100**, bound `0.0.0.0`, proxied at
`https://4100-iffvosbhkqfr9r0o54y54.e2b.app/`. It is a **temporary design preview, clearly labelled as such, never
presented as production.**

Pages: `index`, `home`, `about`, `services`, `sermons`, `photos`, `mobile`, `auth`. Navigation in `chrome.js`.

### 6.2 What can and cannot be verified here — read this before claiming anything

**There is no browser and no headless renderer in this sandbox.** No Chromium, no Firefox, no Playwright, no cairo,
no apt. Attempts to install one have failed.

Therefore:

- **Real browser screenshots are impossible.** Never claim to have taken one.
- Previews of *pages* are **CSS-composited composites**: SVG built from token values parsed out of `theme.css` at
  render time, then rasterised. They are faithful to the design system but are **not** browser output, and layout
  behaviour (wrapping, flex, the mobile drawer) is not represented.
- Previews of *images* (portraits, framing, comparisons) are **genuine** — composited directly from the real asset
  files with `sharp`. Low risk of misrepresentation.
- Anything a human must judge as a *web page* has to be opened in a real browser by the owner.

Any preview handed to the owner must be labelled as one of: **real asset render**, **CSS-composited simulation**, or
**browser screenshot** (which cannot currently be produced).

### 6.3 Checks that exist

- `npm test` — 27/27 passing (as of the last run).
- `scripts/smoke.mjs` — 47 HTTP GETs, no writes. Must be preserved; it is a feature, not scaffolding.
- Contrast + link audit — 40/40 contrast pairs, 0 broken links across 8 pages (2026-12-04).

---

## 7. Approval boundaries — non-negotiable

**No model may independently do any of the following.** Each requires explicit written owner approval:

1. Modify a production database or run a migration.
2. Publish unapproved church content or photographs.
3. Commit, push, merge or deploy.
4. Perform destructive cleanup.
5. Begin Phase 2 / G3 security implementation.

Additional standing instructions:

- No force-push, branch deletion, history rewrite, or merge into `main`.
- Do not reset, overwrite or discard the existing untracked checkout.
- Identify the exact records and migration effects **before** any DB operation.
- A blank "it looks fine" is not verification. Show evidence, or state the limitation.

**Current gate position:** G2 accepted. **G3 NOT granted.** No Phase 2 code, migration or configuration exists.

---

## 8. Collaboration rules (owner's multi-AI policy, condensed)

- Multiple AI models collaborate. Chat models do architecture, research, design critique and independent review;
  agent models inspect the repo, implement approved changes, test and preview.
- **No model assumes another's work is correct.** Challenge with evidence.
- Preserve useful contributions from every model; do not overwrite another model's work.
- Avoid simultaneous edits to the same files. Use separate branches or worktrees — but note §1.1: the repository's
  refs are inconsistent, so agree *which commit* is canonical before branching.
- Every major contribution records: what changed, which files, what was tested, what passed/failed, what remains
  unresolved, and the exact commit and deployment status.

---

## 9. Known defects and unresolved questions

| # | Item | Owner |
| --- | --- | --- |
| 1 | Local branch and remote branch of the same name point at different commits; all work is untracked | owner decision needed |
| 2 | 38 files differ from `add43bc` and exist only in this working directory | owner decision needed |
| 3 | Logo is a reconstruction, not the original | church |
| 4 | Fixture content still reaches public pages (§5.3) | needs migration 009 + approval |
| 5 | Head Pastor caption name **UNASSIGNED** | church |
| 6 | No studio publication permission | photographer |
| 7 | No browser in the environment — page-level visual sign-off must be done by a human | environment |
| 8 | Preview pages `/academy`, `/events`, `/contact`, `/give`, `/portal`, `/admin` not built | next design stage |

---

## 10. Document map

| Document | Contains |
| --- | --- |
| `PROJECT-CONTEXT.md` (this) | State, facts, decisions, boundaries — start here |
| `PRESENTATION-DERIVATIVES.md` | Portrait treatment, approval record, framing measurements |
| `ARCHITECTURE.md` | Stack and security model |
| `THEME-SYSTEM-PROPOSAL.md` | Theme rationale and full token work |
| `PHASE-2-PLAN.md` / `PHASE-2-DECISIONS.md` | Gated security work, not started |
| `PRE-IMPLEMENTATION-REVIEW.md` | Fixture records, migration numbering, query sites |
| `ASSET-STATUS.md` | Asset provenance, watermark findings, addenda |
| `ASSET-PLACEMENT-PLAN.md` / `ASSET-TRANSFER-PLAN.md` | What to request from the church and the studio |
| `DESIGN-REQUIREMENT.md` | Visual redesign requirement and its blockers |
| `CONTENT-CHECKLIST.md` | Outstanding content from the church |
| `STAGE-REPORT-*.md` | Per-stage contribution reports |
| `INCIDENT-2026-12-03.md` | The incident and its containment rules |
