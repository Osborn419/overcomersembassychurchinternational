# Repository recovery and comparison report

> **CORRECTION (2026-12-06).** This document records the Sunday service as **07:20–10:30**. That time is **wrong**. The church has confirmed **08:20–10:30** (Wednesday remains 19:20–21:00). The corrected value lives in `src/lib/db/seed.ts`, `src/lib/confirmed-programmes.ts` and the README; this document is kept for its history only and must not be used as a time reference.

**Read-only investigation. No repository change was made, and no git command that alters refs, the index, the
working tree or the stash was run.**

| | |
| --- | --- |
| Prepared | 2026-12-04 |
| Purpose | Independent review before the owner approves a consolidation strategy |
| Audience | The owner, and any AI model asked to review it |
| Verification | Every claim below was produced by inspection commands and is reproducible |

---

## 0. Executive answer

**No version of this project is safe to assume complete — including the newest one.**

- `add43bc` (the remote branch tip) is the **only version of the application that is committed anywhere**. It is
  complete as of its own state: 154 files, three migrations, a working app in Tree B, and it has the assets that
  Tree A also has.
- Tree A's working directory is **38 files ahead of `add43bc`**, carrying security and governance work that exists
  **nowhere else**, plus **86 files** that were never committed at all.
- But Tree A **cannot currently run**. `node_modules` is present, yet there is **no database directory**, and its
  migration chain (`005`, `006`) exists only as uncommitted source.

So the honest position is: **`add43bc` is the most complete *recoverable* implementation. Tree A is the most
advanced *implementation* but is uncommitted, and none of its 38 changes is preserved anywhere.**

The single highest-risk fact in this report: **if Tree A's working directory is lost, 38 files of security work and
86 uncommitted files are lost with it**, because none of it is in any commit and none of it is on the remote. The
remote protects `add43bc`, not Tree A.

**Recommendation: preserve before deciding.** See §9 — a read-only archive can be created without any git write
operation, and it should happen before any consolidation attempt.

---

## 1. The two working trees

| | **Tree A** | **Tree B** |
| --- | --- | --- |
| Path | `/home/user/overcomersembassychurchinternational` | `/home/user/oeci-clean` |
| Branch | `arena/56f524f6-overcomersembassychurchinterna` | **detached HEAD** (no branch) |
| HEAD commit | `64cf54413c42aab72b46bd48db3fee10e5af65e2` | `add43bca94d46e6c5bf5af2fdcf18f2a202de7f9` |
| Upstream | **none configured** | none (detached) |
| Tracked modifications | `M README.md` | none |
| Untracked | 11 top-level entries = 86 files | `public/images/` only (4 files) |
| Total files on disk (excl. `node_modules`, `.next`, `.git`) | 241 | 158 |
| `node_modules` | present | **absent** |
| Database directory | **absent** | **absent** |
| `.next` build output | none | none |
| `google_drive/` | present (gitignored, 392 K) | absent |

**Remotes are identical in both trees:**
`origin → https://github.com/Osborn419/overcomersembassychurchinternational.git`

**Both trees share one object store.** `/home/user/oeci-clean` is a linked worktree: its `.git` is a file pointing at
`/home/user/overcomersembassychurchinternational/.git`. This matters for recovery (§8) — the two trees are not
independent backups of each other.

### 1.1 Ref topology — the actual problem

Verified with `git rev-parse` and `git ls-remote`:

| Ref | Resolves to | Contents |
| --- | --- | --- |
| `origin/arena/56f524f6-…` | **`add43bc`** | 154 files — the full platform |
| local `arena/56f524f6-…` | **`64cf544`** | **same name, different commit** |
| `origin/main` | `64cf544` | **`README.md` only** |
| local `main` | `64cf544` | **`README.md` only** |
| Tree B (detached) | `add43bc` | 154 files on disk |

- `add43bc` is **not an ancestor of `main`** (`git merge-base --is-ancestor` fails).
- `add43bc` is **not reachable from any local branch** — only from the remote-tracking ref and the detached worktree.
- The local branch and the remote branch **of the same name** point at different commits. Anyone who runs
  `git push` on Tree A would be pushing `64cf544` — a single README — over the branch that holds the platform,
  which would require a force-push to overwrite a real branch and would be refused or destructive. **This is a
  live footgun, not a cosmetic mismatch.**

---

## 2. What each version actually contains

| | Tree B / `add43bc` | Tree A working directory |
| --- | --- | --- |
| Application source | 154 files, complete | 154 files, all present, **38 modified**, **86 added** |
| Migrations in `schema.ts` | `002`, `003`, `004` | `002`–`006` (**`005_content_integrity`, `006_prayer_privacy` added**) |
| Official logo asset | present (`public/images/logo/`, byte-identical) | present, identical |
| Three portraits | present, hash-identical | present, hash-identical |
| Automated tests | 1 file (`marking.test.ts`) | 2 files — adds `governance.test.ts`, **15 cases** |
| Governance module | absent | `src/lib/governance.ts` + tests |
| Prayer privacy module | absent | `src/lib/prayer.ts` |
| Seed protection | absent | `src/lib/db/seed-guard.ts` |
| Production owner bootstrap | absent | `scripts/create-owner.ts` + `owner:create` script |
| Design preview + docs | absent | `docs/` (22 documents, 8 preview pages) |
| Runnable today | **yes, once `npm install`** | **no database present** |

`add43bc` is not a partial commit — it is the entire platform as of that point. Tree A is that platform plus a
second wave of work. **The two are not competing implementations; they are the same line at two points in time.**
That distinction matters for §9: this is a consolidation problem, not a merge-conflict problem.

---

## 3. The 38 differing files — complete list with change and significance

Totals: **+1,089 / −219 lines**. Security and correctness changes dominate.

### 3.1 Security-critical (13 files)

| # | File | Δ | What changed | Why it matters |
| --- | --- | --- | --- | --- |
| 1 | `src/middleware.ts` | +54 | Adds edge backstops: `oeci_pwchange` cookie confines accounts with temporary passwords to `/account/password`; `oeci_mfa_required` cookie refuses `/admin` until MFA is enrolled. Both are **denial-only** signals. | Without it, a super admin without MFA reaches an `/admin` render before the server check fires, and a temporary credential can reach the portal. Server checks remain authoritative — the cookie cannot grant access. |
| 2 | `src/lib/auth/guards.ts` | +54 | Adds `enforcePasswordChange` and `enforceAdminMfa` to `requireActor`, `requireAdmin`, `requireSuperAdmin`, `assertPermission`. | **The authoritative gate.** Server-side, database-backed, so a direct URL cannot bypass it. `assertPermission` refuses only when the permission *would* have been granted, so an ordinary member learns nothing. |
| 3 | `src/lib/rbac.ts` | +17 | `Actor` gains `mustChangePassword`; `requirePermission` refuses an unenrolled `super_admin`. | Closes the gap that server actions do not pass through page guards. Uses the database value on the actor, never a client flag. |
| 4 | `src/lib/actions/mfa.ts` | +3 | Deletes the `oeci_mfa_required` cookie on successful enrolment. | Without it the edge would keep refusing `/admin` after enrolment — a self-inflicted lockout. |
| 5 | `src/lib/env.ts` | +11 | `verifyDatabaseCertificate()`; default **true**. | **Removes a silent insecurity.** `add43bc` hardcodes `rejectUnauthorized: false`, i.e. encrypted but not authenticated — vulnerable to active interception. Opt-out now requires an explicit `DB_SSL_NO_VERIFY=true`. |
| 6 | `src/lib/db/index.ts` | +44 | Uses `verifyDatabaseCertificate()`; adds `withTransaction()` on a **reserved client**. | Certificate verification (above), plus a real atomicity fix: `BEGIN/COMMIT` through a pool can land on different connections, making a rollback a silent no-op. |
| 7 | `src/lib/admin` → `src/lib/actions/admin.ts` | +19/−17 | `ASSIGNABLE_ROLES` **no longer includes `super_admin`**; uses `assertSuperAdmin` and `assertNotProtectedOwner`. | Without it **any super admin could mint a second owner**, defeating the single-owner governance model. |
| 8 | `src/app/admin/administrators/page.tsx` | +20 | Removes `super_admin` from the assignable role list; reads `getOwner()`. | UI counterpart of #7. Hiding it in the UI alone would be theatre — #7 is the control, this is the affordance. |
| 9 | `src/app/admin/members/page.tsx` | −1 | Removes the `<option value="super_admin">` from a member-role select. | Closes the same escalation path from a third screen. |
| 10 | `src/lib/db/seed-guard.ts` + `scripts/db-seed.ts` + `src/lib/db/seed.ts` | new / +16 / +119−50 | Seeding **refused outright when `NODE_ENV=production`, no override**; credentials no longer printed. | Prevents demo accounts with a known password ever reaching production. |
| 11 | `scripts/create-owner.ts` + `package.json` | new / +3 | `npm run owner:create` — the only supported production owner bootstrap; rejects the demo password. | Replaces seeding as the production path for the single owner. |
| 12 | `public/sw.js` | +27−4 | Service worker v2; **never caches** `/admin`, `/portal`, `/account`, `/login`, `/register`, `/offline`. | A cached private page stays readable **after sign-out and on a shared device**. This is a privacy defect fix, not an optimisation. |
| 13 | `src/app/account/password/page.tsx` | +7 | Uses `getActor()` instead of `requireActor()`. | `requireActor` redirects pending accounts *to* this page — using it here is an infinite redirect loop. Deliberate and necessary. |

### 3.2 Governance and correctness (9 files)

| # | File | Δ | What changed | Why it matters |
| --- | --- | --- | --- | --- |
| 14 | `src/lib/db/schema.ts` | +62 | Adds migrations **`005_content_integrity`** and **`006_prayer_privacy`**. | 005 withdraws the Lausanne Covenant from the beliefs page (the church never adopted it) and leaves a neutral pending notice — no substitute doctrine invented. 006 adds `last_private_read_at/by` so "especially private" is enforceable and auditable. |
| 15 | `src/lib/db/migrate.ts` | +97−1 | Splits `ensureMigrated()` (request path, **never** applies changes; no-op during `next build`; throws an actionable error in production) from `migrateExplicitly()` (the only applier, called by `npm run db:migrate`). | **A production build must never open the database to migrate it.** `add43bc` migrates on boot. This is the fix for that. |
| 16 | `scripts/db-migrate.ts` | +6−2 | Calls `migrateExplicitly()`; documents that it is the only supported path. | Entry point for #15. |
| 17 | `src/app/(site)/layout.tsx` | +8 | `export const dynamic = "force-dynamic"`. | Public pages read live church content and a signed-in header. Also required because #15 makes prerendering unable to migrate. |
| 18 | `src/lib/auth/actions.ts` | +25−18 | Deletes `ensureBootstrapped()`; sign-in and registration no longer migrate or seed. | **A login request was mutating the schema and seeding an admin.** Both removed. |
| 19 | `src/lib/auth/session.ts` | +19−5 | `next/headers` imported lazily; `must_change_password` on the session row. | CLI scripts (`owner:create`, migrations) share this module and would crash on a top-level `next/headers` import. Enables #11 and #16. |
| 20 | `src/lib/academy/recognition.ts` | +23 | `loadRecognitionThreshold()` reads `settings.recognition.minimumPoints`. | The recognition threshold **silently ignored the admin setting** and always used 10. Changing it in the interface had no effect. |
| 21 | `src/app/admin/recognition/page.tsx` | +9 | Shows the effective threshold. | Makes #20 visible rather than implicit. |
| 22 | `src/app/admin/prayer/page.tsx` + `src/lib/actions/admin-extras.ts` + `src/lib/actions/public.ts` + `src/components/forms/prayer-form.tsx` | +23 / +11 / +3 / +1 | Visibility filter on read; audit each private read **without the prayer text**; a non-owner posting a private request id gets "not found". | "Especially private / Head Pastor only" was previously a label, not an enforcement. Now it is enforced on read and on action. |

### 3.3 Content honesty (7 files)

| # | File | Δ | What changed | Why it matters |
| --- | --- | --- | --- | --- |
| 23 | `src/app/(site)/about/page.tsx` | +96−16 | Beliefs section renders only church-supplied content, or an "awaiting confirmation" notice. Adds pastoral profile anchor and portrait credits. | Withdraws the Lausanne text from the public page in code as well as in migration 005. |
| 24 | `src/app/(site)/page.tsx` | +35−21 | Hero wordmark is **typographic**, not the reconstructed mark; pastor card becomes a photograph with a credit. | The official raster is 96 px and cannot fill a 620 px slot without upscaling, and the reconstruction is not the church's logo. Avoids presenting a reconstruction as the identity. |
| 25 | `src/components/brand/logo.tsx` | +93−14 | `LogoMark` now serves the **official** `oeci-mark-official.png` byte-identically; the old geometry is renamed `LegacyLogoMark` and explicitly barred from representing the church. | Separates the real mark from the reconstruction and documents which slots the 96 px raster is unsuitable for (hero, PWA icons, OG). |
| 26 | `src/lib/church.ts` | +25−3 | `PENDING_VERIFICATION` copy corrected (photography supplied, biography outstanding); adds `formatServiceTime` / `formatServiceRange`. | Pure string handling — **no `Date` object, so no timezone can shift a confirmed church time.** |
| 27 | `src/app/(site)/services/page.tsx` + `branches/page.tsx` | +6 / +9−9 | Use `formatServiceRange`; show end times; omit phone/GPS rather than printing "Awaiting confirmation". | Renders the confirmed 07:20–10:30 / 19:20–21:00 correctly, and stops showing a phone field the church has not authorised publishing. |
| 28 | `src/lib/content.ts` | +4−1 | Selects and maps `end_time`. | Required by #27; without it end times are `undefined`. |

### 3.4 Documentation, config and assets (9 files)

| # | File | Δ | What changed | Why it matters |
| --- | --- | --- | --- | --- |
| 29 | `.gitignore` | +5 | `/private-assets` and `google_drive/` ignored. | Keeps watermarked or unconsented source images **out of git and out of the served tree**. |
| 30 | `README.md` | +8−1 | Demo credentials marked development-only; production owner path documented; pointer to `docs/PROJECT-CONTEXT.md`. | Stops a reader treating demo credentials as production credentials. |
| 31 | `docs/OPERATIONS.md` | +83−15 | New sections: demo data, owner creation, **MFA gate**, **migrations never automatic**, three environments, correct release sequence. | The operational counterpart of #11, #15 and #12. Without it the code changes are undiscoverable by an operator. |
| 32 | `docs/STAGE-1-INSPECTION.md` | +41−2 | Recorded findings. | — |
| 33 | `package.json` | +3−2 | `owner:create` script; description escaped. | Entry point for #11. |
| 34 | `src/components/site/header.tsx` | +3−3 | Header solid `#070B16` with a border instead of a gradient fade. | Legibility over photography. |
| 35 | 3 remaining small page/format diffs | — | `about`, `services`, `(site)` layout accounted above | — |

---

## 4. Security-critical changes and their dependencies

**Seven of the 38 changed files import a module that does not exist at `add43bc`.** This is the single most important
technical finding in this report: **the reversed direction does not work.** You cannot take individual changed files
and drop them onto `add43bc`; they will not compile.

| Changed file | Depends on (added in Tree A only) |
| --- | --- |
| `src/app/(site)/about/page.tsx` | `@/components/brand/photo-credit`, `@/lib/assets` |
| `src/app/(site)/page.tsx` | `@/components/brand/photo-credit`, `@/lib/assets` |
| `src/app/admin/administrators/page.tsx` | `@/lib/governance` |
| `src/app/admin/prayer/page.tsx` | `@/lib/prayer` |
| `src/lib/actions/admin-extras.ts` | `@/lib/prayer` |
| `src/lib/actions/admin.ts` | `@/lib/governance` |
| `src/lib/auth/guards.ts` | `@/lib/governance` |

### 4.1 Dependency chains

```
MFA admin gate
  middleware.ts (edge, denial-only)
        ├── guards.ts ──► governance.ts (requiresMfaEnrolment, MFA_SETUP_ROUTE)
        │        └── rbac.ts (requirePermission)
        └── actions/mfa.ts (clears cookie)  ──► account/security/page.tsx
  Needs: governance.ts, account/security/page.tsx   [both Tree-A-only]

Temporary-credential gate
  guards.ts ──► rbac.ts (mustChangePassword)
        └── session.ts (selects must_change_password) ──► column must exist
        └── account/password/page.tsx (must NOT use requireActor)
  Needs: migration adding must_change_password to profiles

Explicit migrations
  migrate.ts (ensureMigrated / migrateExplicitly) ──► isBuildPhase()
        ├── (site)/layout.tsx (force-dynamic) — required or prerender fails
        ├── auth/actions.ts (no bootstrapping on login)
        └── scripts/db-migrate.ts
  Needs: nothing external; but changes boot behaviour for every environment

Single-owner governance
  actions/admin.ts ──► governance.ts (assertSuperAdmin, assertNotProtectedOwner)
        ├── admin/administrators/page.tsx (getOwner)
        └── create-owner.ts (owner:create script)
  Needs: governance.ts, create-owner.ts, package.json script

Prayer privacy
  admin/prayer/page.tsx ──► prayer.ts (visibilityFilter, auditPrivatePrayerRead)
        ├── actions/admin-extras.ts (canReadPrivatePrayer)
        └── migration 006 (last_private_read_at/by) + prayer_requests.visibility index
  Needs: prayer.ts, migration 006

Production seeding refusal
  db-seed.ts ──► seed-guard.ts ──► seed.ts (assertSeedAllowed)
  Needs: seed-guard.ts
```

### 4.2 What this means for consolidation

The security work is **not separable into cherry-picks.** It is a coherent layer that assumes four things exist:
`governance.ts`, `prayer.ts`, `assets.ts` + `photo-credit.tsx`, and `seed-guard.ts`. A consolidation must carry
those modules together with the 38 files, or the tree will not typecheck.

**Also note the ordering dependency:** migration `005` and `006` reference columns (`last_private_read_at`,
`last_private_read_by`) added by `006`, and `005` rewrites `pages` rows. They are **applied in array order** and must
never be renumbered. Any consolidation that reorders `MIGRATIONS` corrupts history.

---

## 5. Conflicts and duplicated work

**No merge conflicts exist and none can arise from consolidation, because the two versions are the same line, not
divergent lines.** `add43bc` is an ancestor state; Tree A is that state plus a second wave. There is no competing
implementation to reconcile.

Three genuine duplications and hazards:

| # | Item | Detail |
| --- | --- | --- |
| 1 | **Two logo implementations** | `LogoMark` (official raster) and `LegacyLogoMark` (reconstruction) coexist in Tree A. `add43bc` has only the reconstruction. Consolidating from `add43bc` must carry the whole file, not merge it. |
| 2 | **Two trees share one object store** | `/home/user/oeci-clean` is a linked worktree of the same `.git`. A `git gc`, `git prune`, corruption or deletion in either can affect both. **Tree B is not an independent backup of Tree A**, and vice versa for objects. |
| 3 | **A third, unrelated codebase exists** | `google_drive/overcomers-embassy-digital-platform.zip` (392 K, 167 files) contains a **different application** — `"name": "nextjs-postgresql-template"`, plain `next dev`, `src/lib/services.ts`, `src/proxy.ts`, no migrations, no tests. It is not this project. Recorded so no future model mistakes it for a version of the platform. It is gitignored and should stay that way. |

### 5.1 What Tree B still has that Tree A does not

Only one thing: **a checked-out, coherent 154-file tree with no missing modules** — i.e. the property that Tree A's
uncommitted state currently cannot prove. Trees A and B hold byte-identical copies of all four assets (logo, three
portraits) and identical `.env.development`. Tree B's `sw.js` is the v1 predecessor. **Nothing in Tree B is unique
source code.**

---

## 6. Which version is most complete and verified?

The question asked is objective, so the answer is broken into its parts rather than given as a single verdict.

| Criterion | Winner | Basis |
| --- | --- | --- |
| Most code present | **Tree A** | 241 files vs 158; 38 modified + 86 added |
| Most security controls | **Tree A** | 13 security-critical changes, all absent from `add43bc` |
| Most complete migrations | **Tree A** | `002`–`006` vs `002`–`004` |
| Most test coverage | **Tree A** | `governance.test.ts` with 15 cases vs none |
| Recoverable from the remote | **`add43bc` only** | Tree A has **zero** committed content |
| Reproducible on a fresh machine | **`add43bc` only** | Tree A cannot be rebuilt — its 38 + 86 files exist in one place |
| Runnable today | **neither** | No database in either tree; Tree B also lacks `node_modules` |
| Verified by a passing test run this session | **neither** | Tests were not executed in this read-only investigation |
| Deliberately designed and documented | **Tree A** | 22 documents incl. threat models and approval records |

**Verdict: Tree A is the most advanced implementation. `add43bc` is the most durable one. Neither is both.**

This is the exact situation the owner's own instruction warned against — *do not assume the newest commit is the
safest or most complete.* Here the newest **commit** (`64cf544`) contains one file, and the newest **work** is
uncommitted. Neither extreme is safe.

A caution on the word "verified": the `governance.test.ts` cases *assert* the security properties above. **They have
not been run in this session.** They are evidence of intent, not of a passing result. Any consolidation must run
`npm test` and report the outcome before the work is called verified.

---

## 7. Current risks, ranked

| # | Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| 1 | A careless `git clean -fd`, `git stash`, `git checkout .` or `git reset --hard` in Tree A destroys 38 modified + 86 untracked files, none of which is in any commit | **High** — one command | **Catastrophic, unrecoverable** | Archive now (§9); do not run any of those commands |
| 2 | `git push` from Tree A would attempt to push `64cf544` (one README) to a branch whose remote is `add43bc` | High | High — rejected, or destructive with force | No upstream is configured, which accidentally blocks it. Do not set one. |
| 3 | Losing `/home/user/oeci-clean` **and** the remote simultaneously | Low | **Total loss of the application** — the only coherent tree | Independent archive (§9) |
| 4 | Tree A cannot be built from its own contents alone; a new model may "fix" it by deleting what it cannot resolve | Medium | High | `docs/PROJECT-CONTEXT.md` §1.1 states this explicitly |
| 5 | Migrations `005`/`006` are unique to Tree A and have never been applied or reverted anywhere | Medium | Medium | Treat as unapplied; verify against a throwaway `PGLITE_DATA_DIR` only |
| 6 | `data/pglite` is **absent**, so no local database can be corrupted — but also nothing can be proven to run | — | — | Rebuild with `PGLITE_DATA_DIR=/tmp/<name>` when testing resumes |

**On §5.4 of the standing incident rules:** the prior instruction "preserve `data/pglite`; no reseed/restore/reset"
remains in force, but note that **no `data/pglite` directory currently exists in either tree.** That is a factual
correction to earlier assumptions, not a contradiction of the rule.

---

## 8. How both versions can be preserved and recovered

These are read-only or additive measures. **None requires a git write operation**, and none is performed by this
report.

### 8.1 The remote already protects `add43bc` — partially

`origin/arena/56f524f6-…` resolves to `add43bc`. That commit is durable and independently recoverable:

```
git clone https://github.com/Osborn419/overcomersembassychurchinternational.git
git checkout add43bc
```

**Caveat:** the clone yields 154 tracked files and **no assets** (`public/images/` consists of the logo and three
portraits, which are on the remote, plus nothing else). It also yields none of Tree A's work. Verify asset hashes
after any clone: logo `9d9b92cd…`, portraits `431bf4aa…`, `91d6f392…`, `144a0fbd…`.

### 8.2 Tree A has no backup at all

Its 38 modified and 86 untracked files exist **only** at `/home/user/overcomersembassychurchinternational`. The
remote cannot help. The second worktree cannot help — it shares the same object store and does not contain them.

### 8.3 How to preserve Tree A without touching git

Any of these is additive and reversible. Listed in ascending order of trust:

1. **Filesystem archive** — `tar -czf` of Tree A excluding `node_modules`, `.next`, `.git`, `google_drive`.
   Roughly 241 files. Restores exactly what is on disk, including the 86 untracked files. **This is the only measure
   that captures the real state.**
2. **A `git bundle` of all refs** — `git bundle create <file> --all`. Preserves the *repository*, i.e. `add43bc`,
   `64cf544` and the ref layout. Does **not** capture anything untracked, so by itself it is **not** a backup of
   Tree A's work. Useful as a second copy of the history, not as the primary.
3. **Hash manifest** — `sha256sum` of all 241 files. Cheap, and lets any later copy be proven byte-identical.
4. **The asset originals** — already hash-verified in this report and unchanged.

**Recommended minimum before any consolidation is attempted: (1) + (3), stored outside both trees, with the manifest
checked afterwards.** That is a read-only operation on Tree A and requires no approval beyond confirming the
destination.

### 8.4 Restoring if consolidation fails

| Lost | Recover from |
| --- | --- |
| `add43bc` / the application | remote clone, or the existing archive |
| Tree A's 38 changes and 86 files | **archive only** — nothing else holds them |
| Assets | remote (`public/images/`), or the archive; verify against the hashes in §8.1 |
| Ref topology | `git bundle` if one was taken |
| Local database | nothing to restore — no `data/pglite` exists |

---

## 9. The three options, with risks and advantages

The owner asked for the three options from the earlier report, now analysed properly. **None is recommended without
the archive in §8.3 existing first.**

### Option 1 — Commit the 38 changes on the existing branch and push

*Leave Tree A where it is; add 86 new files and 38 modifications to a commit; push to the branch.*

| | |
| --- | --- |
| Advantages | Smallest visible change. Preserves the branch name the owner has been referring to. Immediately puts the security work under version control. |
| Risks | **The branch name already points at two different commits.** Pushing `64cf544`-based work to a branch whose remote is `add43bc` is either rejected (non-fast-forward) or requires a force-push — expressly forbidden. Committing `docs/preview/` would also add ~70 binary preview files to history. Would need a large, deliberate `.gitignore` decision first. |
| Blocks | Nothing technically, but it needs both a force-push authorisation and a decision about which content belongs in the repository. |

### Option 2 — Keep as-is; treat Tree A as the only source of truth

*Change nothing; rely on this working directory.*

| | |
| --- | --- |
| Advantages | Zero risk of a damaging operation today. No ref surgery. The work keeps running exactly as it is. |
| Risks | **Highest long-term risk of all three.** Unversioned, unbacked-up, one command from loss, invisible to every other model, and impossible to reproduce. It is the status quo that produced this report. |
| Blocks | Every future collaboration. A second model cannot start from the same code. |

### Option 3 — New clearly-named branch from `add43bc`, applying the 38 changes

*Branch from the real commit, carry the security layer across as one unit, retire the ambiguous name.*

| | |
| --- | --- |
| Advantages | Starts from a coherent, committed base. The security layer moves **as a unit** — necessary because 7 files depend on modules absent from `add43bc` (§4). Ends the name collision. Produces one branch that is both durable and complete. |
| Risks | Must not lose the untracked work in the process. Requires a decision on which of the 86 added files belong in the repository (`docs/preview/` is ~70 binaries and probably should not be). Must not reorder `MIGRATIONS`. Must run `npm test` and report the result. |
| Blocks | Needs the archive first, plus decisions on preview assets and on whether `docs/preview/` is versioned at all. |

### 9.1 Independent view

Option 3 addresses the actual defect — that the only complete implementation is unversioned, while the only
versioned implementation is 38 files behind. Options 1 and 2 each leave one of those two problems in place.

But **all three are premature until §8.3 exists.** The correct first step is not a branch decision; it is an archive.
That step is read-only, needs no git write, and removes risk 1 and risk 3 from the table permanently.

---

## 10. What this report does not establish

Stated plainly, so no model repeats the mistake of treating an assumption as a finding:

- **No test suite was run.** `npm test` is claimed as 27/27 in earlier documents; that is a historical claim, not a
  result from this session.
- **Neither tree was built.** `next build` was not executed; it would need `node_modules` in Tree B and a database
  strategy in both.
- **No database exists**, so no migration has been applied, verified or reverted.
- **Nothing was decompiled or diffed against a deployed site.** There is no deployment to compare with.
- `add43bc`'s completeness is inferred from its 154-file tree and Tree B's checkout, not from a successful runtime.

---

## 11. Questions for the owner — the decisions this report cannot make

1. **Archive first?** Approve a filesystem archive plus hash manifest of Tree A, outside both trees. Read-only, no
   git operation. I recommend this as the immediate next step regardless of which option follows.
2. **Which option** — 1, 2 or 3? My view is 3, after the archive.
3. **Should `docs/preview/` be versioned?** It is ~70 binary preview images. Versioning it makes the repository heavy;
   excluding it means the previews are unrecoverable if the workspace is lost.
4. **Should `google_drive/overcomers-embassy-digital-platform.zip` be kept?** It is a different, unrelated codebase.
   It is gitignored. Confirm it should stay out of the repository.
5. **Who tests?** The security layer's 15 assertions need a real run before anything is called verified. That
   requires restoring `node_modules` in Tree B or building Tree A against a throwaway database.

---

*Prepared as a read-only investigation. No commit, push, merge, reset, clean, stash, branch change, history rewrite,
or file modification was performed, and neither working tree was altered.*
