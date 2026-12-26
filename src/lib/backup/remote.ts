/**
 * The parts of a remote production backup that can be reasoned about without a
 * database: the catalog queries, the comparison, the manifest, the report.
 *
 * `scripts/backup/remote-backup.ts` runs these on a GitHub-hosted runner, so the
 * owner's PC does no work: no pg_dump, no 7-Zip, no restore, no comparison. Everything
 * here is pure, which is what makes it testable in this repository.
 */

/** The catalog we compare. Names, counts, digests, grants — never row contents. */
export const CATALOG_SQL = `
WITH tables AS (
  SELECT c.relname AS name,
         c.relrowsecurity AS rls,
         c.relforcerowsecurity AS rls_forced,
         pg_get_userbyid(c.relowner) AS owner
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r'
),
grants AS (
  SELECT table_name, grantee, string_agg(privilege_type, ',' ORDER BY privilege_type) AS privileges
    FROM information_schema.role_table_grants
   WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated', 'service_role', 'PUBLIC')
   GROUP BY table_name, grantee
),
policies AS (
  SELECT c.relname AS table_name, p.polname AS name, p.polcmd::text AS command
    FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
),
constraints AS (
  SELECT c.relname AS table_name, con.conname AS name, con.contype::text AS kind
    FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
),
sequences AS (
  SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'S'
)
SELECT json_build_object(
  'tables',      (SELECT coalesce(json_agg(t ORDER BY t.name), '[]'::json) FROM tables t),
  'grants',      (SELECT coalesce(json_agg(g ORDER BY g.table_name, g.grantee), '[]'::json) FROM grants g),
  'policies',    (SELECT coalesce(json_agg(p ORDER BY p.table_name, p.name), '[]'::json) FROM policies p),
  'constraints', (SELECT coalesce(json_agg(c ORDER BY c.table_name, c.name), '[]'::json) FROM constraints c),
  'sequences',   (SELECT coalesce(json_agg(s ORDER BY s.name), '[]'::json) FROM sequences s),
  'ledger',      (SELECT coalesce(json_agg(m ORDER BY m.name), '[]'::json)
                    FROM (SELECT name FROM public.schema_migrations) m),
  'counts',      (SELECT coalesce(json_object_agg(name, n), '{}'::json) FROM (
                    SELECT c.relname AS name,
                           (xpath('/row/c/text()',
                                  query_to_xml(format('SELECT count(*) AS c FROM public.%I', c.relname),
                                               false, true, '')))[1]::text::bigint AS n
                      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                     WHERE n.nspname = 'public' AND c.relkind = 'r') s),
  'digests',     (SELECT coalesce(json_object_agg(name, d), '{}'::json) FROM (
                    SELECT c.relname AS name,
                           (xpath('/row/d/text()',
                                  query_to_xml(format('SELECT md5(coalesce(string_agg(t::text, ''|'' ORDER BY t::text), '''')) AS d FROM public.%I t', c.relname),
                                               false, true, '')))[1]::text AS d
                      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                     WHERE n.nspname = 'public' AND c.relkind = 'r') s)
)::text AS catalog;
`;

export type Catalog = {
  tables: { name: string; rls: boolean; rls_forced: boolean; owner: string }[];
  grants: { table_name: string; grantee: string; privileges: string }[];
  policies: { table_name: string; name: string; command: string }[];
  constraints: { table_name: string; name: string; kind: string }[];
  sequences: { name: string }[];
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
    catalog.tables
      .map((t) => `${t.name}:${t.rls ? "on" : "off"}:${t.rls_forced ? "forced" : "open"}:${t.owner}`)
      .sort()
      .join("|");
  if (rls(source) !== rls(restored)) push("row level security", "RLS flags or table owners differ");

  const grants = (catalog: Catalog) =>
    catalog.grants
      .map((g) => `${g.table_name}:${g.grantee}=${g.privileges}`)
      .sort()
      .join("|");
  if (grants(source) !== grants(restored)) push("grants", "client-role privileges differ after restore");

  const policies = (catalog: Catalog) =>
    catalog.policies.map((p) => `${p.table_name}.${p.name}:${p.command}`).sort().join("|");
  if (policies(source) !== policies(restored)) push("policies", "row level security policies differ");

  const constraints = (catalog: Catalog) =>
    catalog.constraints.map((c) => `${c.table_name}.${c.name}:${c.kind}`).sort().join("|");
  if (constraints(source) !== constraints(restored)) push("constraints", "constraints differ");

  const sequences = (catalog: Catalog) => catalog.sequences.map((s) => s.name).sort().join("|");
  if (sequences(source) !== sequences(restored)) push("sequences", "sequences differ");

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
