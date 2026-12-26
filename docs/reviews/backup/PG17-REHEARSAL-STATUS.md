# PostgreSQL 17 rehearsal — status

| | |
|---|---|
| Branch | `arena/db6a8615-overcomersembassychurchinterna` (PR #22, open, unmerged) |
| Milestone | 2A of 4 — shared backup engine extracted (import-safe) |
| State | **Incomplete.** No PostgreSQL 17 run has been executed. |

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

## Remaining work

2B. Rewire the production entry point onto `runRoundTrip`, then `scripts/backup/postgres17-rehearsal.ts` — disposable `oeci_src_<run-id>` /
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
