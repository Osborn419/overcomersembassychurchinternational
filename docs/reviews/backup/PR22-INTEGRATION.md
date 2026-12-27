# PR #22 backup integration: record

Status: **release candidate for the backup scripts and drill. Not production-ready.** Production
backup, migrations, deployment and the merge of PR #22 into `main` are all still gated by the
checklist in `docs/OPERATIONS.md` and by the owner's sign-off.

## Heads at the time of this record

| Ref | Commit |
| --- | --- |
| `main` | `0f398a9` (unchanged) |
| PR #22 head, `arena/db6a8615-overcomersembassychurchinterna` | `1bb0479` (unchanged; PR #22 open, not merged) |
| Session branch, `arena/3880c366-overcomersembassychurchinterna` | the commit that adds this record, on top of `3e3b20a` |

`3e3b20a` is the code state that the CI runs below verified. The commit that adds this file
changes only documentation.

## What the backup fixes change, relative to PR #22's head `1bb0479`

Ten files. No probe, reproduction or temporary workflow is included.

* `scripts/backup-production.ps1`: drill mode; dump into 7-Zip through one shell pipeline with a
  failure flag; decryption to an owner-only dump file; `PGDMP` signature check; restore from the
  file; deletion of the file on every path; refusal of a work folder inside a git repository;
  bounded timeouts; the `clusterKept` crash fixed.
* `scripts/backup-verify.ps1`: shell-based bounded process runner (`Invoke-ShellLineToLog`),
  argument quoting that refuses shell metacharacters, and process-tree kill on timeout.
* `scripts/backup-cluster-cleanup.ps1`: `-KeepToolLogs`; `-PlaintextDump` removal on every path.
* `scripts/backup-stage0-rehearsal.ps1`: `-bso0` on 7-Zip extraction only.
* `scripts/tests/backup-cleanup.tests.ps1`: regression test for the dump removal and kept logs.
* `scripts/tests/backup-tool-runner.tests.ps1`: new; UTF-8 BOM added.
* `.github/workflows/backup-drill-windows.yml`: new; the Windows PowerShell 5.1 drill with PG17.
* `.github/workflows/backup-drill.yml`: annotation tail length.
* `.github/workflows/powershell-51.yml`: tool-runner test job.
* `docs/OPERATIONS.md`: plaintext residual risk, corrected pipeline statements, Stage 3 warning.

## What was deliberately excluded

The diagnostic branch's probe workflows and scripts (`stdin-probe`, `pg_ctl` probes), their
temporary triggers, and the diagnostic commit history. The final tree has no probe file.

## Plaintext dump: decision and remaining risk

See `docs/OPERATIONS.md`, "Residual risks", entry "Plaintext dump during the restore".
Summary: accepted for the drill, which restores synthetic data on a disposable runner. Not
secure erasure. Not protected from same-account processes, administrators, shadow copies, page
files, or cloud sync if `-WorkRoot` points into a synced folder (the script does not detect sync
folders). Real production data in the restore step needs a separate sign-off.

## Verification (CI, commit `3e3b20a`, all green)

| Run | Workflow | Result |
| --- | --- | --- |
| 52171880409 | Backup drill (Windows PowerShell 5.1), PG17 + 7-Zip | success |
| 52171880423 | Backup drill (pwsh, Ubuntu, PG16) | success |
| 52171880467 | PowerShell 5.1 compatibility (10 jobs, incl. parse, DryRun guards, cleanup, tool-runner, verify, failure paths) | success |
| 52171885661 | Remote backup rehearsal (PostgreSQL 17 TLS) | success |
| 52172031043 | Windows regression tests (Node 26) | success |
| 52172019358 | Programme publishing proof (real database, browser) | success |
| 52172022388 | Contact inbox screenshots | success |
| 52172025299 | Mobile layout check | success |
| 52172028228 | Visitor register screenshots | success |

Local: `npm ci` (existing lockfile) then `npm test`: 819 tests, 819 pass, 0 fail.

Not run, with reasons:
* `Production upload proof`: writes media to the live site. Not run, by the no-production-writes rule.
* `Production smoke test`: reads the live site. Not affected by these changes; not run.
* Vercel preview and Supabase preview checks: attached to PR #22's head, not to this branch.

## Blockers

1. **PR #22 is not updated.** Its head branch, `arena/db6a8615-overcomersembassychurchinterna`,
   is outside this session's branch. The integrated commit is ready for it (see the final report).
   Updating it needs an owner decision.
2. **Stage 0 script still uses a .NET stdin pipe into `pg_restore`**
   (`scripts/backup-stage0-rehearsal.ps1`, restore block). That is the pattern that Windows
   PowerShell 5.1 rejects. It is not covered by any CI job. Fix and drill it before the owner runs
   Stage 0 on Windows.
3. **Hand-run Stage 3 block in `docs/OPERATIONS.md`** still uses the .NET pipe. It is marked "do
   not run on Windows". Replace it with a pointer to the scripted drill.
4. **Not verified:** cleanup after an interrupted run (Ctrl-C) on Windows; ACL behaviour for a
   non-administrator account on a real Windows machine; secure erase of the dump on any medium.
5. **Preflight items unchanged:** verified off-machine production backup with independent storage
   sign-off; `main` branch protection; Git-to-production deploy control (Vercel production deploys
   from `main`). No production backup or migration was run.
6. **Local stash:** `stash@{0}` on the local repository holds the working tree that existed before
   the branch was fast-forwarded. It is kept for the owner to inspect and may be dropped.
