# OECI — final integrated release: consolidated report

Date: 2026-12-27. Repository: `Osborn419/overcomersembassychurchinternational`. PR: #22.

**Verdict: GO as a release candidate — the code is integrated, tested and merge-ready.
NO-GO for executing the production steps today.** Everything still open is owner-side
configuration that deliberately does not exist yet (a backup destination, a passphrase, a
protected environment, branch protection rules, the production migration window). No production
backup, migration or deployment was run in this work.

---

## 1. Commits and refs

| Ref | Commit | State |
| --- | --- | --- |
| `main` | `0f398a96155c26b255c3d86494f53ddad7473c71` | untouched by this session |
| PR #22 head — `arena/db6a8615-overcomersembassychurchinterna` | `1bb0479a943c60cf1cbee9956160f3518c66632f` | unchanged (§8 explains why, and the one command that updates it) |
| This session's branch — `arena/0047f015-overcomersembassychurchinterna` | its tip: `9bf7596` + `572c664` + the commit that adds this report | pushed, CI verified |

Commits added on top of PR #22's head:

1. `9bf7596` — reviewed backup integration transferred, Stage 0 restore fixed,
   `.github/workflows/production-backup.yml` implemented, documentation corrected.
2. `572c664` — the Stage 0 `initdb` defect that the new CI job found on its first run. **The CI
   evidence in §6 refers to this commit**, being the last one that changes code.
3. the commit that adds this file — documentation only: this report and the preflight gate table
   in `docs/runbooks/remote-backup.md`.

`1bb0479a` **is an ancestor of** the current tip, so updating PR #22 is a plain fast-forward. No
force-push, no rebase, no history rewrite, and no merge into `main`.

## 2. Files changed — 20 files, +2004 / −280

**Backup engine (PowerShell, Windows PowerShell 5.1 + PostgreSQL 17)**

| File | What it is |
| --- | --- |
| `scripts/backup-production.ps1` | reviewed dump/restore rework: one shell pipeline for `pg_dump`→7-Zip with a failure flag, decrypt to an owner-only file, `PGDMP` check, restore from the file, deletion on every path, work-root-outside-a-repo refusal, bounded timeouts, `clusterKept` crash fix |
| `scripts/backup-verify.ps1` | tested tool runner (`Invoke-ShellLineToLog`, `Invoke-ToolToLog`), argument quoting that refuses shell metacharacters, process-tree kill on timeout, and `Set-OwnerOnlyFile` — now shared, so the two scripts cannot drift |
| `scripts/backup-stage0-rehearsal.ps1` | the Stage 0 fix (§3) |
| `scripts/backup-cluster-cleanup.ps1` | `-KeepToolLogs`, plaintext-dump removal on every path |

**Tests**

| File | What it pins |
| --- | --- |
| `scripts/tests/backup-stage0-rehearsal.tests.ps1` | new, 27 assertions: no .NET pipe survives, the dump pipeline and its failure flag, the file-based restore and owner-only rules, `initdb` ownership of the data directory, interrupted-run dump removal, and the exit decision |
| `scripts/tests/backup-tool-runner.tests.ps1` | new (from the reviewed branch): the bounded runner, quoting refusal, timeout kill |
| `scripts/tests/backup-cleanup.tests.ps1` | dump removal and kept-log semantics, plus the Stage 0 wiring |
| `scripts/tests/backup-production-guards.tests.ps1` | preflight refusals: missing cert, repo-internal destination, no-archive restore (exit 2) |
| `src/lib/backup-modes.test.ts` | updated (§4) |
| `src/lib/backup/workflow.test.ts` | 10 → 18 tests: the envelope of **both** production-backup copies |

**CI**

| File | Change |
| --- | --- |
| `.github/workflows/production-backup.yml` | **new** — the workflow `docs/runbooks/remote-backup.md` describes (§5) |
| `.github/workflows/backup-drill-windows.yml` | new `stage0-windows-51` job: runs Stage 0 for real on `windows-latest`, PS 5.1, PostgreSQL 17 and 7-Zip, then asserts `STAGE 0 PASSED` and that no dump, cluster, port or folder survived |
| `.github/workflows/powershell-51.yml` | new `backup-stage0-tests` job, and the transferred `backup-tool-runner` job |
| `.github/workflows/backup-drill.yml` | annotation tail length |
| `ops/backup-repo/.github/workflows/production-backup.yml` | disposable PostgreSQL 17 added (§5) |

**Documentation**

`docs/OPERATIONS.md`, `docs/runbooks/remote-backup.md`, `docs/reviews/backup/PR22-INTEGRATION.md`,
`docs/reviews/staging/MIGRATION-INVENTORY.md`, `docs/MASTER-REQUIREMENTS-TRACKER.md`.

## 3. Stage 0 — the Windows PowerShell 5.1 restore issue, resolved

The integration record listed it as blocker 2: *"Stage 0 script still uses a .NET stdin pipe into
`pg_restore` … It is not covered by any CI job."* Both halves are now closed.

* **Restore from a file.** The archive is decrypted into `restore-dump.custom` inside the run's work
  folder, created **owner-only** (`icacls` inheritance removed, one SID granted; `chmod 600`
  elsewhere), checked for the `PGDMP` signature, then passed to `pg_restore --exit-on-error` as a
  file argument. The dump side joins `pg_dump` to 7-Zip in **one shell pipeline**, with a flag file
  so a failed `pg_dump` cannot be mistaken for success. No `System.Diagnostics.Process`, no
  `RedirectStandardInput` and no `BaseStream` survives in the script.
* **Removal on every path.** Deleted as soon as the restore has been attempted, and handed to the
  cleanup library (`-PlaintextDump`) for the paths that never reach that line. Tool logs go to
  `tool-logs` (`-ToolLogDir`): kept when the run failed, removed when it passed. A work folder
  inside a git repository is now refused.
* **CI now runs it.** `stage0-windows-51` executes the rehearsal on the real interpreter. On its
  **first** run it failed, and that failure was a genuine defect:

  ```
  initdb: error: could not change permissions of directory
  "D:/a/_temp/oeci-stage0/source": Permission denied
  ```

  `Start-ScratchCluster` created the data directory before calling `initdb`. Given an existing
  directory `initdb` cannot set it up from scratch — it only tries to *fix* the permissions, which
  fails on a volume whose ACLs the account may not rewrite. On the owner's `C:\` the account owns
  the parent, so this never appeared, and no job had ever executed the script. The function now
  creates only the parent, lets `initdb` own the directory, and starts the cluster through the
  bounded `Invoke-ToolToLog` runner (`pg_ctl` leaves a server running, and PowerShell 5.1 waits on
  an inherited stdout handle). Run `52184538277` is green.

## 4. One test was wrong, and it was keeping the bug alive

`src/lib/backup-modes.test.ts` asserted *"the rehearsal … never uses a shell pipeline"* and required
`HasExited`/`WaitForExit`/`Kill()` to be present — i.e. it mandated the hand-rolled .NET pipes that
Windows PowerShell 5.1 rejects. Three of its tests failed once Stage 0 was corrected.

The assertion is a safety claim in name only: it encoded a compatibility bug as an invariant, and it
was the reason the pattern survived a review. It now asserts the corrected contract — the rehearsal
never drives a native process itself and never builds its own shell runner — while keeping every
original safety property: loopback only, two clusters, two ports, no credential, no Supabase, no TLS
keyword, no self-declared verdict, exit code gated by `Get-Stage0Outcome`. **12/12 pass.**

## 5. `.github/workflows/production-backup.yml`

Implemented against the CLI that actually exists (`scripts/backup/remote-backup.ts`), not against
the prose. Requirements → where each is enforced:

| Requirement | Enforcement |
| --- | --- |
| TLS certificate verification | `BACKUP_SSL_CA` mandatory; the CLI refuses if unset, probes `pg_stat_ssl` and stops unless `ssl=true`; `sslmode=verify-full` on the session pooler |
| Encrypt **and** authenticate the archive | `src/lib/backup/archive.ts`: AES-256-CBC + HMAC-SHA256 over header *and* ciphertext, scrypt(N=2^15) → HKDF into separate enc/mac keys; authenticate before decrypt |
| Verify restore into a disposable PostgreSQL 17 | job starts a `postgres:17` **service container**, loopback-only, trust auth, destroyed with the job; PGDG 17 client first on `PATH`; both asserted before the run |
| Compare structure, records, grants, RLS, migration history | `CATALOG_SQL` on both sides through the shared engine (tables, counts, row digests, grants, policies, RLS, constraints, sequences, ledger) |
| Publish only after success, to an approved private destination | publish is inside the `verdict === "verified"` branch; the workflow proves the destination private **before** dumping and the CLI re-asks before upload, then downloads the asset and compares SHA-256/size |
| Approval through the protected GitHub environment | `environment: production-backup` on the dump job, plus a preflight that reads the environment via the API and refuses if it has no required reviewer, plus a typed `backup production` confirmation |
| Never publish plaintext or credentials | only `backup.log` is attached; the archive is never an artifact; the CLI redacts the URL and passphrase from its own log; a final step proves no archive, certificate or dump survived |
| Refuse when mandatory owner configuration is missing | exit **2** with the missing secret named, before anything connects |

**Verified how.** GitHub cannot dispatch a workflow that is absent from the default branch (§7 of
the runbook explains why the operations copy exists), so all sixteen gate conditions were checked
by **executing the step bodies extracted from the YAML** with a stubbed `gh`: 16/16 as specified,
every refusal exit 2 — including "destination metadata unreadable" and "metadata is not JSON", both
of which fail closed.

**Also fixed:** the operations copy installed the PostgreSQL 17 *client* and started no server, while
the CLI restores into `127.0.0.1:5432`. A `full` run there could only have failed at `createdb` —
never proving an archive restorable. Both copies now provide the disposable server.

## 6. Actual CI results (branch `arena/0047f015-…`)

| Run | Workflow | Result |
| --- | --- | --- |
| `52184538277` | Backup drill (Windows PowerShell 5.1) — *Drill* + *Stage 0 rehearsal*, PG17 + 7-Zip | **success** (both jobs) |
| `52184083034` | same, first attempt | failure — the `initdb` defect above; kept as evidence, fixed in `572c664` |
| `52184538315` | PowerShell 5.1 compatibility (11 jobs: parse, encoding, 4 DryRun guards, migrate, cleanup, tool-runner, verify, guards, **Stage 0 rehearsal tests**) | **success** |
| `52184083005` | PowerShell 5.1 compatibility, first push | **success** |
| `52184083021` | Backup drill (pwsh, Ubuntu, real PostgreSQL and 7-Zip) | **success** |
| `52184184043` | Remote backup rehearsal (PostgreSQL 17 TLS) — engine tests incl. `workflow.test.ts`, ACL variants, live TLS rehearsal | **success** |
| `52184190232` | Programme publishing proof (real database + browser) | **success** |
| `52184196665` | Contact inbox screenshots | **success** |
| `52184203200` | Visitor register screenshots | **success** |
| `52184210215` | Mobile layout check (390 px, touch targets) | **success** |

Locally, on this exact tree: `npm test` **826 tests, 826 pass, 0 fail**; `tsc --noEmit` clean;
`next build` clean; `src/lib/backup/*.test.ts` 74/74; `src/lib/backup-modes.test.ts` 12/12;
all workflow YAML parses; every `scripts/**/*.ps1` has a UTF-8 BOM with an ASCII body.

Phase C coverage requested → done: PS 5.1 + PG17 drill ✓, Ubuntu drill ✓, PG17 TLS rehearsal ✓,
Stage 0 Windows restore rehearsal ✓, full JS tests ✓, TS + production build ✓, existing regression
tests ✓, programme/inbox/visitor/mobile workflows ✓. Not run, deliberately: `Production upload proof`
(writes media to the live site), `Production smoke test` (reads the live site, unaffected by these
changes), and any production backup or migration.

## 7. Backup and restoration readiness

**Ready, with the owner's machine and one configuration decision outstanding.**

Proven: the production drill path works end to end on Windows PowerShell 5.1 with the real
`pg_ctl.exe`, `pg_restore.exe` from PostgreSQL 17 and the real `7z.exe`, and on Ubuntu with pwsh —
dump → AES-256 archive → restore into a disposable cluster → exact row-count and digest comparison →
cleanup that removes the plaintext and proves each cluster stopped before deleting it. Failure and
interrupted-run paths are tested (`guards`, `cleanup`, `tool-runner`, `stage0-rehearsal` suites).
TLS `verify-full` against a real PG17 server is rehearsed in CI with a generated certificate.

Not proven, and not claimable from here:

* **the owner's own Windows 11 laptop** — CI runs GitHub's image, not the owner's 7-Zip build, its
  ACLs or its antivirus. Stage 0 must still be run there and print `STAGE 0 PASSED`.
* **Ctrl-C / hard-kill cleanup on real Windows** — a killed process bypasses `finally`; the dump is
  then left behind. Documented residual risk, not a solved one.
* **non-administrator ACL behaviour** — `icacls` restriction is untested under a standard account.
* **a real production archive** — no production dump has ever been taken (boundary), so 7-Zip and the
  restore path are unproven at the real database's size.

## 8. Production deployment readiness

* **Vercel** (read-only inspection): project `overcomers-embassy-church`
  (`prj_2KxQ7mtPuyJkGKGXGNauCf39uETV`), framework Next.js, Node `26.x`, region `iad1`, production
  deploys **from `main`**. Current production deployment `dpl_HG1HTqQvKwf7egXBxdtYFDchWDVA`,
  `READY`/`PROMOTED` at 2026-12-25 16:52 UTC, built from `0f398a96` — i.e. `main`, so PR #22 is not
  live. Production env keys present: `DATABASE_URL`, `DB_SSL_CA`, `IP_HASH_SALT`, `NEXT_PUBLIC_SITE_URL`,
  `OECI_PUBLIC_PHOTOGRAPHS`, `PG_POOL_MAX=1` (values not read). Branch-scoped preview variables point
  at the separate OECI test database. **Only the default
  `overcomers-embassy-church.vercel.app` domain is attached — no custom domain.** Crons are enabled
  with no definitions. `gitForkProtection: true`, SSO protection on non-custom-domain deployments,
  protected source maps on, deployments expire after 30 days (10 kept).
* **GitHub** (read-only inspection): the ruleset **`OECI – Protect main` exists and is `active`**
  (id `30657143`, `ref_name: refs/heads/main`, `deletion` + `non_fast_forward` + `pull_request` +
  `required_status_checks`), `current_user_can_bypass: never`. But its
  **`required_status_checks` list is empty and `required_approving_review_count` is 0** — so today
  nothing actually has to pass before a merge. `main` is `0f398a9`, PR #22 is `OPEN` and `MERGEABLE`,
  base `main`. The repository is **public**, so Actions logs are public too — one more reason no
  credential may ever reach a log line.
* **Environments and secrets**: `GET repos/…/environments` returns **`[]`** — `production-backup`
  does not exist, so no environment secret can exist. No backup or operations repository is visible
  to the session token (4 repositories, none matching). Listing Actions secrets returns 403 for this
  token, so secret state is confirmed only by the absence of the environment that would hold them.

**Exact check names to require on `main`** (successful today; these are the job names GitHub reports,
so they must be typed as-is):

```
Parse with Windows PowerShell 5.1
DryRun guard (-DryRun)
DryRun guard (-DryRun -Migrate)
DryRun guard (-DryRun -CreateOwner)
DryRun guard (-DryRun -Migrate -CreateOwner)
migrate-supabase.ps1 regression tests
backup cleanup regression tests
backup tool runner regression tests
backup verification regression tests
backup-production.ps1 failure paths
Stage 0 rehearsal regression tests
Drill on Windows PowerShell 5.1 (real PostgreSQL 17 and 7-Zip)
Stage 0 rehearsal on Windows PowerShell 5.1 (real PostgreSQL 17 and 7-Zip)
Drill the backup script (pwsh, real PostgreSQL and 7-Zip)
PostgreSQL 17 TLS rehearsal
Windows tests (Node 26)
Admin to public, against a real database
Administrator, Super Admin and public, in a browser
Inbox screenshots (390 px and desktop)
Visitor register screenshots (390 px and desktop)
390 px layout and touch targets
Vercel
```

Do **not** require `Supabase Preview`: it reports `skipped` on this head, and a required check that
never reports blocks every merge. `Vercel Preview Comments` is optional. Several of the names above
appear only once this branch's workflows are on `main` — they are listed because they are the checks
this release actually produces.

## 9. Remaining owner-only actions

Not doable, and not attempted, from this workspace:

1. **Update PR #22's head branch.** This session may push only its own branch; `arena/db6a8615-…`
   was therefore not touched (§10). It is a clean fast-forward:
   `git push origin arena/0047f015-overcomersembassychurchinterna:arena/db6a8615-overcomersembassychurchinterna`
2. **Create the private backup repository** (e.g. `oeci-backups`) and, if the pre-merge path is
   wanted, the private operations repository from `ops/backup-repo/` — then list the approved 40-hex
   SHA in `ops/backup-repo/approved-commits.txt`.
3. **Create a fine-grained PAT** limited to that repository, `Contents: read and write`, nothing else.
4. **Create and protect the `production-backup` environment** — required reviewer first (the
   workflow refuses without one) — then add `BACKUP_DATABASE_URL` (session pooler,
   `?sslmode=verify-full`), `BACKUP_PASSPHRASE` (≥20 chars, generated offline, also held on paper
   away from the computer; losing it makes the archives unrecoverable), `BACKUP_SSL_CA` (Supabase
   Root 2021), and `BACKUP_PUBLISH_TOKEN` (or `OECI_READ_TOKEN` for the operations copy).
5. **Finish the ruleset**: add the check names above to `OECI – Protect main`'s required status
   checks, and set `required_approving_review_count` to at least 1 (it is 0).
6. **Run Stage 0 on the owner's Windows 11 machine** and record `STAGE 0 PASSED`.
7. **Run the remote backup**: `verify-only` first, then `full`; confirm the release in the backup
   repository and the report verdict `VERIFIED`. Then a real restore drill from that archive before
   anything is called a backup.
8. **Apply the six pending migrations** (`010, 012, 013, 014, 015, 016`) in array order after
   `npm run db:release-check` says GO — including the preflight row count for `testimonies` before
   `012`. Nothing was applied here.
9. **Decide the remaining provider-dependent features**: custom domain on Vercel, media/upload
   provider limits, email delivery for the inbox, and whether the AI-assisted Academy features
   (`016`) go live with the rest. None of these can be completed from the repository.
10. **Consider adding the full `npm test` suite to CI.** No workflow runs it today: the suite is
    proven locally (826/826) and the backup suites run in CI, but the application's own 800-odd tests
    are not gated on a push. That is a one-job addition and an owner call on runner minutes.

## 10. Boundary compliance

Nothing here crossed a stated limit: PR #22 was not merged; `main` was not pushed, changed or
merged into; no production deployment, no production migration, no production backup, no production
credential was used or requested; no force-push; no additional branch or PR was created; no existing
work was overwritten or discarded (the transfer was a content-only checkout of reviewed files onto a
descendant of PR #22's head, and both prior work products — the reviewed branch and PR #22's own
commits — remain intact on the remote).
