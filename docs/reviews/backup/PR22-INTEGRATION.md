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
2. ~~**Stage 0 script still uses a .NET stdin pipe into `pg_restore`**~~ — **resolved in the
   integration commit on PR #22**, see "Stage 0 closed" below.
3. ~~**Hand-run Stage 3 block in `docs/OPERATIONS.md`** still uses the .NET pipe~~ — **resolved**:
   the block now decrypts to an owner-only file, checks `PGDMP` and restores from the file.
4. **Not verified:** cleanup after an interrupted run (Ctrl-C) on Windows; ACL behaviour for a
   non-administrator account on a real Windows machine; secure erase of the dump on any medium.
5. **Preflight items unchanged:** verified off-machine production backup with independent storage
   sign-off; `main` branch protection; Git-to-production deploy control (Vercel production deploys
   from `main`). No production backup or migration was run.
6. **Local stash:** `stash@{0}` on the local repository holds the working tree that existed before
   the branch was fast-forwarded. It is kept for the owner to inspect and may be dropped.

## Stage 0 closed (the integration commit on PR #22)

Blocker 2 was the last engineering item in this record, and it was the reason the rehearsal could
not be trusted on the owner's machine: `pg_restore` refuses a stdin pipe that .NET creates on Windows
PowerShell 5.1, and the dump side of the same trick produced an archive with three bytes in front of
`PGDMP`. The production script had been changed to a shell pipeline and a dump file; Stage 0 had
only received the `-bso0` correction.

What changed, and how each part is held in place:

| Change | Where | Pinned by |
| --- | --- | --- |
| dump joins `pg_dump` to 7-Zip in one shell pipeline, with a flag file for a failed `pg_dump` | `scripts/backup-stage0-rehearsal.ps1` | `scripts/tests/backup-stage0-rehearsal.tests.ps1`, `src/lib/backup-modes.test.ts` |
| restore decrypts to an owner-only file, checks `PGDMP`, restores from that file, deletes it | same file | same two suites |
| `Set-OwnerOnlyFile` moved into `scripts/backup-verify.ps1` so both scripts share one rule | `scripts/backup-verify.ps1` | the suites above assert the production script carries no second copy |
| the decrypted dump is handed to the cleanup library (`-PlaintextDump`), tool logs kept only on a failed run | `scripts/backup-stage0-rehearsal.ps1` | `scripts/tests/backup-stage0-rehearsal.tests.ps1` |
| a work folder inside a git repository is refused | same file | same suite |
| Stage 0 runs for real in CI, on `windows-latest`, PS 5.1, PostgreSQL 17 and 7-Zip | `.github/workflows/backup-drill-windows.yml`, job `stage0-windows-51` | the job asserts `STAGE 0 PASSED` and that no dump, cluster, port or folder survived |
| the Stage 0 suite runs under PS 5.1 on every push | `.github/workflows/powershell-51.yml`, job `backup-stage0-tests` | the job itself |
| the hand-run Stage 3 block no longer demonstrates a .NET pipe | `docs/OPERATIONS.md` | reviewer reading, plus the note telling an operator to report any .NET stream they do find |

`src/lib/backup-modes.test.ts` had asserted the superseded design ("never uses a shell pipeline",
`HasExited` present). That assertion is what kept the old pipe alive: it read as a safety property
while it was really a compatibility bug. It now asserts the corrected contract - the rehearsal never
drives a native process itself and never builds its own shell runner - and keeps every original
safety claim: loopback only, two clusters, two ports, no credential, no Supabase, no TLS keyword, no
`exit 0` of its own.

### What running it in CI found on the first attempt

The `stage0-windows-51` job failed on its first run, which is the whole reason it was added.
`initdb` reported:

```
initdb: error: could not change permissions of directory "D:/a/_temp/oeci-stage0/source": Permission denied
```

`Start-ScratchCluster` created the data directory with `New-Item` and then handed it to `initdb`.
Given an existing directory, `initdb` cannot set it up from scratch: it only attempts to *fix* the
permissions, and on a volume whose ACLs the account may not rewrite — the GitHub Windows runner's
temp drive — that attempt fails outright. On the owner's `C:\oeci-stage0` the account owns the
parent, so the same code never showed the problem, and no CI job had ever run it. The function now
creates only the parent and lets `initdb` own the data directory, and it starts the cluster through
the bounded `Invoke-ToolToLog` runner instead of an inline `&` call, because `pg_ctl` leaves a server
running and Windows PowerShell 5.1 waits on an inherited stdout handle. Its logs go under
`tool-logs`, the directory the cleanup library already owns: anywhere else, a *successful* rehearsal
would have left the work root non-empty and been reported as a cleanup failure.

All three rules are pinned by section 4 of `scripts/tests/backup-stage0-rehearsal.tests.ps1`.

Still true from the original record: **the owner must run Stage 0 on their own Windows 11 machine.**
CI proves the procedure on GitHub's runner, not on the owner's 7-Zip build, and the interrupted-run
(Ctrl-C) case and non-administrator ACL behaviour remain unverified on real Windows - blocker 4
stands.

## The workflow the runbook describes

`docs/runbooks/remote-backup.md` describes `.github/workflows/production-backup.yml`. That file did
not exist in the application repository: the tested implementation was the copy in
`ops/backup-repo/.github/workflows/`, which is the entry point usable before PR #22 merges. Both
copies now exist and both are asserted by `src/lib/backup/workflow.test.ts`.

While adding it, one functional gap in the operations copy was found and fixed: it installed the
PostgreSQL 17 **client** and never provided a server, while `scripts/backup/remote-backup.ts`
restores into `127.0.0.1:5432`. A `full` run there could only have failed at `createdb` - no archive
would ever have been proven restorable. Both copies now start a disposable `postgres:17` service
container and put the 17 client first on `PATH`.

No production backup has been run, and none can be: the secrets, the backup repository, the
passphrase and the protected environment are owner-side configuration that does not exist yet. The
workflow is written to say exactly that and stop.

