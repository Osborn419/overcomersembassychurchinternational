/**
 * The parts of a remote production backup that can be reasoned about without a
 * database: the catalog queries, the comparison, the manifest, the report.
 *
 * `scripts/backup/remote-backup.ts` runs these on a GitHub-hosted runner, so the
 * owner's PC does no work: no pg_dump, no 7-Zip, no restore, no comparison. Everything
 * here is pure, which is what makes it testable in this repository.
 */

/** The catalog we compare. Names, counts, digests, grants — never row contents. */
import { basename } from "node:path";
import { CATALOG_SQL } from "./catalog-sql";

export { CATALOG_SQL };

export type Catalog = {
  tables: { name: string; owner: string; rls: boolean; rls_forced: boolean }[];
  columns: {
    table_name: string; column_name: string; data_type: string; is_nullable: string;
    column_default: string | null; is_identity: string; identity_generation: string | null;
    is_generated: string; generation_expression: string | null;
  }[];
  constraints: { table_name: string; name: string; kind: string; definition: string; validated: boolean }[];
  indexes: { table_name: string; name: string; definition: string }[];
  grants: { schema_name: string; table_name: string; grantee: string; privileges: string }[];
  sequence_grants: { sequence_name: string; grantee: string; privileges: string }[];
  schema_grants: { schema_name: string; owner: string; privileges: string }[];
  policies: {
    table_name: string; name: string; command: string; roles: string;
    using_expression: string; with_check_expression: string;
  }[];
  sequences: {
    name: string; data_type: string; start_value: string; increment_by: string;
    max_value: string; min_value: string; cache_size: string; cycle: boolean;
    last_value: string | null; is_called: string | null;
  }[];
  ledger: { name: string }[];
  counts: Record<string, number>;
  digests: Record<string, string>;
};

export type Difference = { area: string; detail: string };

/**
 * Compares the source catalog with the restored one.
 *
 * Row counts and digests must match exactly: a restore that loses or reorders rows is
 * not a backup. Grants, policies, RLS, constraints, sequences and the ledger must also
 * match, because a backup that restores the data but not the security posture would
 * restore a database that is still exposed.
 */
export function compareCatalogs(source: Catalog, restored: Catalog): Difference[] {
  const differences: Difference[] = [];
  const push = (area: string, detail: string) => differences.push({ area, detail });

  const sourceTables = [...source.tables].map((t) => t.name).sort();
  const restoredTables = [...restored.tables].map((t) => t.name).sort();
  const missing = sourceTables.filter((name) => !restoredTables.includes(name));
  const extra = restoredTables.filter((name) => !sourceTables.includes(name));
  if (missing.length) push("tables", `missing after restore: ${missing.join(", ")}`);
  if (extra.length) push("tables", `unexpected after restore: ${extra.join(", ")}`);

  for (const table of sourceTables) {
    const before = source.counts[table];
    const after = restored.counts[table];
    if (before !== after) push("row counts", `${table}: ${before} rows became ${after}`);
  }

  for (const table of sourceTables) {
    const before = source.digests[table];
    const after = restored.digests[table];
    if (before !== after) push("row digests", `${table}: content differs after restore`);
  }

  const rls = (catalog: Catalog) =>
    catalog.tables.map((t) => `${t.name}:${t.rls ? "on" : "off"}:${t.rls_forced ? "forced" : "open"}:${t.owner}`).sort().join("|");
  if (rls(source) !== rls(restored)) push("row level security", "RLS flags or table owners differ");

  const columns = (catalog: Catalog) =>
    catalog.columns
      .map((c) =>
        `${c.table_name}.${c.column_name}:${c.data_type}:${c.is_nullable}:${c.column_default ?? "-"}:` +
        `${c.is_identity}:${c.identity_generation ?? "-"}:${c.is_generated}:${c.generation_expression ?? "-"}`,
      )
      .sort()
      .join("|");
  if (columns(source) !== columns(restored)) push("columns", "a column type, default, nullability or identity/generated property differs");

  const constraints = (catalog: Catalog) =>
    catalog.constraints.map((c) => `${c.table_name}.${c.name}:${c.kind}:${c.definition}:${c.validated}`).sort().join("|");
  if (constraints(source) !== constraints(restored)) push("constraints", "a constraint definition or validation state differs");

  const indexes = (catalog: Catalog) =>
    catalog.indexes.map((i) => `${i.table_name}.${i.name}:${i.definition}`).sort().join("|");
  if (indexes(source) !== indexes(restored)) push("indexes", "an index definition differs");

  const grants = (catalog: Catalog) =>
    catalog.grants.map((g) => `${g.table_name}:${g.grantee}=${g.privileges}`).sort().join("|");
  if (grants(source) !== grants(restored)) push("grants", "table privileges differ after restore");

  const sequenceGrants = (catalog: Catalog) =>
    catalog.sequence_grants.map((g) => `${g.sequence_name}:${g.grantee}=${g.privileges}`).sort().join("|");
  if (sequenceGrants(source) !== sequenceGrants(restored)) push("sequence grants", "sequence privileges differ");

  const schemaGrants = (catalog: Catalog) =>
    catalog.schema_grants.map((g) => `${g.schema_name}:${g.owner}:${g.privileges}`).sort().join("|");
  if (schemaGrants(source) !== schemaGrants(restored)) {
    push("schema grants", `the public schema differs: source ${schemaGrants(source) || "none"} / restored ${schemaGrants(restored) || "none"}`);
  }

  const policies = (catalog: Catalog) =>
    catalog.policies
      .map((p) => `${p.table_name}.${p.name}:${p.command}:${p.roles}:${p.using_expression}:${p.with_check_expression}`)
      .sort()
      .join("|");
  if (policies(source) !== policies(restored)) push("policies", "a policy's roles, command, USING or WITH CHECK differs");

  const sequences = (catalog: Catalog) =>
    catalog.sequences
      .map((s) => `${s.name}:${s.data_type}:${s.start_value}:${s.increment_by}:${s.max_value}:${s.min_value}:${s.cache_size}:${s.cycle}:${s.last_value ?? "-"}:${s.is_called ?? "-"}`)
      .sort()
      .join("|");
  if (sequences(source) !== sequences(restored)) push("sequences", "a sequence definition or its current value differs");

  const ledger = (catalog: Catalog) => catalog.ledger.map((m) => m.name).sort().join("|");
  if (ledger(source) !== ledger(restored)) push("migration ledger", "schema_migrations differs");

  return differences;
}

/** A URL with the password removed, for logs. Never throws on a partial URL. */
export function redactDatabaseUrl(url: string | undefined): string {
  if (!url) return "(unset)";
  return url.replace(/\/\/([^:/@]+):[^@]*@/, "//$1:***@");
}

export type Manifest = {
  schema: "oeci.remote-backup/1";
  startedAtUtc: string;
  finishedAtUtc: string;
  mode: string;
  serverVersion: string;
  pgDumpVersion: string;
  source: { host: string; database: string; ssl: string; connections: number };
  archive: { name: string; bytes: number; sha256: string; cipher: string };
  restore: { database: string; seconds: number };
  timings: { dumpSeconds: number; encryptSeconds: number; restoreSeconds: number; compareSeconds: number };
  resources: { cpuSeconds: number; peakMemoryMb: number | null };
  differences: Difference[];
  verdict: "verified" | "failed";
};

/** The one description of the archive's cipher, used by the verdict and the manifest. */
export const ARCHIVE_CIPHER = "AES-256-CBC + HMAC-SHA256 (encrypt-then-MAC, separate keys)";

/**
 * Builds the manifest from the archive that was actually produced.
 *
 * `archive.name` is `basename(archivePath)`, not a name assembled here. A manifest that
 * describes a file by a rule of its own is how the failed run came to advertise one dated
 * filename while the release held a different one, and how the cleanup removed neither.
 */
export function buildManifest(input: {
  startedAtUtc: string;
  finishedAtUtc: string;
  mode: string;
  serverVersion: string;
  pgDumpVersion: string;
  host: string;
  database: string;
  connections: number;
  archivePath: string;
  archiveBytes: number;
  archiveSha256: string;
  restoreDatabase: string;
  timings: { dumpSeconds: number; encryptSeconds: number; restoreSeconds: number; compareSeconds: number };
  cpuSeconds: number;
  peakMemoryMb: number | null;
  differences: Difference[];
  verdict: "verified" | "failed";
}): Manifest {
  return {
    schema: "oeci.remote-backup/1",
    startedAtUtc: input.startedAtUtc,
    finishedAtUtc: input.finishedAtUtc,
    mode: input.mode,
    serverVersion: input.serverVersion,
    pgDumpVersion: input.pgDumpVersion,
    source: { host: input.host, database: input.database, ssl: "verify-full", connections: input.connections },
    archive: {
      name: basename(input.archivePath),
      bytes: input.archiveBytes,
      sha256: input.archiveSha256,
      cipher: ARCHIVE_CIPHER,
    },
    restore: { database: input.restoreDatabase, seconds: input.timings.restoreSeconds },
    timings: input.timings,
    resources: { cpuSeconds: input.cpuSeconds, peakMemoryMb: input.peakMemoryMb },
    differences: input.differences,
    verdict: input.verdict,
  };
}

/**
 * The verdict is only "verified" when nothing differs and the archive is ciphered.
 * Everything else is a failure with a reason, because a backup that "mostly worked" is
 * not a backup.
 */
export function decideVerdict(input: {
  differences: Difference[];
  archiveBytes: number;
  cipher: string;
  restoredTableCount: number;
}): { verdict: "verified" | "failed"; reasons: string[] } {
  const reasons: string[] = [];
  if (input.archiveBytes < 1024) reasons.push("the archive is too small to be a dump");
  if (!/aes-256/i.test(input.cipher)) reasons.push("the archive was not encrypted with AES-256");
  if (input.restoredTableCount === 0) reasons.push("the restore produced no tables");
  if (input.differences.length > 0) reasons.push(`${input.differences.length} difference(s) between source and restore`);
  return { verdict: reasons.length === 0 ? "verified" : "failed", reasons };
}

/** Markdown for the sign-off report. Contains no credentials and no row contents. */
export function renderReport(manifest: Manifest, reasons: string[]): string {
  const lines: string[] = [];
  lines.push("# Production backup verification", "");
  lines.push(`- Verdict: **${manifest.verdict.toUpperCase()}**`);
  lines.push(`- Run: ${manifest.startedAtUtc} to ${manifest.finishedAtUtc} (${manifest.mode})`);
  lines.push(`- Server: ${manifest.serverVersion}; pg_dump ${manifest.pgDumpVersion}`);
  lines.push(`- Source: ${manifest.source.host} / ${manifest.source.database}, ${manifest.source.ssl}, ${manifest.source.connections} connection(s)`);
  lines.push(`- Archive: ${manifest.archive.name}, ${manifest.archive.bytes} bytes, SHA-256 ${manifest.archive.sha256}`);
  lines.push(`- Encryption: ${manifest.archive.cipher}`);
  lines.push(`- Restore: ${manifest.restore.database} in ${manifest.restore.seconds}s`);
  lines.push(
    `- Timings: dump ${manifest.timings.dumpSeconds}s, encrypt ${manifest.timings.encryptSeconds}s, restore ${manifest.timings.restoreSeconds}s, compare ${manifest.timings.compareSeconds}s`,
  );
  lines.push(`- Resources: ${manifest.resources.cpuSeconds}s CPU${manifest.resources.peakMemoryMb === null ? "" : `, peak ${manifest.resources.peakMemoryMb} MB`}`, "");
  if (reasons.length) {
    lines.push("## Why it failed", "");
    for (const reason of reasons) lines.push(`- ${reason}`);
    lines.push("");
  }
  if (manifest.differences.length) {
    lines.push("## Differences", "");
    for (const difference of manifest.differences) lines.push(`- **${difference.area}**: ${difference.detail}`);
    lines.push("");
  } else {
    lines.push("## Differences", "", "None. Tables, row counts, row digests, grants, policies, RLS, constraints, sequences and the migration ledger all match.", "");
  }
  lines.push("The passphrase for this archive is held separately and is not in this report, the workflow log, or the archive's storage location.");
  return lines.join("\n");
}

/**
 * Proof that what reached storage is what was verified on the runner.
 *
 * Creating a release proves a release exists — not that it holds an intact copy of the
 * archive. The asset is downloaded again and compared by digest and size, and the
 * checksum sidecar is compared with the digest that was published, so an upload mistake
 * costs a re-upload rather than a second production dump.
 */
export function verifyReadBack(input: {
  localSha: string;
  localBytes: number;
  remoteSha: string;
  remoteBytes: number;
  checksumAssetSha: string | null;
}): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (!/^[0-9a-f]{64}$/.test(input.remoteSha)) reasons.push("the downloaded asset produced no usable digest");
  if (input.remoteSha !== input.localSha) reasons.push("the stored archive does not match the verified digest");
  if (input.remoteBytes !== input.localBytes) {
    reasons.push(`the stored archive is ${input.remoteBytes} bytes, the verified archive is ${input.localBytes}`);
  }
  if (input.checksumAssetSha === null) reasons.push("the checksum asset could not be read back");
  else if (input.checksumAssetSha.trim().split(/\s+/)[0] !== input.localSha) {
    reasons.push("the checksum asset does not agree with the verified digest");
  }
  return { ok: reasons.length === 0, reasons };
}
