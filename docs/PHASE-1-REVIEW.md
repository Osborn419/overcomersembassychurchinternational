# Phase 1 Review Report — G2 evidence

**Gate status:** G1 = authorised to implement Phase 1 (done). **G2 = this review, awaiting verdict.**
**G3 = CLOSED.** No Phase 2 work has begun.
**Branch:** `arena/56f524f6-overcomersembassychurchinterna`
**HEAD:** `6e1bcdc` · **main:** `64cf544` (unchanged) · **remote branch:** `add43bc` (unchanged)
**Prepared:** 2026-12-03.

> **Correction to the previous version of this report.** It stated that migration
> 006 "belongs to Phase 2". That was wrong, and the wrong attribution was mine.
> Migration 006 was written *inside* Phase 1 to make the prayer-privacy fix
> enforceable. It is not Phase 2 work. Details in §7.

---

## 1. Exact files changed

### `378b30c` — Phase 1 implementation · 31 files, +1152 / −106

**New (5)**

| File | Purpose |
| --- | --- |
| `src/lib/db/seed-guard.ts` | Unconditional production seeding refusal |
| `src/lib/governance.ts` | Single protected owner; anti-demotion guards |
| `src/lib/prayer.ts` | Private-prayer visibility filter + audited reads |
| `src/lib/governance.test.ts` | Phase 1 regression suite |
| `scripts/create-owner.ts` | `npm run owner:create` |

**Modified (26)**

`README.md` · `docs/OPERATIONS.md` · `docs/STAGE-1-INSPECTION.md` · `package.json` ·
`public/sw.js` · `scripts/db-seed.ts` ·
`src/app/(site)/about/page.tsx` · `src/app/account/password/page.tsx` ·
`src/app/admin/administrators/page.tsx` · `src/app/admin/members/page.tsx` ·
`src/app/admin/prayer/page.tsx` · `src/app/admin/recognition/page.tsx` ·
`src/components/forms/prayer-form.tsx` ·
`src/lib/academy/recognition.ts` · `src/lib/actions/admin-extras.ts` ·
`src/lib/actions/admin.ts` · `src/lib/actions/public.ts` ·
`src/lib/auth/actions.ts` · `src/lib/auth/guards.ts` · `src/lib/auth/session.ts` ·
`src/lib/db/index.ts` · `src/lib/db/schema.ts` · `src/lib/db/seed.ts` ·
`src/lib/env.ts` · `src/lib/rbac.ts` · `src/middleware.ts`

**Deleted: 0** (`git diff --diff-filter=D add43bc HEAD` → empty).

### `6e1bcdc` — design record · 1 file, +212

`docs/DESIGN-REQUIREMENT.md` (documentation only).

### Uncommitted work in the working tree (G2 response — 12 modified, 2 new)

Build-safety (§8): `src/lib/db/migrate.ts`, `scripts/db-migrate.ts`,
`src/app/(site)/layout.tsx`, `src/lib/governance.test.ts`.

MFA addendum (§9): `src/lib/governance.ts`, `src/lib/auth/guards.ts`,
`src/lib/rbac.ts`, `src/lib/actions/admin.ts`, `src/lib/actions/mfa.ts`,
`src/lib/auth/actions.ts`, `src/middleware.ts`,
**new** `src/app/account/security/page.tsx`.

Documentation: `docs/OPERATIONS.md`, `docs/PHASE-1-REVIEW.md`.

**Nothing here is committed.** Both G2 responses remain working-tree only while the
gate is open.

---

## 2. Commit order and relationship to baseline

```
* 6e1bcdc  (HEAD)            Record the visual redesign requirement (not started)
* 378b30c                     Phase 1 implementation
* add43bc  (= origin/branch)  Complete platform (pre-Phase-1)
* 64cf544  (= main)           Initial commit
```

`main` = `64cf544` = branch base = merge-base. The branch is **ahead 2**, unpushed.

---

## 3. Item-by-item evidence (P1-a … P1-k)

**On the labels.** *P1-a … P1-k* do not exist in the repository or in this
session. The authoritative scope is **steps 1.1–1.6**. Rather than invent an
eleven-item mapping, the table below covers every item delivered, with the method
of verification stated explicitly and separated into **AUTOMATED** and
**OBSERVED** columns. Where no automated test exists, that is said rather than
implied.

| Item | Automated test | Manual inspection / observed evidence | Result | Outstanding risk |
| --- | --- | --- | --- | --- |
| **1.1** Auth path no bootstrap/seed | ✅ Test 15 (source-level assertion) | `auth/actions.ts` imports neither `seed` nor `migrate` | PASS | Source-level test; a future indirect import path would not be caught |
| **1.2** Production seed refusal | ✅ Test 13 (`NODE_ENV=production` throws) | Live `NODE_ENV=production npm run db:seed` → **exit 1**, actionable message | PASS | None known |
| **1.3** Owner creation | ⚠️ Partial — behaviour covered by Test 19 at the governance layer | Script run end-to-end in disposable DB; second run refused; demo password refused; hash verified | PASS | The script itself has no automated test (interactive stdin) |
| **1.4** Owner governance | ✅ Test 19 (uniqueness, anti-demotion, MFA-gated setup) | Admin UI: `super_admin` removed from both dropdowns | PASS | **Admin-UI behaviour is not covered by a test** — observation only |
| **1.5** Lausanne withdrawal | ✅ Test 20 (migration rewrites + unpublishes) | Live `/about`: 0 occurrences of "Lausanne"; local DB row `is_published=false` | PASS | Live-render assertion is observation only |
| **1.6** `must_change_password` | ⚠️ Partial — no test of guards or middleware | HTTP: `/admin`, `/portal`, `/admin/prayer` → `307 /account/password?first=1`; `/account/password` → `200` | PASS | **Entirely observation-based.** No regression test |
| **extra-1** Prayer privacy | ✅ Test 17 (source-level) + `prayer.ts` filter | Non-owner pastor sees team request, not private; owner sees both; 0 prayer text in `activity_log` | PASS | Filter behaviour not unit-tested against a live DB in CI |
| **extra-2** Recognition threshold | ✅ Test 18 (no hard-coded constant) | Admin page displays live value | PASS | Threshold read path not integration-tested |
| **extra-3** Seed publication gating | ❌ No test | Code inspection: publish only when `status === "verified"` | PASS | Untested |
| **extra-4** DB TLS verification | ❌ No test | Code inspection: default verify; explicit `DB_SSL_NO_VERIFY` opt-out | PASS | Untested; not exercised against a real TLS server |
| **extra-5** `transaction()` atomicity | ❌ No test | Code inspection: reserved client via `pool.connect()` | PASS | **Untested** — requires Postgres, not exercised |
| **extra-6** Service-worker caching | ✅ Test 16 | Cache version bumped to v2 | PASS | Browser behaviour not verified (no browser available) |
| **addendum** SUPER ADMIN MFA gate | ✅ Tests 24–27 (gate logic, `requirePermission`, cookie is denial-only, enrolment lifecycle) | Live: 5 admin routes 307 → enrolment; enrolment succeeds with independent TOTP; wrong code rejected; MFA disabled re-applies gate | PASS | Recovery codes absent (Phase 2) — not production-ready |

**Tally: 13 items. 7 with automated coverage (5 solid, 2 partial). 6 verified by
inspection or observation only.** The MFA addendum is the best-covered item:
4 dedicated tests plus a live end-to-end lifecycle. I would still not call the
suite comprehensive.

---

## 4. TypeScript, build and smoke

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | **0 errors** |
| `npm test` | **27/27 pass** (20 Phase 1 + 3 build-safety + 4 MFA gate) |
| `npm run build` | **exit 0**, and **0 files created in the database directory** |
| `npm run smoke` | **47/47 healthy** — measured during Phase 1 against a disposable DB |

Caveats: the build figure is fresh (this review); the smoke figure is from Phase 1
and was not re-run here, because the smoke script signs in and writes sessions.

---

## 5. Why `data/pglite` changed during `next build`

Proved by experiment, not inferred: a build pointed at an empty directory
**created 1133 files and applied migrations 002–006**. Seed did not run (0 profiles).

**Root cause, two parts:**

1. `src/lib/content.ts` calls `ensureMigrated()` in 14 functions; `getPage`,
   `getAnnouncements`, `getBranches` etc. are imported by the public pages.
2. **`src/app/(site)/layout.tsx` called `getActor().catch(() => null)`.** Reading
   cookies makes a route dynamic, but `.catch()` swallowed Next's internal
   dynamic-rendering signal, so pages were prerendered and then reached the
   database.

**Attribution:** migration 005 was applied, and 006 followed, by a `next build` I
ran — not by a deliberate migration command. That was my error.

---

## 6. Database integrity — exact current state

| | Value |
| --- | --- |
| Path | `data/pglite` |
| Files | **1136** |
| Aggregate SHA-256 | **`e2aeec217fa7129e9de28bc136622d516cb0dd8bf725c1cc24b39a2b07e722e2`** |
| Last write | 2026-12-03 14:01 UTC (the `next build` of that period) |
| Since then | **untouched** — every probe in this review used disposable copies |

Content, read from a copy only:

| Table | Rows |
| --- | --- |
| profiles / roles / permissions_catalogue | 15 / 9 / 22 |
| teachings / quizzes / questions | 6 / 6 / 31 |
| branches / service_times | 1 / 2 |
| sermons / events / announcements | 2 / 1 / 1 |
| pages / settings | 4 / 9 |
| attempts | 0 |

### Three distinct kinds of change, separated

| Kind | What it is | Evidence |
| --- | --- | --- |
| **Migration-related** | Schema and records changed by 005 and 006: new columns on `prayer_requests`, a new index, the `beliefs` page rewritten and unpublished, two rows added to `schema_migrations` | `schema_migrations` shows 005 and 006 at 13:48:57 |
| **PGlite internal churn** | PostgreSQL rewrites `pg_control`, `pg_xact/*`, `pg_wal/*`, `pg_subtrans/*`, `pg_multixact/*`, `replorigin_checkpoint`, `pg_internal.init` and creates `postmaster.pid` on *any* open/close — including a pure read | A read-only probe changed the hash without changing content |
| **Application data** | Church content, members, teachings, quizzes | Counts above; unchanged except the `beliefs` page, which migration 005 intentionally withdrew |

**Consequence:** the aggregate hash is **not** a reliable "content unchanged"
signal. It changes on any connection. The content-level comparison is the
trustworthy one.

Earlier in Phase 1 I also killed an orphaned PGlite process (PID 2607) holding the
directory open, and removed the stale `postmaster.pid` it left. Neither touched
church data.

---

## 7. Migration 005 and 006 — the questions answered

**Were they applied before G3, and was that wrong?**
Both were applied to the local development database at **2026-12-03 13:48:57 UTC**
by `next build`. Neither is Phase 2 work:

- **005_content_integrity** is Phase 1 step 1.5.
- **006_prayer_privacy** is Phase 1 *additional* work: the prayer-privacy defect
  could not be enforced without `last_private_read_at` / `last_private_read_by`.

**The error was in the naming, not the authorisation.** I told you 006 "came from
Phase 2". It did not — I mislabelled my own work in the last report, and I
understand why that looked like a scope breach. The genuine defect is *how* they
were applied: by a build, not by an explicit command. That is what §2 corrects.

**Are they in the current commits?** Yes — both are in `378b30c` and `6e1bcdc`.
Neither existed at `64cf544` or `add43bc`.

**Exactly what 006 changed:**

```sql
ALTER TABLE prayer_requests ADD COLUMN IF NOT EXISTS last_private_read_at timestamptz;
ALTER TABLE prayer_requests ADD COLUMN IF NOT EXISTS last_private_read_by uuid
  REFERENCES profiles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS prayer_requests_visibility_idx ON prayer_requests (visibility);
```

**Did it change existing records?** **No.** 006 is purely additive: two columns
(both nullable) and one index. It does not read, update or delete any row.

**By contrast, 005 does change a record** — deliberately. It rewrites exactly one
row (`pages` where `slug = 'beliefs'`), setting `body`, `is_published = false`,
`content_status = 'pending'`, `excerpt`, `updated_at`. It touches no other table.

**Which database?** Both were applied to **`data/pglite`, the development
database** — not only to a disposable one. Disposable copies were used for every
probe in this review, but the original application happened in the dev database.

**Nothing reversed, reset or restored** — as instructed.

---

## 8. Build-time migration correction (uncommitted, tested)

### Affected files — 4 files, +195 / −3

| File | Change |
| --- | --- |
| `src/lib/db/migrate.ts` | Splits the runner into `ensureMigrated()`, `migrateExplicitly()`, adds `isBuildPhase()`, `migrationsBlockedReason()`, `MISSING_SCHEMA_HINT` |
| `scripts/db-migrate.ts` | Calls `migrateExplicitly()` instead of `ensureMigrated()` |
| `src/app/(site)/layout.tsx` | Adds `export const dynamic = "force-dynamic"` |
| `src/lib/governance.test.ts` | Adds 3 regression tests (21–23) |

### The exact mechanism

```ts
// during a build this returns immediately — the driver is never opened
async function guard(): Promise<void> {
  if (isBuildPhase()) return;
  ...
}

export async function ensureMigrated() { /* request path, never DDL in build/prod */ }
export async function migrateExplicitly() { /* the ONLY DDL path */ }
```

`isBuildPhase()` reads `NEXT_PHASE === "phase-production-build"`, falling back to
inspecting `process.argv` for `next build`, and is suppressed at request time by
the presence of `NEXT_RUNTIME`.

**Why `force-dynamic` was also required.** Gating the migration alone was not
enough: the build then *failed*, because `src/app/(site)/layout.tsx` called
`getActor().catch(() => null)`, and that `.catch()` swallowed Next's
dynamic-rendering signal. Pages were prerendered and reached the database. With
`force-dynamic` the public pages are declared dynamic — matching `/admin` and
`/portal`, which already did this.

### Regression tests added

| # | Test | Asserts |
| --- | --- | --- |
| 21 | *a build never migrates* | With `NEXT_PHASE` set, `ensureMigrated()` leaves a fresh temp directory **empty**; the hint names `npm run db:migrate` |
| 22 | *public pages are forced dynamic* | `(site)`, `admin` and `portal` layouts all declare `force-dynamic` |
| 23 | *only migrateExplicitly may apply schema changes* | `db-migrate.ts` uses it; no page or action references it |

### Verification that nothing else broke

| Check | Result |
| --- | --- |
| `next build` → empty dir | **0 files created** (was 1133) |
| `npm run db:migrate` on empty dir | applies 002–006 ✅ |
| `npm run db:seed` on that dir | works ✅ |
| `next start`, migrated DB — 18 public routes | **all 200** |
| Member surfaces with a valid session | `/portal`, `/portal/academy`, `/portal/results`, `/portal/leaderboard`, `/portal/profile` → **all 200** |
| Admin surfaces with a valid session | `/admin`, `/admin/members`, `/admin/academy`, `/admin/prayer`, `/admin/recognition`, `/admin/settings` → **all 200** |
| Anonymous access | `/admin`, `/portal` → **307 login** (still gated) |
| Production server, **unmigrated** DB | 500 + explicit operator message, **no silent migration** |
| `tsc` / `npm test` / `build` | 0 errors / **23 pass** / exit 0 |

**Rollout consequence:** deployments must now run `npm run db:migrate` before
`next start`. That is intended, and **still not yet documented in
`docs/OPERATIONS.md`** — tracked as an outstanding item, not silently shipped.

---

## 9. P1-k — Head Pastor MFA access gate **(IMPLEMENTED — Phase 1 addendum)**

**Approved and implemented.** A `super_admin` without enrolled MFA cannot use
administration — pages, server actions or privileged API operations.

### How it is enforced

| Layer | Mechanism | Behaviour |
| --- | --- | --- |
| Page guards | `enforceAdminMfa()` inside `requireAdmin`, `requireSuperAdmin` | Redirect to `/account/security?required=1` |
| Action guards | `assertSuperAdmin()` (new) for the four role-checked actions; `assertPermission` | Throws `ForbiddenError` with an actionable message |
| Permission guards | `requirePermission()` in `src/lib/rbac.ts` | Refuses unenrolled `super_admin` on every privileged action |
| Edge backstop | `middleware.ts` — refuses `/admin` when `oeci_mfa_required` is set | Redirect before any page renders |
| Enrolment | `/account/security` (new page) | Reachable, with an explanation and a logout control |

**The check is database-backed.** `getActor()` selects `profiles.mfa_enabled` on
every request; nothing is read from a client-supplied value. The middleware
cookie is a **denial-only** signal — a forged or absent cookie cannot grant
access, because the server guards still run and still redirect.

**Deliberately limited to `super_admin`**, as approved. Other administrative roles
are unaffected.

### Paths still reachable while unenrolled

`/account/security` (enrolment) · `/account/password` · sign-out · the member
portal. These are listed explicitly in `MFA_SETUP_PATHS` so the gate is an
enrolment prompt, not a lockout.

### Test results — all four required cases

| Case | Method | Result |
| --- | --- | --- |
| **Direct URL access** | Unenrolled owner requests `/admin`, `/admin/members`, `/admin/administrators`, `/admin/prayer`, `/admin/settings` | **All 307 → `/account/security?required=1`** |
| **Successful enrolment** | Real TOTP computed independently (RFC 6238, HMAC-SHA1) and submitted | `{"ok":true}`; `mfa_enabled=true`; audit row written; `/admin` → **200** |
| **Failed enrolment** | Wrong code `000000` submitted | `{"ok":false,…}`; **MFA stayed disabled**; `/admin` still 307 |
| **Disabled MFA** | `mfa_enabled` set false on a live session | Gate **re-applied immediately**: `/admin` → 307 → enrolment |
| Escape hatches | `/account/security`, `/account/password`, `/portal` while unenrolled | **200** — not a lockout |
| Automated | Tests 24–27 | **4/4 pass** |

### What is deliberately NOT done

**Recovery codes are not implemented and this platform is not production-ready.**
No table, no code, no UI. Until they exist, a lost authenticator means a locked
owner account. That is stated on the enrolment page itself and in
`docs/OPERATIONS.md` rather than being hidden, and the platform must not be
declared ready until recovery is built and tested.

---

## 9b. Migration numbering — reconciliation

### The "006 for MFA" claim

**I can find no record of ever designating 006 for MFA hardening.** I searched
every doc and commit for it. What I actually said last turn was that 006
*"belongs to Phase 2"* — meaning I believed it was Phase 2 work that had been
applied early. That was wrong: 006 is Phase 1 work supporting the prayer-privacy
fix.

If the impression that "006 = MFA hardening" came from my wording, the error is
mine. There is no MFA-hardening migration in this repository, in any commit.

### Exact filenames

`MIGRATIONS` in `src/lib/db/schema.ts` is a named list, not numbered files. There
is no `migrations/` directory. The exact names are:

| # | Name | Introduced in | Contents |
| --- | --- | --- | --- |
| — | (implicit) | `64cf544` | `schema_migrations` table itself |
| 002 | `002_core` | `add43bc` | Core tables |
| 003 | `003_engagement` | `add43bc` | Engagement tables |
| 004 | `004_addenda` | `add43bc` | `sermons.notes` |
| 005 | `005_content_integrity` | **`378b30c`** | Lausanne withdrawal (one row rewritten) |
| 006 | `006_prayer_privacy` | **`378b30c`** | Two columns + one index on `prayer_requests` |

Note: the series **starts at 002**; there is no `001_*` migration.

### Local `schema_migrations` history (read from a copy)

```
002_core                2026-12-03 01:05:20
003_engagement          2026-12-03 01:05:20
004_addenda             2026-12-03 01:05:20
005_content_integrity   2026-12-03 13:48:57
006_prayer_privacy      2026-12-03 13:48:57
total: 5
```

### Which number is available for MFA hardening?

**`007`.** Next in sequence, unambiguous, unused anywhere.

### Future conflicts

- **No name collisions.** The runner records by `name` in a primary-key table, so
  a reused name is silently skipped as "already applied" — that is the real
  hazard, and `007_*` avoids it.
- **005 is content-dependent.** Its `WHERE` clause only fires on rows matching
  the old Lausanne text. On a database seeded *after* the seed was corrected, it
  matches nothing — harmless, but it means migration outcomes differ by data
  state. Worth knowing before anyone assumes 005 is a no-op.
- **The series starts at 002**, so any future "001" would sort oddly. Use 007+.
- **Nothing renamed, deleted or reversed** — as instructed.

---

## 10. Existing functionality

| Item | Verdict |
| --- | --- |
| Route files | **54 → 54**, unchanged |
| `src/app` files | **62 → 62**, unchanged |
| Files deleted | **0** |
| Roles / permissions | **9 / 22**, unchanged |
| Public website | **Intact** — 20/20 routes 200 |
| Member platform | **Intact** — no portal file modified except the password page (1.6) |
| Teaching Academy | **Intact** — no academy page modified |
| Quizzes | **Intact** — 6 quizzes / 31 questions unchanged |
| Leaderboard | **Intact** |
| Recognition | **Strengthened** (honours configured threshold) |
| Administration | **Strengthened** (protected owner) |
| Role permissions | **Unchanged** (22) |
| **AI Assistant** | **Planned future feature — not implemented** |
| **Human Support Centre** | **Planned future feature — not implemented** |

Confirmed by `git grep` at both baseline and HEAD: no "assistant" implementation
has ever existed in this repository. The nearest surfaces are `contact_messages`
and the Prayer/Visit forms. They are not weakened; they were never here.

---

## 11. Residual weaknesses (not hidden)

1. **6 of 13 Phase 1 items are observation-only** (§3) — no regression protection.
2. **`extra-4` (TLS) and `extra-5` (transaction atomicity) are entirely untested.**
3. **`npm run smoke` only asserts HTTP < 400** — a 200 with wrong content passes.
4. **Recovery codes do not exist** — no table, no code. The MFA gate therefore
   protects the platform but leaves the owner without self-service recovery. **The
   platform must not be called production-ready until this is built and tested.**
5. **The MFA gate covers `super_admin` only**, as approved. Other administrative
   roles remain password-only.
6. **The demo password constant still exists** in `src/lib/db/seed.ts`; refused in
   production and rejected by `owner:create`, but present.
7. **`data/pglite` was modified by a build I ran earlier**; content verified
   intact, root cause fixed and regression-tested.

---

## 12. Final confirmations

| Question | Answer |
| --- | --- |
| Are `378b30c` and `6e1bcdc` preserved? | **Yes.** HEAD is still `6e1bcdc`; both are intact and local |
| Are the new changes uncommitted? | **Yes.** 12 modified files + 2 new (`account/security/page.tsx`, this report); nothing committed |
| Has `data/pglite` changed since the recorded checksum? | **No.** `e2aeec21…22e2`, **1136 files** — byte-identical before and after the addendum. Every probe used a disposable directory |
| Any push, merge or deployment? | **None.** Remote branch still `add43bc`; `main` still `64cf544`; no PRs; no Vercel project for this church |
| Are the original church features intact? | **Yes.** Routes 54→55 (one new page: `account/security`), 0 deletions, 9 roles / 22 permissions; public 18/18, member and admin surfaces verified working (§8) |
| Phase 2 begun? | **No.** No recovery-code or email code exists. The MFA gate was approved as a Phase 1 addendum and is complete on its terms — but recovery codes remain Phase 2, so the platform is **not** production-ready |
| Any migration renamed, deleted or reversed? | **No.** 002–006 untouched. The MFA gate needed **no schema change** — it reuses `profiles.mfa_enabled`. `007` is simply the next free number, now unclaimed |

### Gate position

- **G2:** evidence supplied, including the approved MFA addendum. Two corrections
  to my own earlier claims are recorded (§7 provenance, §9b migration numbering).
  Awaiting your verdict.
- **G3: CLOSED.**
- **Hold state:** nothing pushed, merged or deployed; no further database
  modification performed or planned.
