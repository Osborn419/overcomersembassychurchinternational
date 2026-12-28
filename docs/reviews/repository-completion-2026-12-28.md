# OECI repository completion and integration audit — 28 December 2026

This record distinguishes GitHub evidence from local validation. No production database,
migration, upload, deployment or secret was used. No pull request was merged or closed.

## Workspace and branch

- Repository: `Osborn419/overcomersembassychurchinternational`; origin is the corresponding GitHub URL.
- Session branch: `arena/3102808a-overcomersembassychurchinterna`.
- Starting HEAD: `0e281e2dd1009b44508b0c4f45e53ad9059b768f`, also the head of PR #22.
- The branch prefix requested for verification (`adb6`) does **not** exist on the remote. The
  complete remote branch list was queried; no matching branch was returned. The session-designated
  branch was retained as required. No branch was created, renamed or switched.
- At inspection, remote `main` was `0f398a96155c26b255c3d86494f53ddad7473c71`, and the session
  branch was 181 commits ahead of it. The local checkout had a single-commit history, so a local
  merge-base calculation initially failed. GitHub's compare API returned a merge base of `0f398a9`;
  this was a shallow/limited local history, **not** evidence of unrelated histories. Do not merge
  on the basis of the earlier local error. PR #22 was mergeable and CLEAN at inspection.
- The older integration record names earlier PR and branch heads. It is not current proof of the
  branch's contents; use the runs below and the actual GitHub refs instead.

## Already correct

- All nine application-repository PR workflows completed successfully for the starting SHA:
  Backup drill, Backup drill (Windows PowerShell 5.1), Contact inbox screenshots, Mobile layout
  check, PowerShell 5.1 compatibility, Programme publishing proof, Remote backup rehearsal
  (PostgreSQL 17), Visitor register screenshots, and Windows regression tests.
- Their 21 distinct job check names were verified from the Actions jobs API against the exact
  starting SHA. They were not inferred solely from workflow YAML. All 21 were `success`.
- PR #22 was MERGEABLE/CLEAN and based on `main`. Vercel and Vercel Preview Comments were also
  successful on its historical PR checks. Supabase Preview was SKIPPED, not successful.
- An active ruleset, `OECI – Protect main` (ID `30657143`), targets exactly `refs/heads/main`.
  It already has deletion protection, non-fast-forward protection, a pull-request rule and no
  bypass actors. Legacy branch-protection and Actions-policy reads returned 403 for this
  integration, so legacy settings are not assumed from the successful ruleset read.
- Typechecking, an isolated production build, and the full unit/integration suite now pass.
- Existing programme publishing, approval permissions, MFA/ownership controls, assistant
  fail-closed behavior and media authorization tests pass. Their implementation was not changed.

## Fixes made on this session branch

### Authenticated route smoke test was a false-positive gate

`npm run smoke` checked protected routes with no session, saw a login redirect, and treated any
status below 400 as healthy. Its session helper also accepted an HTTP response without actually
requiring a session cookie. A local run showed admin pages returning 307 while the script printed
“healthy”; a synthetic mock reproduced the same defect. The protected owner account must not be
used for a rendering smoke check either: MFA and forced-password-change redirects are correct
security behavior, not application failures.

`scripts/smoke.mjs` now:

- Requires an explicit loopback HTTP(S) origin without credentials before issuing a fixture session.
- Requires a successful dev-session response and an actual `oeci_session` cookie.
- Asserts HTTP 200 for rendered protected pages, never a redirect as a success.
- Verifies the expected local sign-in redirect for anonymous portal/admin requests and for a
  member attempting admin access.
- Uses the seeded Content Administrator for admin rendering, not the protected owner account.
  Sections requiring permissions this role does not have are deliberately not presented as
  successful rendering evidence.
- Leaves the separate production smoke script untouched.

This is **local development QA**, not a production check. Do not enable `ALLOW_DEV_SESSION`
outside a synthetic local environment. The local run was interrupted while compiling the larger
admin route set; no full successful end-to-end run is claimed here. Eight dedicated tests cover
the new assertions, including a regression against the real smoke entrypoint with synthetic HTTP
responses. The complete application suite passes with those tests included.

### Database-backed tests were not isolated under a shared fixture directory

The original suite passed 812 tests but failed 14 with duplicate `profiles_email_key` inserts.
Audio and chunked-upload tests shared the configured PGLITE directory while Node loaded both
files concurrently. Their test-only helper used a temporary directory only when no directory
was configured, defeating test isolation for a valid shared-directory invocation.

Both files now use distinct, temporary, isolated fixture directories, close their database
handles and clean up their files. No database schema, migration, seed behavior or production
configuration changed. Regression tests pin the isolation and cleanup contract. The complete
suite was rerun successfully **with the same shared PGLITE_DATA_DIR configuration**.

## Actual successful CI evidence

All runs below are `pull_request` runs at SHA `0e281e2dd1009b44508b0c4f45e53ad9059b768f`.
The links resolve to the run containing the exact check names.

| Run | Exact successful check names |
| --- | --- |
| [52227778059](https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/52227778059) | `390 px layout and touch targets` |
| [52227778117](https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/52227778117) | `Parse with Windows PowerShell 5.1`; `DryRun guard (-DryRun)`; `DryRun guard (-DryRun -Migrate)`; `DryRun guard (-DryRun -CreateOwner)`; `DryRun guard (-DryRun -Migrate -CreateOwner)`; `migrate-supabase.ps1 regression tests`; `backup cleanup regression tests`; `backup tool runner regression tests`; `backup verification regression tests`; `backup-production.ps1 failure paths`; `Stage 0 rehearsal regression tests` |
| [52227778089](https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/52227778089) | `Admin to public, against a real database`; `Administrator, Super Admin and public, in a browser` |
| [52227778090](https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/52227778090) | `PostgreSQL 17 TLS rehearsal` |
| [52227778157](https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/52227778157) | `Drill on Windows PowerShell 5.1 (real PostgreSQL 17 and 7-Zip)`; `Stage 0 rehearsal on Windows PowerShell 5.1 (real PostgreSQL 17 and 7-Zip)` |
| [52227778047](https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/52227778047) | `Drill the backup script (pwsh, real PostgreSQL and 7-Zip)` |
| [52227778166](https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/52227778166) | `Inbox screenshots (390 px and desktop)` |
| [52227778067](https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/52227778067) | `Visitor register screenshots (390 px and desktop)` |
| [52227778083](https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/52227778083) | `Windows tests (Node 26)` |

These are the exact job-level names, not the workflow display names. The nine workflow display
names remain as listed in “Already correct”.

Additional active workflows on the branch are dispatch/schedule/manual-only: Production smoke
test, Production upload proof, and Production backup (remote, encrypted, verified). They have no
routine PR job names and were not executed. The production upload proof writes production media;
the backup workflow touches protected backup configuration and data. Neither is a required PR
gate. GitHub also lists several temporary diagnostic workflows from older branches; they are not
present in the current application's `.github/workflows` and were not used as release evidence.
The separate operations-backup repository's workflow is not part of this application checkout's CI.

## Local validation of this branch's changes

- `npm ci --no-audit --no-fund`: passed using the committed lockfile; no dependency change.
- TypeScript typecheck: passed after the final test-isolation changes.
- Production build: passed in an isolated temporary PGlite directory with a loopback site URL.
  No production hostname, provider key or production database was used. This proves compilation,
  not production deployment health.
- Full suite, with a configured shared PGLITE_DATA_DIR and explicit test-file isolation:
  **836 tests, 836 pass, 0 fail, 0 skipped**, including the new 10 tests.
- Focused security/assistant/auth/backup checks: **165/165 passed** during smoke-gate development.
  The later complete run supersedes this partial result.
- Earlier full-suite failures (14) and incomplete local smoke attempts are not represented as
  successes. The corrected test-isolation failure is explicitly pinned by the full rerun.

## GitHub configuration and PR status

At the final inspection, the active ruleset still had **zero required checks**, a pull-request
review count of **0**, no stale-review dismissal and no required-thread resolution. It does not
currently enforce the green checks above. Legacy branch-protection reads and an attempted
ruleset update both returned **HTTP 403 Resource not accessible by integration**. No GitHub
configuration was successfully changed; no claim of completed branch protection is made.
The repository's viewerCanAdminister property was true, but it did not grant this integration
write access to rules.

Open PRs inspected, all targeting `main`, all GitHub-reported MERGEABLE/CLEAN:

- #22: `arena/db6a8615-overcomersembassychurchinterna` at `0e281e2…`, whole-platform integration.
- #27: `feature/assistant-separate-enable-flag-20261224` at `4701ed9…`, assistant enable flag.
- #29: `release/phase1b-contact-inbox-20261224` at `67667c472cee6b8b6eb4281252d2674e4bcc873a`,
  contact inbox. All three have historical green checks, not newly executed checks for the
  current session-branch edits.

Merged PRs #33 and #34 were inspected rather than recreated. PR #34 is the starting commit's
merge. No PR was merged or closed during this audit.

### Safe release-gate recommendation — not yet configured

Do **not** require all 21 path-filtered checks for every main-targeting PR. A documentation-only
PR would legitimately skip backup/browser checks and could remain permanently unmergeable.
There is currently no always-running typecheck/test/build gate in application CI. The existing
typecheck occurs inside the path-filtered PostgreSQL rehearsal, and `npm test` is not an
application workflow gate.

Recommended sequence, using the same ruleset rather than a duplicate:

1. Add an unfiltered PR workflow named `Repository quality gate`, with an always-running
   **Typecheck, tests and production build** job. Use an isolated temporary database, do not set
   production/public-deployment flags or use production credentials, and retain artifact-free
   logs. Add explicit path-independent required status checks for this job first.
2. Keep the 21 existing checks as path-specific reviewers/release evidence. For mandatory scoped
   enforcement, add unfiltered `dorny/paths-filter` decision jobs and conditional success jobs
   named with stable check names, including their prerequisites when relevant. Require those
   stable result checks rather than the conditional implementation jobs. Validate them on
   several representative PRs before enabling strict enforcement.
3. In ruleset 30657143, retain deletion/non-fast-forward/no-bypass protections; require one
   approval, dismiss stale reviews, resolve review threads, require the last pusher to obtain a
   separate approval where applicable, and enable strict up-to-date checks. Choose the merge
   policy deliberately. Requiring linear history with merge commits allowed is contradictory;
   this audit did not change that policy.
4. Apply the session-branch changes to PR #22's existing head only with the owner's permission.
   That head belongs to a different session and was not updated here. Do not create another
   competing integration PR. After its head includes these fixes, rerun its relevant gates and
   verify fresh check results before any owner-approved merge. No merge was performed here.

## Website implementation and remaining work

This session did not redesign or republish church content. The implementation and tracker already
contain the church website, member portal, academy, programme approval workflows, visitor register,
contact inbox, media library, reports and role/MFA protections. Their successful checks and tests
are separate from unconfigured external services.

Remaining external/owner blockers are **not** reasons to invent content or credentials:

- AI provider account/key, provider/model selection and cost approval; assistant remains disabled
  or fail-closed as configured until the owner enables it.
- Email provider credential for notifications/password reset; SMS gateway/credits for SMS.
- Google OAuth client and verification for Google sign-in.
- Official streaming channel details and approved publication of additional church content.
- App-store accounts if store packaging is commissioned.
- Owner verification of real Windows 7-Zip/ACL/interrupted-run behavior. CI does not prove the
  owner's local Windows installation or secure erase of plaintext dumps on arbitrary media.
- Protected off-machine production backup destination/reviewer/secrets and independent restore
  sign-off. Do not run this workflow merely to make a check green. Its preflight requires the
  `production-backup` environment to have a reviewer; the API listed no environment with a
  protection rule. Legacy environment settings could not be independently read with this token.
- The tutorial does not yet cover all new operations screens, and its external assembly pipeline
  is not reproducible from this repository. That is a documentation/media follow-up, not a blocker
  to the verified application implementation.

The earlier pre-merge report describes older commits and an older production deployment. It is
not evidence that this candidate has been deployed. No production health claim is made here.
