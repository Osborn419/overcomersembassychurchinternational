# Stage 2 — Reconciled Inventory and Revised Execution Plan

**Status: NOT AUTHORIZED.** This document is a read-only reconciliation prepared for
owner approval. Nothing has been created, staged, committed, pushed, or modified.

Generated 2026-12-04. Working tree: Tree A on `arena/56f524f6-overcomersembassychurchinterna`
at `64cf544`. Tree B at `add43bc`, untouched.

---

## 1. The arithmetic, resolved

The original plan's **187** decomposes as `154 (add43bc) + 13 (new source) + 20 (docs) = 187`.

The revised **192** decomposes as `154 + 38 = 192`, where 38 is 13 new source + 25 docs.

**All five added paths are documentation written after the plan was authored**
(the plan's mtime is `10:06:29`; these five are newer):

| Added path | Written |
| --- | --- |
| `docs/ARCHIVE-RECORD-2026-12-04.md` | 10:11 |
| `docs/ARCHIVE-SECURITY-AUDIT-2026-12-04.md` | 10:19 |
| `docs/C1-VERIFICATION-2026-12-04.md` | 10:37 |
| `docs/ARCHIVE-RECORD-2026-12-04-r2.md` | 10:41 |
| `docs/ARCHIVE-RECORD-2026-12-04-poststage1.md` | 10:56 |

**Removed relative to the plan: 0 paths.** Nothing the plan named was dropped.

### Why 40 modified, not 41

The natural assumption is that three omitted files push 38 to 41. They do not, because the
plan has a **double-count** that cancels one of the additions.

The plan's §2.1 row 11 reads `` `scripts/create-owner.ts` + `package.json` `` — **two files
behind one row number**, so the section labelled "13 files" actually enumerates 14 paths.
`scripts/create-owner.ts` is *also* listed in §3.1 as one of the "13 files" of added
application source. It is a single path:

- It does **not** exist at `add43bc` (verified: `git cat-file -e add43bc:scripts/create-owner.ts` fails).
- So it is **new**, not modified. It belongs in the 38-new bucket, not the 40-modified bucket.

Recomputing from measured content:

| Plan bucket | Plan | Actual | Delta | Cause |
| --- | ---: | ---: | ---: | --- |
| unchanged | 116 | 114 | −2 | two files the plan counted as unchanged are in fact modified |
| modified | 38 | 40 | +2 | `.env.development`, `src/app/api/dev/session/route.ts` (Stage 1); plus `src/lib/db/seed.ts`; minus `scripts/create-owner.ts` reclassified to new |
| new | 33 | 38 | +5 | `create-owner.ts` reclassified (+1) and 4 docs written after the plan (+4) |
| **total** | **187** | **192** | **+5** | |

Stated plainly: **+3 genuinely omitted modified files** (`.env.development`,
`src/app/api/dev/session/route.ts`, `src/lib/db/seed.ts`), **−1 reclassified to new**
(`create-owner.ts`), **= net +2 modified**. And **+1 reclassified** plus **+4 new docs**
**= net +5 new**. Total +5, 187 → 192. ✅

### The three omitted files, and why each matters

| Path | Class | Why it must be in the consolidation |
| --- | --- | --- |
| `src/app/api/dev/session/route.ts` | modified | **Stage 1 Fix 1.** Positive dual gate `NODE_ENV === "development" && ALLOW_DEV_SESSION === "1"`. Omitting it ships a dev sign-in helper to a consolidated branch. |
| `.env.development` | modified | **Stage 1 Fix 2.** `ALLOW_DEV_SESSION=1` removed. Omitting it would **restore the flag from `add43bc`** and re-open the route in development. The two must travel together — owner Decision 1. |
| `src/lib/db/seed.ts` | modified | `DEMO_PASSWORD`, `SUPER_ADMIN_EMAIL`, and the removal of `seedIfEmpty` from the login path. Carries the seed-credential guard. |

---

## 2. Manifest — 192 files

Full path list: `docs/STAGE-2-CANDIDATE-MANIFEST.tsv` (tab-separated: status, category, path, bytes).

| Status | App asset | Build config | Config | Docs | Source | Test | Tooling | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| unchanged | 8 | 4 | 0 | 3 | 92 | 1 | 6 | **114** |
| modified | 1 | 1 | 2 | 3 | 31 | 0 | 2 | **40** |
| new | 4 | 0 | 0 | 25 | 6 | 1 | 2 | **38** |
| **Total** | **13** | **5** | **2** | **31** | **129** | **2** | **10** | **192** |

**Changed-path count: 78** (40 modified + 38 new). This is the figure that will appear in
`git status` / `git diff --stat` against `add43bc`. The other 114 are already in
`add43bc` and produce no diff.

Total 1.51 MB.

### Safety invariants verified

- **0 `add43bc` files are missing from the manifest** — no accidental deletions.
- `docs/preview/` absent (0 paths), `google_drive/*.zip` absent (0), `.env.development.local` absent (0), `_recovery-*` absent (0).
- `.env.development` is the only `.env` file in the set, and contains no flag and no secret.

### Secret scan

Scanned all 192 for credential patterns. Four hits, all inspected, none a live credential:

| Path | Finding | Verdict |
| --- | --- | --- |
| `src/lib/db/seed.ts` | `DEMO_PASSWORD = "[REDACTED: demo credential]"` | Synthetic seed credential — see §4 |
| `src/lib/auth/actions.ts` | local variable named `password` | No literal |
| `docs/ARCHIVE-SECURITY-AUDIT-2026-12-04.md` | value already redacted as `<value withheld>` | Safe |
| `docs/PHASE-2-PLAN.md` | `RESEND_API_KEY` as an env-var **name** | No value |

**No live key or token is present in the candidate set.** That is a narrower claim than
"the candidate repository is secret-free", which is **not** asserted here. A known,
now-compromised reusable demo credential remains in four pre-existing files and is a
deferred remediation item — see the deferred-work note at the end of this document.

---

## 3. Documentation references to `docs/preview/`

Ten Markdown files mention the path (21 mentions total):

| Document | Mentions | Kind |
| --- | ---: | --- |
| `docs/ASSET-STATUS.md` | 5 | Specific **file** paths (derivatives, backups) |
| `docs/CONSOLIDATION-PLAN.md` | 5 | The exclusion decision itself |
| `docs/PRESENTATION-DERIVATIVES.md` | 5 | Specific **file** paths (deliverable index) |
| `docs/REPOSITORY-COMPARISON-REPORT.md` | 4 | Open question, prose |
| `docs/ARCHIVE-RECORD-2026-12-04.md` | 2 | Archive evidence |
| `docs/PROJECT-CONTEXT.md` | 2 | `theme.css` as design-of-record |
| `docs/ARCHIVE-RECORD-2026-12-04-poststage1.md` | 1 | Inclusion note |
| `docs/ARCHIVE-SECURITY-AUDIT-2026-12-04.md` | 1 | Asset inventory |
| `docs/PRE-IMPLEMENTATION-REVIEW.md` | 1 | Preview server location |
| `docs/STAGE-REPORT-2026-12-04.md` | 1 | Scope statement |

### Would any reference break?

**No rendered link or embedded image exists.** Exhaustive check:

- Markdown images `![...](...)` pointing into `docs/preview/`: **0**
- Markdown links `[...](...)` pointing into `docs/preview/`: **0**
- HTML `<img src>` / `src="...preview"`: **0**

All 21 mentions are **plain prose or inline code spans**, e.g.
`` docs/preview/final/closeups/ `` or "served from `docs/preview/` at port 4100".
None is a navigable hyperlink and none is rendered in GitHub's file view. Therefore
**no GitHub-rendered link breaks** when the directory is excluded.

### What does become stale

Thirteen mentions name **specific paths**, all of which exist today and would
**not exist in the consolidated repository**:

```
docs/preview/final/review          docs/preview/photos/          docs/preview/about.html
docs/preview/photosML/primary.webp docs/preview/source/          docs/preview/theme.css
docs/preview/photosML/secondary.webp  docs/preview/final/sheets/  docs/preview/final/closeups/
docs/preview/photosML/tertiary.webp
```

Verified all 10 parent paths currently exist. After exclusion, a reader of the consolidated
repository would find prose describing files that are not present. This is an
**inaccuracy, not a broken link** — no renderer resolves these strings.

**Mitigations, all already satisfied:**

- All 55 files remain in **all three** recovery archives (66 tar entries each, including directories).
- They stay on disk in Tree A.
- `docs/ASSET-STATUS.md` describes `docs/preview/source/` as a *byte-identical copy* of the
  originals, and that is verified true (3/3 identical). The **originals remain versioned** in
  `public/images/people/` (3 files in the manifest), so no original image becomes
  unrecoverable from Git alone.
- The plan's structural claim is confirmed: **55 non-`.md` files in `docs/`, 55 under
  `docs/preview/`, 0 outside** — so excluding that one directory hides no documentation.

**Recommended (optional, needs one edit):** append a one-line note to `docs/ASSET-STATUS.md`
and `docs/PRESENTATION-DERIVATIVES.md` stating the artifacts are archived but not versioned.
Flagged as a decision, not performed.

---

## 4. Seed credential — verified refusal and residual risk

**Guard:** `src/lib/db/seed-guard.ts` — `assertSeedAllowed()` throws when
`NODE_ENV === "production"`. Deliberately **no override flag**; a test asserts the message
contains no `ALLOW` / `OVERRIDE` / `FORCE`. Enforced at both entry points
(`scripts/db-seed.ts` and `src/lib/db/seed.ts`).

**Empirically verified:** `NODE_ENV=production npm run db:seed` → exit 1,
`✗ Demo seeding is permanently disabled in production.`

**`owner:create` rejects the demo password** — `scripts/create-owner.ts:136` compares
against `DEMO_PASSWORD` and refuses.

**Not reachable from the app bundle:** no file under `src/app` or `src/lib` imports
`db/seed`; only `scripts/` does.

### Residual risk (prospective, not live)

1. **The refusal is runtime `NODE_ENV`-based, not a build-time strip.** The plaintext
   constant ships in the repository. Anyone with repo read access knows the demo password.
2. **`NODE_ENV` unset is treated as allowed.** Verified by probe: with `NODE_ENV` empty,
   seeding proceeded and created the demo super-admin. An operator running `db:seed` in a
   real environment without `NODE_ENV=production` would create a `super_admin` with a
   publicly-known password. `next start` sets `NODE_ENV=production`, so the exposure is
   limited to direct script invocation — but it is real.
3. **No password rotation on the demo accounts** — they are seed-only and dev-only, but if a
   seeded database were ever pointed at a live environment, those credentials would work.

**Mitigation if you ever want it (NOT performed, needs separate approval):** generate a
random per-run password and print it once, or require `ALLOW_DEMO_SEED=1` explicitly. Owner
decision 5 says do not change it — recorded only.

---

## 5. Git object store — recorded for maintenance

`.git/objects` is **183 MB**, of which `git fsck --unreachable` reports **183 unreachable
blobs**. Largest are byte-identical copies of the r1/r2/post-Stage-1 archives (39.0 MB,
24.9 MB ×3). Refs (5), commits (2) and reflog (7) are unchanged. **No pruning, no `git gc`,
no `git prune` — per your decision 1.** Reclaimable later with `git gc --prune=now` once
authorized.

---

## 6. Revised execution plan — awaiting approval

1. **Foundation:** clone the verified Dropbox-restored bundle into a genuinely independent
   `/home/user/oeci-consolidated`. No linked worktree, no shared object store with Tree A
   or Tree B.
2. **Branch:** `recovery/2026-12-04-security-consolidation` created at exactly `add43bc`.
   Not by merge, not by pull.
3. **Transfer:** copy the **192** manifest paths from Tree A. Expect exactly **78 changed
   paths** against `add43bc` (40 modified + 38 new) and **0 deletions**.
4. **`.gitignore`:** add `/_recovery-*/` and `/docs/preview/`.
5. **Staging:** explicit named paths read from the manifest, piped with `xargs git add --`.
   **Never `git add .`, `-A`, or globs.**
6. **Verification:** `npm run typecheck`, **27/27 tests**, **47-check smoke**, and a secret
   scan — all before any commit.
7. **Deliverable:** exact diff, file list, test evidence, `git status`. Then **stop and
   request commit permission.** Local and unpushed throughout.
8. **Out of scope unless separately authorized:** commit, push, merge, deploy, `git gc`,
   any change to Tree A or Tree B.

**Expected final commit file count: 192** (subject to the one optional doc note in §3).

### Decisions needed before authorization

1. Approve **192** as the inventory and **78** as the expected changed-path count.
2. Confirm `.env.development` **included** (your Decision 1 — recorded as included).
3. Optional: the one-line "archived, not versioned" note in `docs/ASSET-STATUS.md` and
   `docs/PRESENTATION-DERIVATIVES.md` — include or skip?

---

## 7. Deferred seed-security remediation (explicitly not fixed here)

This consolidation **preserves existing behaviour**. It does not remediate the demo
credential. Four pre-existing files in the candidate set still contain the compromised,
reusable demo password, and **all four remain unfixed by design**:

| File | What remains |
| --- | --- |
| `src/lib/db/seed.ts` | The static `DEMO_PASSWORD` definition and its two uses |
| `README.md` | The published demo credential table |
| `docs/OPERATIONS.md` | The published demo credential list |
| `src/lib/academy/marking.test.ts` | The literal used as a password-policy fixture |

Removing them is item 3 of the approved, separately-gated seed-security workstream. The
consolidated commit must not be read as having fixed the demo credential.

**Standing restriction:** the consolidated application must not be deployed, connected to a
real church database for seeding, or used to create real team accounts until that workstream
has passed its verification. The branch stays local and unpushed until then.
