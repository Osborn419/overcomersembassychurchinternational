# CONSOLIDATION PLAN — Option 3, prepared for approval

**NOT APPROVED. NOT EXECUTED.** No branch was created, nothing was committed, pushed, merged, rewritten or retired.

| | |
| --- | --- |
| Prepared | 2026-12-04 |
| Basis | `docs/REPOSITORY-COMPARISON-REPORT.md` + `docs/ARCHIVE-RECORD-2026-12-04.md` |
| Prerequisite met | Archive complete and verified (154/154 files reconstructable from nothing) |
| Owner direction | Option 3 preferred; execution **not** approved |

---

## 1. Starting commit

**Start the new branch from `add43bca94d46e6c5bf5af2fdcf18f2a202de7f9`.**

| Candidate base | Verdict |
| --- | --- |
| `add43bc` — the real application, 154 files, 3 migrations, on the remote | **CHOSEN.** It is the only coherent, committed, independently recoverable version. |
| `64cf544` — one README | Rejected. It is the initial commit and contains none of the application. |
| Tree A's `HEAD` | Rejected. It *is* `64cf544`. The name `arena/56f524f6-…` locally pointing here is exactly the defect being fixed. |

`add43bc` is an ancestor of nothing currently checked out, so the new branch must be created explicitly against it.

**Proposed branch name:** `recovery/2026-12-04-security-consolidation`

The name is chosen to be self-describing and to not collide with `main`, `arena/56f524f6-…`, or any future
Arena-assigned branch. It does not overwrite, rename or retire any existing ref.

---

## 2. The 38 changed files — what carries forward

All 38 carry forward, as **whole files**, not hunks. Every one was verified to differ from `add43bc`. Line totals:
**+1,089 / −219**.

### 2.1 Security-critical — 13 files

| # | File | Change |
| --- | --- | --- |
| 1 | `src/middleware.ts` | Denial-only edge backstops: password-change confinement, MFA gate on `/admin` |
| 2 | `src/lib/auth/guards.ts` | Authoritative server-side `enforcePasswordChange` / `enforceAdminMfa` |
| 3 | `src/lib/rbac.ts` | `mustChangePassword` on `Actor`; `requirePermission` refuses unenrolled `super_admin` |
| 4 | `src/lib/actions/mfa.ts` | Clears the edge denial cookie on successful enrolment |
| 5 | `src/lib/env.ts` | `verifyDatabaseCertificate()`, default **true** |
| 6 | `src/lib/db/index.ts` | Certificate verification + `withTransaction()` on a reserved client |
| 7 | `src/lib/actions/admin.ts` | `super_admin` removed from `ASSIGNABLE_ROLES`; `assertSuperAdmin`, `assertNotProtectedOwner` |
| 8 | `src/app/admin/administrators/page.tsx` | `super_admin` not assignable in the UI |
| 9 | `src/app/admin/members/page.tsx` | Removes a `super_admin` option |
| 10 | `scripts/db-seed.ts` | Refuses to seed in production; stops printing credentials |
| 11 | `scripts/create-owner.ts` + `package.json` | Production owner bootstrap; rejects the demo password |
| 12 | `public/sw.js` | v2 service worker; never caches private paths |
| 13 | `src/app/account/password/page.tsx` | Avoids an infinite redirect loop |

### 2.2 Governance and correctness — 9 files

`src/lib/db/schema.ts` (migrations `005`, `006`) · `src/lib/db/migrate.ts` (explicit-only migrations) ·
`scripts/db-migrate.ts` · `src/app/(site)/layout.tsx` (`force-dynamic`) · `src/lib/auth/actions.ts` (no bootstrap on
login) · `src/lib/auth/session.ts` (lazy `next/headers`) · `src/lib/academy/recognition.ts` (configured threshold) ·
`src/app/admin/recognition/page.tsx` · `src/app/admin/prayer/page.tsx`, `src/lib/actions/admin-extras.ts`,
`src/lib/actions/public.ts`, `src/components/forms/prayer-form.tsx` (prayer privacy enforced, audited, not leaked)

### 2.3 Content honesty — 7 files

`src/app/(site)/about/page.tsx` · `src/app/(site)/page.tsx` · `src/components/brand/logo.tsx` ·
`src/lib/church.ts` · `src/app/(site)/services/page.tsx` · `src/app/(site)/branches/page.tsx` ·
`src/lib/content.ts`

### 2.4 Config, docs, chrome — 9 files

`.gitignore` · `README.md` · `docs/OPERATIONS.md` · `docs/STAGE-1-INSPECTION.md` · `package.json` ·
`src/components/site/header.tsx` · plus three small format diffs

---

## 3. Added files that must move with them

### 3.1 Application source — 13 files (IN the branch)

These are **not optional**. Without them the 38 files do not compile (§4).

```
src/lib/governance.ts                     src/lib/prayer.ts
src/lib/db/seed-guard.ts                  src/lib/assets.ts
src/components/brand/photo-credit.tsx     scripts/create-owner.ts
src/app/account/security/page.tsx         scripts/build-portraits.mjs
src/lib/governance.test.ts
public/images/logo/oeci-mark-official.png
public/images/people/head-pastor-portrait.webp
public/images/people/head-pastor-secondary.webp
public/images/people/head-pastor-tertiary.webp
```

### 3.2 Documentation — 20 `.md` files (IN the branch)

All of `docs/*.md`, including `PROJECT-CONTEXT.md`, `REPOSITORY-COMPARISON-REPORT.md`, `ARCHIVE-RECORD-2026-12-04.md`
and the earlier reports. Text only, small, and they are the collaboration record the owner's policy requires.

### 3.3 Preview artifacts — 55 files (EXCLUDED, per Decision 2)

Everything under `docs/preview/`. Verified: **all non-`.md` files in `docs/` live under `docs/preview/`**, so excluding
that one directory keeps the repository free of preview binaries without hiding any documentation.

Requires one `.gitignore` addition:

```
# Temporary design preview — html, css, js and rendered evidence. Not versioned.
/docs/preview/
```

### 3.4 Resulting commit contents

| Category | Files |
| --- | --- |
| Already tracked at `add43bc`, unchanged | 116 |
| Modified | 38 |
| New application source | 13 |
| New documentation | 20 |
| **Total in the consolidated commit** | **187 files** |
| Excluded (preview) | 55 |

---

## 4. How dependencies are preserved

The 38 files cannot be cherry-picked individually. **Seven of them import modules that do not exist at `add43bc`:**

| Changed file | Requires |
| --- | --- |
| `src/app/(site)/about/page.tsx` | `@/components/brand/photo-credit`, `@/lib/assets` |
| `src/app/(site)/page.tsx` | `@/components/brand/photo-credit`, `@/lib/assets` |
| `src/app/admin/administrators/page.tsx` | `@/lib/governance` |
| `src/app/admin/prayer/page.tsx` | `@/lib/prayer` |
| `src/lib/actions/admin-extras.ts` | `@/lib/prayer` |
| `src/lib/actions/admin.ts` | `@/lib/governance` |
| `src/lib/auth/guards.ts` | `@/lib/governance` |

### 4.1 Closure was tested, not assumed

A resolution check was run over the **proposed consolidated file set** (all `add43bc` files + the 13 new source
files), resolving every `@/…` import against that set:

```
files scanned:                143
files with unresolved imports:  0
DEPENDENCY CLOSURE: COMPLETE — the proposed file set is self-contained.
```

So the 38 + 13 set is provably complete at the module level. **Caveat:** this proves *module resolution*, not
*type-correctness* or runtime behaviour. That requires `npm ci && npm run typecheck && npm test` (§7).

### 4.2 Ordering constraints that must not be violated

| Constraint | Why |
| --- | --- |
| Migrations stay named `005_content_integrity`, `006_prayer_privacy` and stay in array order | `006` adds the columns `005`'s page-rewrite assumes exist downstream; `schema_migrations` records **names**. Renumbering corrupts history. |
| `src/lib/db/migrate.ts` arrives **with** `scripts/db-migrate.ts` and `(site)/layout.tsx` | `migrateExplicitly` is called by the script; `force-dynamic` is needed because the guard no longer migrates during prerender. Changing one alone breaks the build. |
| `src/lib/auth/session.ts` arrives **with** `scripts/create-owner.ts` | The lazy `next/headers` import in `session.ts` is what allows any CLI script to import it. |
| `src/lib/env.ts` arrives **with** `src/lib/db/index.ts` | `index.ts` imports `verifyDatabaseCertificate`. |
| `governance.ts` arrives **with** `governance.test.ts` | The tests are the evidence for the governance rules. |

---

## 5. How conflicts will be resolved

**There are no merge conflicts to resolve, and none can arise.** The two versions are the *same line at two points in
time*, not divergent branches: Tree A's content is `add43bc` **plus** a second wave. `add43bc` is the ancestor state.

Consequences:

- The consolidation is **not a merge**. It is: branch from `add43bc`, then copy 38 modified + 33 added files over a
  clean checkout.
- No three-way merge, no conflict markers, no manual hunk resolution.
- **Do not use `git merge` or `git rebase`** — either would invite conflicts that do not exist and risk reordering
  history.

Three duplication hazards to handle deliberately:

| Hazard | Resolution |
| --- | --- |
| `logo.tsx` holds **two** marks (`LogoMark` official, `LegacyLogoMark` reconstruction) | Copy the whole file. Do not merge it with `add43bc`'s reconstruction-only version. |
| `.gitignore` gains `/docs/preview/` **and** keeps `/private-assets`, `google_drive/` | Take Tree A's `.gitignore` and append the preview rule. |
| `google_drive/overcomers-embassy-digital-platform.zip` is a **different codebase** (`nextjs-postgresql-template`) | Never copy it into the repository. It stays gitignored in the workspace. |

---

## 6. How the originals stay recoverable

Nothing in this plan deletes, renames, force-pushes or rewrites anything.

| Asset | After consolidation |
| --- | --- |
| `main` (`64cf544`) | **Untouched.** |
| `origin/arena/56f524f6-…` (`add43bc`) | **Untouched.** The new branch does not push to it. |
| Local `arena/56f524f6-…` (`64cf544`) | **Untouched.** Not renamed, not retired, not pushed. Its ambiguity is *documented*, not resolved by force. |
| Tree A working directory | **Untouched.** Consolidation happens in a **third, separate directory**, never in place. |
| Tree B (`/home/user/oeci-clean`) | **Untouched.** Stays checked out at `add43bc` as a reference copy. |
| The four archives | **Untouched**, and independently verified. |
| Reflog / stash | **Untouched.** No reset, no clean, no stash. |

### 6.1 Proposed execution mechanics (for approval, not yet run)

```bash
# 1. Fresh directory, entirely separate from both trees
git clone <remote> /home/user/oeci-consolidated
cd /home/user/oeci-consolidated
git checkout -b recovery/2026-12-04-security-consolidation add43bc

# 2. Copy the 38 modified + 33 added files from Tree A (read-only source)
#    rsync/cp only these exact paths — never `git add -A` in Tree A

# 3. Append the preview rule to .gitignore
# 4. Verify (see §7)
# 5. Commit locally only
```

Steps 1–5 create a **local** branch in a **new** directory. No push, no merge, no rewrite. Tree A is read from and
never written to.

---

## 7. How the result is tested before any push

The order matters — each step gates the next, and **nothing proceeds on a failure.**

| # | Gate | Command | Pass condition |
| --- | --- | --- | --- |
| 1 | File inventory | compare against the 187-file manifest | exact match, no extras |
| 2 | Dependency closure | the resolution check in §4.1 | 0 unresolved imports |
| 3 | Install | `npm ci` | completes without error |
| 4 | Typecheck | `npm run typecheck` | **0 errors** |
| 5 | Tests | `npm test` | **all pass**, including the 15 governance cases |
| 6 | Build | `npm run build` | succeeds **and does not touch a database** (proves the `migrate.ts` guard) |
| 7 | Migrations, throwaway DB only | `PGLITE_DATA_DIR=/tmp/consol-verify npm run db:migrate` | `002`–`006` applied in order, names unchanged |
| 8 | Migration idempotency | re-run step 7 | no-op, no error |
| 9 | Seed refusal | `NODE_ENV=production npm run db:seed` | **exits non-zero** with the protection message |
| 10 | Smoke | `npm run smoke` | 47/47 |
| 11 | Diff review | `git diff add43bc --stat` | exactly 38 modified + 33 added; nothing unexpected |
| 12 | Negative check | confirm `docs/preview/` is **not** in the commit | absent |

**Non-negotiable:** step 7 and 9 must use `PGLITE_DATA_DIR=/tmp/<name>`. No production database, no `data/pglite`.

### 7.1 What "tested" will mean in the report

Steps 4–6 and 10 have **not** been run in any session so far — `npm test` 27/27 is a historical claim. The
consolidation report must state the actual output of each gate, and any gate that could not be run must be named as
unrun rather than assumed.

---

## 8. Open decisions before execution

| # | Decision | My recommendation |
| --- | --- | --- |
| 1 | Branch name `recovery/2026-12-04-security-consolidation` | Accept |
| 2 | Include the 20 `.md` docs in the branch | Yes — they are the collaboration record and are text-only |
| 3 | Exclude `docs/preview/` (55 files) | Yes, per Decision 2 |
| 4 | Include the four assets (`public/images/…`) | Yes — the app references them and they are only 288 KB; they are the church's own files |
| 5 | Keep `arena/56f524f6-…` untouched afterwards | Yes — retire it in a *separate, later* decision once the new branch is proven |
| 6 | Push the new branch to the remote | **Not yet.** Local only until the owner sees the test results |
| 7 | Who runs the 12 gates | Me, in the new directory, with results reported — on approval |

---

## 9. What this plan does not do

- It does **not** create the branch, commit, push, merge or retire anything. Nothing has been executed.
- It does **not** resolve the `node_modules` question — a fresh clone needs `npm ci`, and `node_modules` was
  deliberately not archived.
- It does **not** prove the code is correct. Closure is proven at the module level; correctness needs gates 4–6.
- It does **not** touch Phase 2 / G3, any migration against a real database, or any production surface.

---

*Prepared 2026-12-04 for independent review. Originals at `HEAD 64cf544` (Tree A) and `add43bc` (Tree B); no ref,
index, stash or file altered.*
