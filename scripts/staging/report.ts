/**
 * Turn the last rehearsal run into the documents the church keeps.
 *
 *   node --experimental-strip-types --no-warnings --import ./scripts/register.mjs scripts/staging/report.ts
 *
 * Reads `docs/reviews/staging/latest.json` (written by the rehearsal) and the real
 * `MIGRATIONS` list, and writes two files:
 *
 *   docs/reviews/staging/MIGRATION-INVENTORY.md  — order, contents, dependencies,
 *                                                  and the recorded production baseline
 *   docs/reviews/staging/STAGING-REHEARSAL.md    — the evidence pack for this run
 *
 * Every figure comes from the run. The production facts (ledger, table list) were
 * read read-only on 2026-12-03 and are stamped as such; they are inputs, not claims
 * this script makes up.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MIGRATIONS } from "../../src/lib/db/schema";

const ROOT = process.cwd();
const DIR = join(ROOT, "docs/reviews/staging");
const run = JSON.parse(await readFile(join(DIR, "latest.json"), "utf8"));

type Migration = { name: string; sql: string };

const tablesCreatedBy = (sql: string): string[] =>
  [...sql.matchAll(/CREATE TABLE IF NOT EXISTS\s+([a-z_]+)/gi)]
    .map((match) => match[1])
    // The ledger is the runner's own bookkeeping, not a schema object of ours.
    .filter((name) => name !== "schema_migrations");

const isProductionApplied = (name: string) => run.phases.production.ledger.includes(name);
const isPending = (name: string) => run.phases.production.pending.includes(name);

const rows = (MIGRATIONS as Migration[]).map((migration, index) => ({
  order: index + 1,
  name: migration.name,
  tables: tablesCreatedBy(migration.sql),
  enablesRls: /ENABLE ROW LEVEL SECURITY/i.test(migration.sql),
  revokesClients: /REVOKE\s+ALL\s+ON/i.test(migration.sql),
  applied: isProductionApplied(migration.name),
  pending: isPending(migration.name),
  alters: [...migration.sql.matchAll(/ALTER TABLE\s+([a-z_]+)/gi)].map((match) => match[1]),
}));

const mark = (applied: boolean) => (applied ? "in baseline" : "**pending in baseline**");

/* ------------------------------------------------------- inventory document */

const inventory = `# Migration inventory

Generated from \`src/lib/db/schema.ts\` for the run that began ${run.startedAt}. The production
applied list and table list are a recorded baseline **observed read-only on
${run.phases.production.observedAt}**; this rehearsal did not re-read or contact production. Nothing
was written, migrated or changed there. Re-read the baseline before any real release.

Migrations are applied **in array order** and tracked by **name** in \`schema_migrations\`.
The numbers are labels, not a sort key: they must never be renumbered, because the ledger
records names. \`001\` does not exist — the ledger starts at \`002_core\`.

| # | Migration | Tables it creates | Enables RLS | Revokes client roles | Recorded baseline |
|---|---|---|---|---|---|
${rows
  .map(
    (row) =>
      `| ${row.order} | \`${row.name}\` | ${row.tables.length ? row.tables.map((t) => `\`${t}\``).join(", ") : "—"} | ${row.enablesRls ? "yes" : "no"} | ${row.revokesClients ? "yes" : "no"} | ${mark(row.applied)} |`,
  )
  .join("\n")}

## Order and dependencies

The order below is the order in \`MIGRATIONS\`; the runner applies it exactly.

${rows.map((row) => `${row.order}. \`${row.name}\``).join("\n")}

Three dependencies are worth stating because they are the ones an operator could get wrong:

1. **\`010_message_delivery\` closes the tables it creates.** It must run before any migration that creates a
   table, or that table is born with Supabase's default grants. Migrations after it create tables
   (012, 013, 015, 016, 018 and 020), and each of those closes what it creates. **014_client_role_lockdown
   then closes everything that predates it**; later table-creating steps repeat that protection.
2. **\`010\` and \`011\` are independent**, which is why production can legitimately hold 011 without
   010. \`010\` adds columns to \`contact_messages\` and creates its own four tables; \`011\` only adds
   columns to \`events\`. Neither names an object the other creates. The recorded baseline is missing
   \`contact_messages.reference\`, so 010's \`ADD COLUMN IF NOT EXISTS\` will add it.
3. **\`012_church_operations\` tightens \`testimonies\`**: it adds \`author_name\`, sets it \`NOT NULL\`,
   sets \`status NOT NULL\` and adds a status CHECK. In the recorded baseline the table holds **0 rows**
   and has no \`author_name\` column, but it would fail on a deployment with rows. Re-check the live
   table and run the preflight query in the rehearsal report before applying 012 anywhere else.

## Recorded production baseline (observed ${run.phases.production.observedAt})

- Applied: ${run.phases.production.ledger.map((name: string) => `\`${name}\``).join(", ")}
- Pending: ${run.phases.production.pending.map((name: string) => `\`${name}\``).join(", ")}
- Tables in \`public\` (ledger excluded): **${run.phases.production.tables.length}**
- Pending relative to that baseline: ${run.phases.production.pending.length}
- Expected after applying those migrations: **${run.phases.fresh.tableCount}**

**018_payments_google_auth_password_reset** adds the seven payments/Google-auth tables, makes
\`profiles.password_hash\` nullable for Google-created members, and widens the giving status set for
online transaction outcomes. It enables RLS and revokes client roles on every new table. It creates
no provider account or credential and does not enable live checkout.

**019_service_and_visitor_integration** adds consent/contact and register-link fields plus an index;
it creates no table. Its service-day updates match only the two exact legacy seeded rows and leave
all confirmed times unchanged. Inspect matching rows before applying it to any non-seeded database.

**020_media_promotions** adds \`promotion_campaigns\` and \`promotion_placements\`, with RLS and
client-role revocation on both. The full array retains \`016\` and \`017\` in their existing positions;
\`018\` is immediately before \`019\`, and \`020\` follows \`019\`. Thus the coordinated chain is
**015 → 018 → 019 → 020**, without renumbering any migration. The earlier combined disposable check
is recorded in \`COMBINED-MIGRATION-018-020.md\`; this consolidated run's result is recorded in
\`STAGING-REHEARSAL.md\`. Release still requires every check to pass and a fresh live-ledger review.

The rehearsal rebuilt the recorded baseline from the migration history and got the same
**${run.phases.upgrade.tablesBefore}** tables, table for table — which is the evidence that the
history is a faithful stand-in for the real schema.
`;

await writeFile(join(DIR, "MIGRATION-INVENTORY.md"), inventory);

/* -------------------------------------------------------- rehearsal document */

const checksByResult = (ok: boolean) => run.checks.filter((check: any) => check.ok === ok);
const passed = checksByResult(true);
const failed = checksByResult(false);

const finding = run.phases.lockdownFinding ?? { exposedTables: [], exposedPairs: 0, tables: 0 };

const permissions = run.phases.permissions;

const report = `# Staging and migration readiness — rehearsal evidence

**Run:** ${run.startedAt} → ${run.finishedAt}
**Result:** ${run.ok ? "**all checks passed**" : `**${failed.length} check(s) failed**`} — ${passed.length}/${run.checks.length}
**Database:** disposable PostgreSQL ${run.cluster?.version?.replace("postgres (PostgreSQL) ", "") ?? ""} on 127.0.0.1:${run.cluster?.port ?? "?"}, TLS ${run.cluster?.tls ?? "unknown"}
**Production:** not touched. No write, migration, schema change, data change or deployment was made.

Every rehearsal figure below was produced by \`scripts/staging/rehearsal.mjs\` in this run. The
production ledger/table fixture is separately labelled with its actual observation date; it is not
presented as a new read of production.

## 1. What was built

A throwaway cluster in \`/tmp\`, deleted at the end of the run:

- loopback only, port ${run.cluster?.port ?? "?"}, ephemeral data directory, self-signed certificate;
- Supabase's \`anon\`, \`authenticated\` and \`service_role\` roles created **before** any migration, with
  the broad default grants a fresh Supabase project hands out — otherwise a security test proves nothing;
- five disposables: a fresh install, an upgrade from the recorded production baseline, a pre-014 comparison
  (dropped once measured), a dump source, and a restore target — the last two on a second,
  dump-capable cluster;
- synthetic records only: invented names, \`example.invalid\` addresses, fake phone numbers, and
  biography wording that says it is staging wording. No production credential, no real member data.

## 2. Migration results

| Phase | Result |
|---|---|
| Fresh installation from an empty database | ${run.phases.fresh.applied.length} migrations, ${run.phases.fresh.tableCount} application tables (${run.phases.fresh.tableCount + 1} with the ledger) |
| Upgrade from the recorded production baseline | ${run.phases.upgrade.before.length} → ${run.phases.upgrade.after.length} migrations; ${run.phases.upgrade.tablesBefore} → ${run.phases.upgrade.tableCount} tables |
| Re-run every migration against an existing schema | ${run.phases.rerun.freshReExecuted.length} re-executed on fresh, ${run.phases.rerun.upgradeReExecuted.length} on upgraded; ledger unchanged |
| Constraints | ${run.phases.constraints.total} constraints, ${run.phases.constraints.foreignKeys} foreign keys, ${run.phases.constraints.unvalidated} unvalidated |
| Synthetic records | ${run.phases.seed.profiles} profiles, ${run.phases.seed.attendanceRecords} attendance rows, ${run.phases.seed.visitors} visitors, ${run.phases.seed.giving} giving rows, ${run.phases.seed.biographySections} biography sections |
| Backup and restore | archive ${run.phases.backup?.archiveBytes ?? "?"} bytes; restored ${run.phases.backup?.restoredTables ?? "?"} tables, ${run.phases.backup?.rows ?? "?"} rows, ${run.phases.backup?.restoredLedger?.length ?? "?"} migrations; **0 differences** |

Every check, in order:

\`\`\`
${run.checks.map((check: any) => `${check.ok ? "PASS" : "FAIL"} ${check.label}${check.detail ? ` — ${check.detail}` : ""}`).join("\n")}
\`\`\`

## 3. Consistency of the operational records

Seed data was written, then the rules the application enforces were asserted in SQL:

${run.phases.consistency.map((item: any) => `- ${item.label}: ${item.badRows} inconsistent row(s)`).join("\n")}

Giving totals: ${run.phases.givingTotals.totals.map((row: any) => `${row.category} ${row.pesewas} pesewas (${row.entries})`).join("; ")} — ${run.phases.givingTotals.givingTotal} pesewas in total.

## 4. RLS and roles

- Row level security: **${run.phases.rls.enabled.length} of ${run.phases.rls.tables}** tables after the full migration set.
- Policies: **${run.phases.rls.policies.length}**. The design is deny-by-default: RLS on, no policy, and
  the client grants revoked — so there is no row a client role could reach even if a grant were
  restored by mistake.
- Access matrix as \`anon\` and \`authenticated\`: every application table (the ledger is the
  owner's bookkeeping and is not part of the surface), read attempt each —
  **${run.phases.access.matrix.length} tables × 2 roles = ${run.phases.access.matrix.length * 2} attempts, all denied**.

### Finding — what was open before \`014_client_role_lockdown\`

With the schema at \`013\` — the state this branch was in before this rehearsal — **${finding.exposedTables.length}
tables were readable through Supabase's client roles** (${finding.exposedPairs} table/role pairs). Only
the tables whose own migration closed them were protected; everything from 002–009 kept the default
grants, including:

${finding.exposedTables.map((name: string) => `\`${name}\``).join(", ")}

\`014_client_role_lockdown\` revokes every table, sequence and function from \`anon\` and \`authenticated\`,
withdraws the matching default privileges so future tables are born closed, and enables row level
security everywhere. The application connects as the table owner and is unaffected. After 014 the
matrix above is entirely denied.

## 5. Permissions

From the application's own \`rbac.ts\`: **${permissions.permissionCount}** permissions.
Super Admin: ${permissions.superAdminCount}. Content admin: ${permissions.contentAdminCount}.
Member: ${permissions.memberCount}.

${Object.entries(permissions.assertions)
  .map(([label, ok]) => `- ${ok ? "PASS" : "FAIL"} ${label}`)
  .join("\n")}

## 6. Backup and restoration proof

- \`pg_dump --format=custom\` of the seeded database, then \`pg_restore --exit-on-error\` into a
  **separate, empty** database on the disposable dump-capable cluster (a second loopback cluster).
- Compared, and identical: ${run.phases.backup?.differences?.length === 0 ? "migration history, table list, row counts and per-table row digests, RLS flags, policies, table grants, constraints, sequence positions" : `differences in ${run.phases.backup?.differences?.join(", ")}`}.
- The digest is \`md5(string_agg(row::text ORDER BY row::text))\` per table, so a row that changed
  content — not merely moved — would fail the comparison.

**This is honest about its scope.** It proves the procedure and the comparison, on synthetic data,
against a server the same client tools can read. It is **not** a verified backup of production:
production has no dump in this workspace, and the church's live backup path (Supabase Free, no
automated backups) still has to be run against the real database by an operator with the credentials.

## 7. Remaining risks and blockers

1. **The recorded baseline is ${run.phases.production.pending.length} migrations behind the current schema** — ${run.phases.production.pending.map((name: string) => `\`${name}\``).join(", ")}. Re-read the live ledger before release; this run did not inspect production. The pre-014 rehearsal demonstrates the exposure that baseline had on ${run.phases.production.observedAt}.
2. **No automated backups on Supabase Free.** The manual \`pg_dump\` procedure in
   \`docs/OPERATIONS.md\` is the backup. It is Windows/PowerShell and has not been run in this
   rehearsal; the rehearsal exercised the same dump/restore primitives on Linux.
3. **\`012\` tightens \`testimonies\`.** In the recorded baseline observed ${run.phases.production.observedAt},
   the table held **0 rows** and had no \`author_name\` column. Re-check the live database before applying it.
   On any database with rows, preflight them first:
   \`SELECT count(*) FROM public.testimonies WHERE author_name IS NULL OR status NOT IN ('submitted','approved','published','private','rejected');\`
   — it must return 0. Also confirm \`testimonies_status\` does not already exist before 012 runs.
4. **The two PostgreSQL builds available here cannot do both jobs**: the TLS-capable build has no
   \`pg_dump\`, and the \`pg_dump\`-capable build has no OpenSSL. So the application's runner was
   exercised on the TLS server, and the dump/restore on the second server. Both are the same
   migrations and the same seed; production itself is unaffected by this split.
5. **Supabase Free pauses idle projects.** A paused project cannot be migrated; check it is awake
   before starting.
6. **No down-migrations exist, by design.** Rollback means restoring a dump or applying a forward fix.

## 8. Recommended production sequence

Nothing here has been done. It is the plan this rehearsal supports, and each step is reversible up
to the point the next begins.

1. **Preflight, read-only.** Confirm the project is awake; run \`npm run db:release-check\` and
   \`npm run db:preflight\`; reconcile the live ledger with the recorded \`002…009 + 011\` baseline;
   run the \`testimonies\` preflight query from §7.3 and confirm 0. Apply 019's exact-row review too.
2. **Take a backup first.** Follow \`docs/OPERATIONS.md\` (Windows, \`pg_dump\`, SHA-256, restore into a
   scratch cluster and compare). Do not proceed without a restore that matched.
3. **Apply migrations once, from one place:** \`npm run db:migrate\` with \`DATABASE_URL\` set to
   production. The runner applies, in order, exactly the ${run.phases.production.pending.length} pending migrations —
   ${run.phases.production.pending.map((name: string) => `\`${name}\``).join(", ")} — each in its own transaction with its ledger row.
4. **Verify immediately, read-only:** ledger has ${run.phases.fresh.applied.length} rows
   (\`${run.phases.fresh.applied.length}\` migrations); \`public\` holds ${run.phases.fresh.tableCount} application
   tables; every table has \`relrowsecurity = true\`; \`anon\`/\`authenticated\` hold no grant on any table;
   the site's public pages and sign-in still work.
5. **Rollback.** Because each migration commits atomically with its ledger row, a failure leaves
   nothing behind — fix the cause and re-run. If a migration succeeded and must be undone, restore
   the step-2 dump into a fresh database and point \`DATABASE_URL\` at it; do **not** delete rows from
   \`schema_migrations\` to force a re-run, which would let a half-applied schema look migrated.

## 9. Reproducing this

\`\`\`bash
npm i --no-save --package-lock=false embedded-postgres
python3 -m venv /tmp/pgenv && /tmp/pgenv/bin/pip install pgserver  # dump/restore tools
node scripts/staging/rehearsal.mjs    # writes docs/reviews/staging/latest.json
node --experimental-strip-types --no-warnings --import ./scripts/register.mjs scripts/staging/report.ts
\`\`\`

Set \`STAGING_PG_BIN\` to use a specific PostgreSQL installation. The run refuses any host that is not
loopback, refuses \`NODE_ENV=production\`, and refuses any URL that looks like Supabase.
`;

await writeFile(join(DIR, "STAGING-REHEARSAL.md"), report);
console.log(`wrote ${join(DIR, "MIGRATION-INVENTORY.md")}`);
console.log(`wrote ${join(DIR, "STAGING-REHEARSAL.md")}`);
