# Migration 010 — Stage 6a decision matrix

Scope: the production write step of the migration runbook, and how to read the
result of `scripts/migrate-supabase.ps1` after it has run.

Applies from the control-flow correction in `scripts/migrate-supabase.ps1`
(commit `9af0150` and later). Everything here was re-checked against the script
source, not carried forward from the earlier revision of the runbook.

Production migration 010 is **NO-GO** until every gate in the runbook has
produced evidence. PR #22 stays unmerged.

## What the script can return

| Exit | How the script produces it | Database it implies |
|---|---|---|
| `0` | `-DryRun`: stops before the confirmation prompt. Or `db:migrate` returned 0 **and** the follow-up `db:preflight` returned 0. | `0/0` for a dry run; `1/1` for a completed migration |
| `1` | `db:migrate` returned non-zero. Or it returned 0 and the follow-up preflight did not. | `0/0` after a failed migration; `1/1` when only the post-flight check failed |
| `2` | An explicit precondition exit (certificate, dependencies, Node, URL, TLS parameters, driver, preflight, identity) or the single `try/catch` that spans the whole run, including the write. | `0/0` pre-write; anything at all from the catch |
| `3` | The confirmation phrase did not match. Raised at the prompt, before any write. | `0/0` |

Every normal path now reaches `exit $exitCode` **after** `finally`; the
script-scope `return` statements that previously bypassed it were removed.
Cleanup never assigns the exit code, so the migration result survives cleanup.

`1/1` means: `010_message_delivery` is recorded in `schema_migrations` **and**
the `reference` column exists on `contact_messages`. `0/0` means neither is
present. Anything else — `1/0` or `0/1` — is partial.

## Decision matrix

The status check is read-only and runs after the script returns. The exit code
and the database state are both preserved: neither erases the meaning of the
other.

| Exit | Database | Classification | Action |
|---|---|---|---|
| `0` | `1/1` | committed | Proceed to Stage 6b verification |
| `0` | `0/0` | **inconsistent**: the script reported success but nothing was recorded | Stop. No retry. Investigate the migration log and the status query before anything else |
| `1` | `1/1` | committed, but the post-flight check was not READY | **Never rerun 010.** Continue with read-only verification (6b) and investigate why the follow-up check failed |
| `1` | `0/0` | migration failed and nothing was recorded (expected on a rolled-back migration) | Stop. Read the actual error, repeat Stage 5 (gate + dry run), then obtain the owner's recorded authorisation before **one** deliberate retry |
| `2` | `0/0` | precondition or caught failure; nothing written | Stop. Identify the precondition or exception named in the output. No retry until the cause is understood and the owner has reviewed it |
| `2` | `1/1` | caught failure after the write; 010 appears applied | Stop. **Do not rerun.** Identify the exception first, then verify read-only with 6b |
| `3` | `0/0` | confirmation phrase mismatch; nothing written | Stop. This is not a rollback and not a failure of the migration. Do not recommend a retry; start Stage 6a again deliberately when ready |
| `3` | `1/1` | impossible: the phrase check precedes every write | Stop and investigate |
| any | partial (`1/0`, `0/1`) | inconsistent schema | Stop. Investigate. No retry |
| any | unknown (status query failed) | the schema state is unproven | Stop. The exit code stands; nothing may be inferred about the schema |
| any other | any | undocumented | Stop and investigate |

## What changed from the earlier revision

- **`0 + 0/0`.** The earlier note said this could be a failed migration masked by
  a script-scope `return`. That route no longer exists. `0 + 0/0` is now a
  genuine inconsistency: the orchestrator reported success while the schema
  disagrees. The stop / no-retry rule is unchanged, but the explanation is not.
- **`1 + 0/0`.** The earlier revision treated this as unexpected, on the
  assumption that exit `1` could only follow a successful `db:migrate`. With the
  jump fixed, exit `1` is also what a **failed** `db:migrate` produces, and with
  nothing recorded the database reads `0/0`. This is the ordinary signature of a
  failed migration, so it takes the failed-migration path: inspect, re-gate,
  owner authorisation, one retry.
- **`2 + 0/0`.** Wording tightened: exit `2` covers both the explicit
  preconditions and the catch block, and the catch spans the write. A `2` is
  therefore never by itself proof that nothing was written — the status check
  decides.
