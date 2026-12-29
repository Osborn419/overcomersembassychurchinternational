# Remote production backup — nothing runs on the owner's PC

The Dell PC does no dumping, no compression, no restoring and no comparing. A GitHub
PowerShell 5.1 run of `scripts/backup-production.ps1` remains available for the
restore-inside-a-verified-session drill, but the **production** backup is
`.github/workflows/production-backup.yml`, which runs entirely on a GitHub-hosted
runner and is destroyed when it finishes.

## What happens in one run

| Step | Where | What it proves |
|---|---|---|
| Approve the run | GitHub environment `production-backup` | No unattended production dump exists |
| Connect | Session pooler, port 5432, `sslmode=verify-full`, Supabase Root 2021 CA | TLS is verified; the transaction pooler is refused because it cannot stream a dump |
| Dump | `pg_dump -Fc -Z1 --no-owner --schema=public --lock-wait-timeout=30000` | One connection, one short lock wait |
| Encrypt and authenticate | AES-256-CBC with HMAC-SHA256 over the header and ciphertext, encryption and authentication keys derived separately from the passphrase (scrypt + HKDF), as a pipe | A plaintext dump never touches a disk, and a modified archive is refused **before** anything is restored |
| Checksum | Streaming SHA-256 of the encrypted archive | The archive that is stored is the archive that was verified, without holding it in memory |
| Restore | Throwaway PostgreSQL 17 service container | The archive is recoverable, not merely present |
| Compare | `CATALOG_SQL` on both sides | Tables, row counts, row digests, grants, policies, RLS, constraints, sequences and the migration ledger all match |
| Publish | The chosen storage adapter | The archive reaches storage you control, not an expiring CI artifact |
| Clean up | Runner deletion + `dropdb` | No temporary database, no plaintext anywhere |

The archive is **never** uploaded as a workflow artifact. Artifacts expire; a backup
that expires is not a backup. Only the verification report is attached to the run.

## Two entry points, one backup

The same `scripts/backup/remote-backup.ts` runs from two workflow files, because of a GitHub rule
rather than a preference: `workflow_dispatch` is only offered for a workflow that exists on the
**default branch**. Until PR #22 merges, `main` has no such workflow.

| Copy | Where | What it can do today | Publishes with |
|---|---|---|---|
| `.github/workflows/production-backup.yml` | this repository | dispatchable once this branch is the default branch | `BACKUP_PUBLISH_TOKEN`, a fine-grained PAT scoped to the backup repository |
| `ops/backup-repo/.github/workflows/production-backup.yml` | the private operations repository, on its default branch | usable now: it checks this repository out at a commit listed in `ops/backup-repo/approved-commits.txt` | `github.token`, because the releases live in that repository |

The operations copy exists so that a reviewed commit can be backed up before the merge, and so that
an arbitrary push cannot become production backup code: only an approved SHA runs with production
secrets available (`src/lib/backup/ops-repository.ts`). Whichever copy you dispatch, the refused
conditions are the same, and `src/lib/backup/workflow.test.ts` asserts both files: manual dispatch
only, protected environment, typed confirmation, serialised and bounded runs, no archive in
artifacts, only the implemented adapter offered, and no write permission at workflow level.

Both copies provide the restore target themselves. `remote-backup.ts` restores into
`127.0.0.1:5432`, so each job starts a **disposable PostgreSQL 17 service container**
(`postgres:17`, `POSTGRES_HOST_AUTH_METHOD=trust`, loopback only, destroyed with the job) and puts
the PGDG PostgreSQL 17 client first on `PATH` — otherwise the runner's preinstalled 16 tools would
dump against a 17 server unnoticed. A run cannot verify anything if it has no server to restore
into, which is why that service is part of the safety envelope and not an optimisation.

## Owner-side setup — choose exactly one adapter

The workflow refuses to run until one of these exists. Pick the one whose account you
already have; none requires a purchase.

### A. Private GitHub release (default, no new provider)

1. Create a **private** repository only for backups, for example `oeci-backups`
   (private is what makes it access-restricted).
2. Create a fine-grained personal access token limited to that one repository with
   `Contents: read and write`. Nothing else.
3. In this repository: *Settings → Environments → New environment → `production-backup`*
   → add required reviewer → add secrets:
   - `BACKUP_PUBLISH_TOKEN` (the token above)
   - `BACKUP_DATABASE_URL` (session pooler URL, `?sslmode=verify-full`)
   - `BACKUP_PASSPHRASE` (see below)
   - `BACKUP_SSL_CA` (the Supabase Root 2021 certificate body)
4. Dispatch with `storage: github-release`, `target: <owner>/oeci-backups`. The target is
   **required**: it is never inferred from the repository running the workflow. Before a
   single byte is published, the script asks the API whether that repository is private
   and stops if it is not. The workflow asks the same question *before* it dumps, so a run
   aimed at a public repository costs production nothing.
5. Give the `production-backup` environment a **required reviewer** and leave it there. The
   preflight job reads `repos/<this repo>/environments/production-backup` and refuses with
   exit 2 if the environment does not exist or has no `required_reviewers` rule: an
   environment nobody has protected approves nothing. It also refuses if `target` names the
   application repository itself.

Each run creates one release tagged `backup-<timestamp>` holding the encrypted archive
and its `.sha256`. Delete old releases only after an older restore has been verified.

The archive's filename is decided once per run, from the run's start date:
`oeci-production-YYYY-MM-DD.dump.enc`, with `oeci-production-YYYY-MM-DD.dump.enc.sha256`
beside it. That one name is passed *into* the backup engine, and the manifest, the
checksum sidecar, the uploaded asset, the asset-listing check, the read-back download and
the cleanup are all derived from the path the engine returned — nothing downstream builds
a name of its own. `src/lib/backup/publication.ts` is the only module that decides what a
production archive is called, and it refuses to publish when the name it was given and the
file on disk disagree.

A run reports success only after the archive has been downloaded again and re-digested. If
the upload, the asset listing, the size, the digest or the checksum sidecar disagrees, the
run fails, and a release it created but could not populate is deleted again rather than
left behind looking like a backup. A release whose assets include something the run did
not upload is never deleted; the log says so instead.

### Not offered yet: S3 and SFTP

The workflow's storage input offers **only `github-release`**. S3 and SFTP have the
beginnings of a code path but no end-to-end authentication and no post-upload
verification, and an adapter that half-works is worse than one that is absent: the
script refuses them with a message rather than pretending. When they are completed —
signed upload, server-side encryption confirmed, and a read-back comparison — they can
be offered again.

### B. S3-compatible bucket (not implemented end to end)

A bucket with versioning and default SSE, an access key restricted to
`s3:PutObject`, `s3:ListBucket` on one prefix. Secrets: `BACKUP_AWS_ACCESS_KEY_ID`,
`BACKUP_AWS_SECRET_ACCESS_KEY`, `BACKUP_AWS_REGION`. Dispatch with `storage: s3`,
`target: s3://<bucket>/oeci`.

### C. SFTP/SSH host (not implemented end to end)

A host you already pay for, an SSH key with write access to one directory, and host-key
pinning (`StrictHostKeyChecking=yes` is on; the host key must already be known to the
runner, so prefer A or B unless you have this ready).

The publishing token is a fine-grained PAT with `Contents: read and write` on the
backup repository **only** — nothing else, no other repository, no organisation scope.

**No adapter is configured today.** Until one is, the workflow stops at preflight and
says which secret is missing. That is deliberate: a backup that cannot reach permanent
storage is not a backup.

## The passphrase

- At least 20 characters, generated by you (`openssl rand -base64 32`), stored in your
  password manager **and** on paper in a sealed envelope kept away from the computer.
- It is not in the repository, not in the workflow, not in the archive's storage
  location, and not in the report. The report says so in as many words.
- Losing it means the archives are unrecoverable. There is no recovery path, by design.
- Changing it: keep the old one until every archive encrypted with it has expired.

## Load on production

Three short-lived connections, one at a time (probe, dump, catalog), a 30-second lock
wait so a long transaction cannot stall the site, and no `INSERT`/`UPDATE`/`DELETE`
anywhere. Run it monthly, outside service hours (Sunday evening after the second
service is the quietest window this church has).

## Running it

1. *Actions → Production backup (remote, encrypted, verified) → Run workflow*.
2. Type `backup production` into **confirm**. The job is conditional on that exact string;
   the workflow refuses with exit 2 without it, in addition to the environment approval.
3. First run `mode: verify-only` — it checks the connection, the certificate and the
   environment without dumping anything.
4. Then `mode: full`, with the storage adapter and target.
5. Approve the run when the `production-backup` environment asks.
6. Read the report in the run summary: `VERIFIED` or `FAILED` with the differences
   listed. On `FAILED`, nothing is published to storage. Only the log is attached to the
   run (`backup.log`); the job then checks that no archive, certificate, manifest or
   plaintext dump survived it.

**Status of this workflow.** The script, the engine and both workflow copies are in the
repository and their envelope is asserted by `src/lib/backup/workflow.test.ts`. It has never
run against production: no backup repository, token or passphrase exists yet, so the first
dispatch stops at the preflight that names the missing owner configuration. That refusal is
the intended behaviour, not a failure — see the next line.

### The refusal gates, and how they were checked

The workflow cannot be dispatched from a branch that is not the default branch — GitHub only
offers `workflow_dispatch` for a workflow that exists on the default branch, which is the same
limitation that makes the operations repository necessary. So the gates were checked by
**executing the step bodies taken out of the YAML** with a stubbed `gh`, on 2026-12-27. Sixteen
cases, sixteen as specified; every refusal exits **2**, the preflight code, and nothing in these
steps opens a database connection:

| Situation | Expected | Result |
| --- | --- | --- |
| `confirm` not exactly `backup production` | exit 2 | exit 2 |
| `confirm` typed correctly | proceed | proceed |
| `target` empty | exit 2 | exit 2 |
| `target` not shaped like `owner/repo` | exit 2 | exit 2 |
| `target` names the application repository itself | exit 2 | exit 2 |
| `target` names a separate repository | proceed | proceed |
| `production-backup` environment does not exist | exit 2 | exit 2 |
| environment exists with no required reviewer | exit 2 | exit 2 |
| environment exists with a required reviewer | proceed | proceed |
| none of the four mandatory secrets set | exit 2 | exit 2 |
| `BACKUP_PASSPHRASE` shorter than 20 characters | exit 2 | exit 2 |
| all four secrets present and the passphrase long enough | proceed | proceed |
| destination reports `private: false` | exit 2 | exit 2 |
| destination metadata unreadable (API failure) | exit 2 | exit 2 |
| destination metadata is not JSON | exit 2 | exit 2 |
| destination reports `private: true` | proceed | proceed |

The last three are the point of the gate: an unreadable destination is treated as **not
approved**, never as probably fine. The same privacy question is asked again by
`scripts/backup/remote-backup.ts` before it uploads, and it verifies the bytes again after
upload by downloading the asset and comparing SHA-256 and size.

Exit codes from the script: **2** = preflight refusal (nothing was read), **1** =
failure at any later step (nothing is published unless the verdict was `verified`).

## Benchmarks

Every run records its own numbers in the manifest and the report — dump seconds,
restore seconds, compare seconds, CPU seconds and peak memory — so the owner never
needs a stopwatch. Typical shape for a database of this size (a few MB): dump under a
minute, restore under a minute, comparison a few seconds, peak memory well under 200 MB
on the runner. If a run ever takes longer than the 60-minute job limit, the job is
cancelled and nothing is published.
