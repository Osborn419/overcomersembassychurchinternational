# PostgreSQL 17 rehearsal — status

| | |
|---|---|
| Branch | `arena/db6a8615-overcomersembassychurchinterna` (PR #22, open, unmerged) |
| Milestone | 1 of 4 — catalog comparison |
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

## Remaining work

2. `scripts/backup/postgres17-rehearsal.ts` — disposable `oeci_src_<run-id>` /
   `oeci_verify_<run-id>` databases, loopback-only guards, nine-migration synthetic
   baseline (002–009, 011), pre-010 `contact_messages`, pre-012 `testimonies`.
3. `.github/workflows/remote-backup-postgres17.yml` — `postgres:17` service with TLS,
   client 17, version assertions, `contents: read`, no secrets or archive artifacts.
4. Run the workflow, `db:release-check` and the full round trip; fix and rerun until green.

**Blocker:** none external. Session capacity ended before milestones 2–4; nothing about
them is claimed as done.
