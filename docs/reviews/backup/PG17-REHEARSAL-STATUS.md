# PostgreSQL 17 rehearsal — status

| | |
|---|---|
| Branch | `arena/db6a8615-overcomersembassychurchinterna` (PR #22, open, unmerged) |
| Milestone | 4 green — PostgreSQL 17 TLS rehearsal passed on a real server |
| State | **Rehearsal and ACL variants passed on a real PostgreSQL 17 server.** Integration evidence below. |

## Status

- **Standard PostgreSQL 17 rehearsal: PASSED.**
  https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/51930441663
- **Public-schema ACL variants: PASSED** (ownership-tracked role cleanup; the variant unit
  tests also run in CI now).
  https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/51950541351
  https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/51933363975
- **Role cleanup is ownership-tracked:** each variant run creates a uniquely named
  `oeci_variant_<run-id>` role, refuses to proceed if that name already exists, records
  ownership of each database only after that database's own `CREATE DATABASE` returned 0
  (both generated names are first checked against `pg_database` and the run fails closed if
  either exists), ownership of the role only after its own `CREATE ROLE` returned 0 (a role appearing between the
  existence check and the create therefore makes the create fail and is never dropped), and
  drops it only when both
  temporary databases are confirmed gone. A surviving database keeps the role, and any
  cleanup failure is reported alongside the original failure in an `AggregateError`.
- **Destination schema identity: asserted by `pg_namespace.oid`**, so a restored database that
  fails to keep the destination's own `public` schema object is caught even when owner,
  comment and ACL happen to match.
- **Full repository suite: RUN — 612 tests, 612 pass, 0 fail**
  (`node --test --test-concurrency=1 "src/**/*.test.ts"`).

Both workflow runs used a genuine `postgres:17` server with TLS proven through
`pg_stat_ssl`, PostgreSQL 17 clients verified before the job, an authenticated encrypted
dump, a decrypted-stream TOC listing, a restore, and a catalog comparison with zero
differences.

Everything below this section that describes a failure, a blocker or an unexecuted run is a
**superseded historical record**, kept because it documents what the runs actually found.

## Milestone 1 — catalog comparison (this commit)

`src/lib/backup/catalog-sql.ts` is now the single query both databases are measured with.
`compareCatalogs` compares, and reports by category:

- tables, owners, RLS enabled and forced state;
- columns: type, nullability, default, identity and generated attributes;
- constraints: definition and validation state;
- indexes: complete definitions;
- table grants, sequence grants, the `public` schema owner;
- policies: name, command, roles, `USING` and `WITH CHECK` expressions;
- sequences: type, start, increment, bounds, cache, cycle and current `last_value`;
- migration ledger, per-table row counts and deterministic content digests.

No comparison was weakened to make anything pass, and no row contents are selected.

**Tests:** 56 backup tests pass (`node --test src/lib/backup/*.test.ts`), `tsc --noEmit`
clean. New tests assert that a change in each category is detected, that a `WITH CHECK`
change is caught while `USING` is identical, and that identical catalogs compare equal.
The full repository suite was **not** re-run in this milestone.

## Milestone 1.1 — two gaps closed (commit `HEAD`)

- **Schema privileges.** Only the `public` owner was compared. The catalog now records
  the schema ACL through `aclexplode`: grantee (`PUBLIC` when the grantee is 0), `USAGE`
  and `CREATE`, and the grant-option marker, alongside the owner.
- **Sequence state.** `last_value` was compared; `is_called` was not. It is now read from
  the sequence itself (`pg_sequences` does not expose it) and compared, so a sequence
  whose next `nextval` would return a different number is detected even when
  `last_value` matches.
- **Grant options.** Table grants carry `!` when granted `WITH GRANT OPTION` (from
  `information_schema.role_table_grants.is_grantable`), and sequence and schema grants do
  the same through `aclexplode.is_grantable`. Before this, a restore that kept the
  privilege but dropped the ability to re-grant it looked identical.

**Tests:** 58 backup tests pass (`node --test src/lib/backup/*.test.ts`), `tsc --noEmit`
clean. New cases: `is_called` differs while `last_value` matches (exactly one
difference, in `sequences`); a table grant option; a schema `USAGE`/`CREATE` change; a
`PUBLIC` sequence grant. The full repository suite was **not** run in this milestone.

## Milestone 2A — shared engine (this commit)

`src/lib/backup/engine.ts` is import-safe: no top-level `main()`, no connection on import,
no production URL selection, no publication logic. It exports the operations the
production entry point and the future PG 17 harness must share:

- `runCommand` — a child process whose failure is a value, never an unhandled rejection;
- `sha256OfFile` — streaming digest, never the whole file in memory;
- `collectCatalog` — the catalog both sides are measured with;
- `dumpAndEncrypt` — `pg_dump` streamed straight into `encryptArchive`, with the child
  killed, the exit code checked, and a partial archive deleted on failure;
- `authenticateAndRestore` — authenticate before touching the database, reset the
  throwaway `public` schema, prepare the Supabase roles, validate every attribute through
  the loopback-guarded `pg_authid` query, then `pg_restore --exit-on-error`;
- `runRoundTrip` — dump → encrypt → authenticate → restore → compare, returning the
  archive digest, timings, the differences and what was compared.

`scripts/backup/remote-backup.ts` now imports `runCommand`, `sha256OfFile` and
`collectCatalog` from the engine instead of defining them locally, and keeps every
production guard (`assertOeciProject`, `assertProductionUrl`, verified TLS with the
bundled CA, the ledger identity check, private-destination validation and read-back
publication) in its own preflight before any engine call.

**Tests:** 58 backup tests pass; `tsc --noEmit` clean. Two assertions moved to the engine
where the behaviour now lives (the streaming digest; authentication preceding restore).

**Not done in 2A:** `main()` in the CLI still performs the dump/restore steps inline
rather than calling `runRoundTrip`, because rewiring it needs a verified run to be safe.
That is the first task of 2B, together with the harness that will call the engine directly.

## Milestone 2B — the production CLI runs the shared engine

`scripts/backup/remote-backup.ts` no longer carries its own dump/encrypt/restore/catalog
pipeline. After its production preflight (project identity, `verify-full` URL, bundled CA,
ledger identity) it creates the disposable restore database and calls
`runRoundTrip({ sourceUrl, sourceEnv, restoreUrl, localEnv, database, workDir, passphrase })`,
then builds the report from the returned archive digest, timings, catalog counts and
differences. Publication and read-back verification stay in the CLI, and run only inside
the `verified` branch. A failed round trip runs `cleanUp()` and exits non-zero.

`src/lib/backup/engine.test.ts` executes the engine's actual functions against temporary
fixtures and fake executables: `runCommand` success and non-zero exit; `sha256OfFile`;
a failing `pg_dump` that deletes its partial archive; an invalid archive rejected before
any restore command; a non-loopback restore URL refused; a failing `pg_restore` that
throws instead of reporting success.

**Tests:** 64 backup tests pass (58 + 6 engine), `tsc --noEmit` clean. **These are not a
PostgreSQL 17 round trip and are not presented as one.**

## Milestone 2B.1 — three corrections

1. **Loopback guard actually reached.** The old test used a corrupt archive, so
   authentication failed first and the guard was never exercised. It now builds a valid
   archive and passes a non-loopback restore URL; the rejection is
   "only a loopback restore database is allowed", which can only come from the guard.
2. **`pg_restore` failure proven.** The old test left a fake executable named `fake-tool`
   while the engine runs `psql`. The new test puts `psql` and `pg_restore` in a temporary
   bin directory: the fake `psql` returns the three Supabase roles with correct
   attributes, and the fake `pg_restore` writes a marker file and exits 3. The assertion
   checks the marker exists — proof it executed — and that the error is the exit-3 error.
3. **Stream errors and byte accounting.** The restore now uses `pipeline(stream,
   restore.stdin)`, which propagates source and sink errors including EPIPE, kills the
   child and awaits its exit. `authenticateAndRestore` returns
   `ciphertextBytes` from the verified archive framing, `runRoundTrip` carries it, and the
   production CLI passes that to `publish()` instead of the total archive size. A test
   asserts the archive is exactly 72 bytes larger than its ciphertext (magic 8 + salt 16 +
   iv 16 + tag 32).

**Tests:** 65 backup tests pass (7 engine), `tsc --noEmit` clean. Not a PostgreSQL 17
round trip.

## Milestone 2C — the rehearsal harness exists, but has never run

`scripts/backup/postgres17-rehearsal.ts` (`npm run db:rehearsal:pg17`) is import-safe: no
connection and no work on import, and `main()` only runs when the file is executed.

**What it enforces.** The admin connection must be given explicitly as
`OECI_REHEARSAL_ADMIN_URL` with `OECI_REHEARSAL_CA_PEM`; there is no fallback to
`DATABASE_URL`, `POSTGRES_URL`, `.env` or any application setting. Host must be exactly
`127.0.0.1`, port `5432`, user `postgres`, database `postgres`, no password, no
`sslmode=disable|allow|prefer`, and no Supabase, pooler, OECI, AWS, Azure, Neon or Render
marker in the URL. Server major version, `pg_dump` and `pg_restore` must all report 17.
TLS is proven through `SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()`, not
assumed from a successful connection.

**Databases.** `oeci_src_<run-id>` and `oeci_verify_<run-id>`, where the run id is
lowercased, stripped to `[a-z0-9]` and truncated, then re-validated. Every identifier is
quoted through `quoteIdentifier`, which refuses anything outside `[a-z][a-z0-9_]{0,62}`.

**Baseline.** The nine migrations are selected from the real `MIGRATIONS` export in
`src/lib/db/schema.ts` — never copied — in canonical order: 002_core, 003_engagement,
004_addenda, 005_content_integrity, 006_prayer_privacy, 007_owner_recovery, 008_event_media,
009_media_upload_sessions, 011_programme_confirmation. 010, 012, 013 and 014 must still
exist in the schema (so the pending set stays real) and must not appear in the baseline.

**Then:** the real `npm run db:release-check` runs in an isolated child environment
(`DB_DRIVER=postgres`, `DATABASE_URL` pointing only at the synthetic source, `DB_SSL_CA`
and `PGSSLROOTCERT` set), and `runRoundTrip()` is called directly from
`src/lib/backup/engine.ts` with the two generated URLs, the verified TLS environments, the
verification database name, a unique temp work directory and a random test passphrase.
Zero differences is required. Archive bytes and authenticated ciphertext bytes are
reported as separate fields. Cleanup is `try/finally` and drops only names this run
created.

**Tests:** 7 harness guard tests pass. They cover loopback/hosted/pooler/password/port
refusal, a missing URL or CA, server and client version refusal, the exact nine-migration
selection and order, ledger and release-check assertions, identifier safety and quoting.
`tsc --noEmit` clean, 65 engine tests still pass.

**Not done in 2C:** no role creation, default privileges, seeding of the pre-010
`contact_messages` / pre-012 `testimonies` fixtures, or `runRoundTrip` execution path is
wired into `main()` yet — the harness currently creates databases, applies the baseline,
runs the release check and the round trip; role preparation, grants and seed data are
still to be added. And it has never been executed against a PostgreSQL 17 server.

### 2C increment — release-check TLS and child environment corrected

`DATABASE_URL` for the release check is now built by `nodeDatabaseUrl()` with **no SSL
query parameters**, because `databaseTlsConfig()` in `src/lib/env.ts` rejects them — the
Node driver owns TLS. The CA travels in `DB_SSL_CA`, `DB_SSL_NO_VERIFY` is set to
`false`, and libpq tools keep `PGSSLMODE=verify-full` with `PGSSLROOTCERT`.

`releaseCheckEnvironment()` builds a deliberate child environment holding only
`PATH`, `HOME`, `TMPDIR`, `LANG`, `LC_ALL`, `CI` and `npm_config_cache`, plus the synthetic
settings. `POSTGRES_URL`, any inherited `DATABASE_URL` and unrelated production connection
variables cannot reach the release check. `run()` gained an `inherit` flag for this.

Still outstanding for 2C: role creation and reconciliation, schema/default privileges,
the `schema_migrations` ledger with per-migration atomicity, and the pre-010/pre-012
fixtures with their column assertions.

### 2C A+B — roles and Supabase-style privileges

`planRoles()` reads `pg_authid` for the three roles and decides per role: absent → create;
present with **exactly** the required attributes → reuse, untouched; present with any
difference → fail closed naming the offending attribute (`rolsuper`, `rolcanlogin`,
`rolinherit`, `rolcreatedb`, `rolcreaterole`, `rolreplication`, `rolbypassrls`, password).
`createRoleSql()` emits `NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE
NOREPLICATION` with `BYPASSRLS` only for `service_role` and never a password.
`ownedRoles()` returns **only** the roles this run created, so cleanup can never drop a
pre-existing role.

`privilegeStatements(owner)` grants `USAGE, CREATE` on `public` plus table and sequence
privileges to `anon`, `authenticated` and `service_role`, and sets matching
`ALTER DEFAULT PRIVILEGES FOR ROLE <owner>` for tables and sequences, so objects created by
the migrations inherit them. No `REVOKE` appears: the broad pre-014 exposure is preserved
and migration 014 is not applied.

**Tests:** 12 harness tests pass (7 previous + 5 new). Not a PostgreSQL 17 run.

### 2C-C — real migration ledger, atomic per migration

`LEDGER_DDL` creates `public.schema_migrations` (name text PRIMARY KEY, applied_at
timestamptz NOT NULL DEFAULT now()) outside any migration transaction, matching the real
runner. `migrationCommand()` builds one psql command per migration containing the complete
imported SQL batch plus its ledger `INSERT`, executed with `-1` (single transaction), so the
schema change and the ledger row commit together or not at all. It refuses pending
migrations (010/012/013/014), anything outside the baseline, and any second application.
Each failure stops the sequence and reports the migration name.

After the nine, the harness reads `SELECT name FROM public.schema_migrations` from the
synthetic source and passes those real rows to `assertLedger()`; the report carries what
the database returned, not the constant. `parseReleaseCheck()` reads the actual
`npm run db:release-check` output, requires a recorded count of 9, extracts the pending
list and calls `assertReleaseCheck()` with it; unparseable output is a failure.

**Tests:** 18 harness tests pass. They prove command construction and parsing, **not** a
real PostgreSQL transaction rollback — that needs a server.

### 2C-C.1 — parser matches the real release-check output

`scripts/db-release-check.ts` prints `ledger:   9 migration(s) recorded` and an inline
`pending:  010_message_delivery, 012_church_operations, 013_pastor_biography,
014_client_role_lockdown`. The parser was built for a different format and, worse, filtered
parsed names against the expected list — an unexpected migration would have disappeared.

`parseReleaseCheck()` now reads the real `ledger:` line and requires exactly 9, reads the
inline `pending:` line and splits it on commas, and **keeps every name** so an unexpected
one reaches `assertReleaseCheck()` and fails. It refuses a missing ledger line, a missing or
`none` pending line, malformed names (anything outside `NNN_name`), and duplicates. The full
output is still carried in the report.

**Tests:** 20 harness tests pass, including the exact real output format, 8 and 10 recorded,
missing ledger, missing pending, `none`, an unexpected `015_example`, a duplicate, and a
malformed name. `tsc --noEmit` clean, 65 engine tests still pass.

### 2C-D+H — fixtures, shape assertions, fail-closed cleanup

**Fixtures.** `fixtureStatements()` inserts one `contact_messages` row using only baseline
columns (`id, full_name, email, subject, message` — deliberately not `reference`, `category`
or `assigned_to`) from `Synthetic Rehearsal Sender <rehearsal@example.invalid>`, and one
`testimonies` row (`id, member_name, title, body, consent_given, is_published`, with
`is_published = false` and no `author_name` or `status`). Both use fixed UUIDs.

**Live assertions.** The harness queries `information_schema.columns` in the synthetic source,
requires both tables to exist (a missing table is never treated as an absent column), and
refuses if `contact_messages` has `reference`/`category`/`assigned_to` or `testimonies` has
`author_name`/`status`. It then reads each fixture back and requires exactly one row with the
expected id.

**Cleanup.** `RunResources` records a database or role only after its `CREATE` succeeds, and
`cleanupResources()` drops databases first, then roles only when both databases are confirmed
gone, then this run's directory. A failed drop is an error, not a warning; a failure keeps the
roles in place rather than orphaning them. `cleanupFailure()` raises an `AggregateError` that
preserves the original failure plus every cleanup error, so no success report can be printed
after a cleanup failure. `tempWorkDir()` now refuses an existing directory instead of reusing
one that cleanup would later delete.

**Tests:** 29 harness tests pass. They prove the rules and ordering, not real PostgreSQL
cleanup behaviour, which needs a server.

### 2C-D+H.1 — execution order corrected

The harness inserted the `contact_messages` and `testimonies` fixtures **before** applying
the nine migrations, but both tables are created by those migrations, so a fresh synthetic
database could never have accepted the inserts. The order is now: preflight → exclusive temp
directory → databases → roles (each tracked as soon as its CREATE succeeds) → grants and
default privileges → `schema_migrations` → the nine migrations, each atomic → **read and
verify the real ledger** → fixture inserts → fixture row verification → table-existence
check → absent-column check → `db:release-check` → `runRoundTrip` → cleanup.

The table query's exit code is checked and its parsed output is passed to
`assertTablesPresent()`; the previous `void tables` discard is gone. The directory, CA and
environment setup moved inside the protected lifecycle, with ownership recorded immediately
after creation. `main()` now captures the primary error, always runs cleanup, rethrows the
original failure unchanged when cleanup succeeds, and raises `cleanupFailure(cleanup,
primary)` — an `AggregateError` keeping both — when it does not. Drops use
`ON_ERROR_STOP=1` and are confirmed absent by a follow-up query.

**Tests:** 30 harness tests pass, including an order test. **Caveat:** that order test
inspects the orchestration source rather than executing it against a server, so it proves
sequence, not PostgreSQL behaviour.

## Milestone 3 — the workflow exists; it has not run yet

`.github/workflows/remote-backup-postgres17.yml` starts the official `postgres:17` image
with `ssl=on`, using a certificate generated inside that run (`subjectAltName=
IP:127.0.0.1,DNS:localhost`, one-day validity) mounted read-only into the container. Its
PEM is exported to `OECI_REHEARSAL_CA_PEM`; the admin URL is
`postgresql://postgres@127.0.0.1:5432/postgres` with no password. The port is published as
`127.0.0.1:5432:5432`, so it is not reachable from outside the runner.

PostgreSQL 17 client tools are installed from the PGDG repository, and the harness itself
re-confirms that server, `pg_dump` and `pg_restore` are all major 17 and that
`pg_stat_ssl` reports the session as encrypted — the workflow does not merely assert it.

The job installs dependencies, runs the harness tests, the backup engine tests and
`npm run typecheck`, then `npm run db:rehearsal:pg17`. Permissions are `contents: read`,
the timeout is 30 minutes, and the container and certificate are removed in
`if: always()` steps. Triggers: `workflow_dispatch`, `push` to this branch, and
`pull_request` with path filters covering the harness, the backup library, the schema,
the migration runner, `env.ts` and the release-check script.

### Workflow runs so far

The workflow does run, and it has already reached PostgreSQL 17 with real TLS. Runs are on
PR #22's branch; the latest failed run is
https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/51928142098

Defects the runs found, all fixed:

1. the certificate was unreadable by the container's postgres user, so the server refused
   to start (chowned to uid 999, key 0600);
2. the harness tests ran under Node 20, which has no `--experimental-strip-types`
   (node-version 22, and the loader flags the repository already uses);
3. a rehearsal failure produced no annotation because it went to stderr;
4. `pg_restore` failed with "schema public already exists" — the engine recreated the schema
   the archive creates itself, so the reset now only drops;
5. the catalog reader assumed one clean line of JSON, which psql did not produce;
6. `--no-owner` rewrote ownership, which the comparison correctly rejected, so dump and
   restore now preserve it.

**Current state: still failing.** After a successful dump, authentication, restore and
catalog collection, the comparison reports exactly one difference:

    source    public:pg_database_owner:PUBLIC=USAGE,anon=CREATE,anon=USAGE,...
    restored  public:pg_database_owner:anon=CREATE,anon=USAGE,...

The source `public` schema carries a `PUBLIC=USAGE` ACL entry that the restored database
does not. This is a real fidelity question about schema ACLs rather than a test artefact,
and it is the next thing to investigate — the comparison was deliberately left strict.

### Milestone 4.1/4.2 — passed

**Run: https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/51930441663 — every step succeeded.**

The last defect was that `authenticateAndRestore` still passed the *ciphertext* path to
`pg_restore -l`; the `listArchiveToc` helper written for that purpose was never reached.
The listing now runs against the decrypted stream on stdin and only the archive's
`SCHEMA - public` definition entry is filtered from the TOC, so the destination keeps its
standard public schema while owner, comment and ACL entries still apply.

That run exercised, on the runner: PostgreSQL 17 server and 17 client tools verified before
the rehearsal, TLS proven through `pg_stat_ssl`, generated per-run certificate, harness and
engine tests, typecheck, the nine-migration baseline with ledger verification, both
fixtures and their shape assertions, the real `db:release-check` with nine recorded and four
pending, an authenticated encrypted dump, decrypted-stream TOC listing, restore, and a
catalog comparison with **zero differences** — followed by cleanup of the databases, the
roles it created, the temporary directory and the container.

### Milestone 4.1 — the public-schema ACL, and where it stood

Diagnosis: the reset dropped `public` and recreated it empty, so the destination lost the
standard ACL initdb gives the schema (`pg_database_owner` owner, `USAGE` to `PUBLIC`). The
archive's own `CREATE SCHEMA public` then built a schema with no `PUBLIC` entry, and the
comparison correctly refused it.

Correction under way: the reset now empties the schema instead of destroying it, and the
restore is meant to skip only the archive's `SCHEMA - public` definition through a filtered
TOC list, leaving ACL, owner and comment entries in place. `filterToc()` is unit-tested.

**Blocked:** `pg_restore -l` rejects the decrypted custom archive when it arrives on stdin
("input file does not appear to be a valid archive"), so the TOC cannot yet be read from the
ciphertext-only pipeline. Two constraints collide — a plaintext dump must never touch the
disk, and the TOC listing appears to need a seekable input. The next step is to resolve
that, most likely by validating whether `pg_restore` can list from a non-seekable stream in
17 and, if not, choosing a restore strategy that needs no TOC filtering while still
preserving the destination's standard schema ACL.

Latest failing run:
https://github.com/Osborn419/overcomersembassychurchinternational/actions/runs/51929700729

So: the workflow executes PostgreSQL 17 with verified TLS and reaches the restore, but **no
run has passed**. The rehearsal is not complete.

## Remaining work

2B (done). `scripts/backup/postgres17-rehearsal.ts` — disposable `oeci_src_<run-id>` /
   `oeci_verify_<run-id>` databases, loopback-only guards, nine-migration synthetic
   baseline (002–009, 011), pre-010 `contact_messages`, pre-012 `testimonies`.
3. `.github/workflows/remote-backup-postgres17.yml` — `postgres:17` service with TLS,
   client 17, version assertions, `contents: read`, no secrets or archive artifacts.
4. Run the workflow, `db:release-check` and the full round trip; fix and rerun until green.

**No PostgreSQL 17 integration testing has happened.** The catalog query has not been
executed against a real PostgreSQL 17 server; the comparison logic is tested against
constructed catalogs only.

**Blocker:** none external. Session capacity ended before milestones 2–4; nothing about
them is claimed as done.

## Milestone 4.3 — ACL variants

`scripts/backup/postgres17-acl-variants.ts` drives the real engine against PostgreSQL 17 for
five public-schema states and compares the catalog of the source with the catalog of the
restored database: standard ACL, `REVOKE USAGE … FROM PUBLIC`, a non-default owner, a schema
comment, and explicit grants and revokes. It also checks that the destination's own `public`
schema survived the restore. Nothing is normalised and no compensating grant is issued.

Two real defects it found, both fixed:

1. `pg_restore -l` stops reading once it has the TOC, so the decrypting pipeline reports
   EPIPE even on success; the exit status now decides, and an empty listing is still an
   error.
2. pg_dump carries the schema owner *inside* the `SCHEMA` entry that the restore skips, so a
   non-default owner was silently lost. The owner is now read from the archive's own TOC line
   and re-applied.

The temporary TOC file is written 0600 and removed in a `finally` that covers a failed
spawn, a failed second authentication, a failed pipeline, a non-zero restore and success.
