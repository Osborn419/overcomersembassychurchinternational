# OECI operations — production backup

A private repository that exists so a production backup can run **before** the
application's pull request is merged, and so the encrypted archives have a permanent,
access-restricted home that is not the public application repository.

GitHub will only manually dispatch a workflow that exists on a repository's **default
branch**. The application's backup workflow lives on `arena/…` inside PR #22, so it cannot
be dispatched yet. This repository's default branch holds the approved copy.

## What is here

| Path | Purpose |
|---|---|
| `.github/workflows/production-backup.yml` | Manual backup: guard → approved commit → dump → encrypt-then-MAC → authenticate → restore → compare → publish → read-back |
| `.github/workflows/security-evidence.yml` | Manual, read-only production security snapshot (never in the public repository) |
| `approved-commits.txt` | The only application commits allowed to execute with production secrets |

## Setup (owner actions, one time)

1. Create a **private** repository `oeci-backups` and push this directory as its default
   branch (`main`).
2. *Settings → Environments → New environment → `production-backup`*:
   - **Required reviewers**: yourself (this is what makes every run a human decision).
   - Secrets: `BACKUP_DATABASE_URL` (session pooler, `?sslmode=verify-full`),
     `BACKUP_PASSPHRASE` (≥20 chars, kept in a password manager and on paper),
     `BACKUP_SSL_CA` (Supabase Root 2021 certificate body),
     `OECI_READ_TOKEN` (**fine-grained, read-only `Contents` on
     `Osborn419/overcomersembassychurchinternational` only**).
3. Nothing else: `GH_TOKEN` is the job's own `github.token`, scoped to this repository,
   which is also where releases are created. No personal access token with write access
   is needed for publishing.
4. Add the reviewed application commit to `approved-commits.txt` (full 40-character SHA,
   the commit whose CI is green).
5. Dispatch `OECI production backup` with `mode: verify-only` first — it checks the
   connection, the project identity, the ledger and the TLS certificate without dumping
   anything, and needs **no** storage destination.
6. Then `mode: full`. Approve the environment prompt when GitHub asks.

## The rules the workflow enforces

- Manual dispatch only; a typed `backup production` confirmation.
- The application is checked out at `inputs.commit`, which must be listed in
  `approved-commits.txt`; `git rev-parse HEAD` is compared with it afterwards. Branches,
  tags and short SHAs are refused.
- The dump is refused unless the connection is the session pooler on 5432, the pooler
  user is `postgres.afgjvlxvcxezjbodyumo`, the database is `postgres`, TLS is
  `verify-full` against the bundled CA, and the migration ledger is recognised.
- The temporary restore database is prepared with `anon`, `authenticated` and
  `service_role` first, so grants and policies restore instead of silently failing.
  `--no-acl` is never used.
- Publishing happens only after the archive authenticates, the restore matches
  production, and the destination is confirmed private. The asset is then downloaded
  again, re-hashed and compared, and the checksum asset must agree.
- Only the report is attached as an artifact; the archive never is.

## Evidence retention

Security snapshots are attached to private runs with 90-day retention; keep a copy of
each `before`/`after` pair with the incident record, because the artifact expires and the
incident does not. Backup releases are kept indefinitely — delete an old release only
after a newer restore has been verified.

## Historical access

These workflows do not and cannot tell you whether someone read production data before
the exposure was closed. That question belongs to the API gateway logs, and where the logs
no longer cover the window the answer is **unknown**, not "no access".
