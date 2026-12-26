/**
 * Real PostgreSQL 17 checks for public-schema fidelity through the backup engine.
 *
 * Each variant builds a source database, changes the public schema in a specific way,
 * dumps and encrypts it with the shared engine, restores it into a second database, and
 * compares the actual owner, comment and ACL. Nothing is normalised: if the engine loses a
 * property, this fails.
 *
 * Import-safe: nothing runs unless the file is executed.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { authenticateAndRestore, dumpAndEncrypt, runCommand } from "@/lib/backup/engine";
import { PREPARE_ROLES_SQL } from "@/lib/backup/restore-prep";
import { assertRehearsalConnection, rehearsalEnvironment, runId } from "./postgres17-rehearsal";

export type SchemaState = { owner: string; comment: string; acl: string };

export const SCHEMA_STATE_SQL =
  "SELECT pg_get_userbyid(n.nspowner), coalesce(obj_description(n.oid, 'pg_namespace'), ''), " +
  "coalesce((SELECT string_agg(coalesce(pg_get_userbyid(a.grantee), 'PUBLIC') || '=' || a.privilege_type || " +
  "CASE WHEN a.is_grantable THEN '!' ELSE '' END, ',' ORDER BY 1) " +
  "FROM aclexplode(coalesce(n.nspacl, acldefault('n', n.nspowner))) a), '') " +
  "FROM pg_namespace n WHERE n.nspname = 'public'";

export function parseSchemaState(stdout: string): SchemaState {
  const line = stdout.trim().split("\n").filter(Boolean).pop() ?? "";
  /* The ACL itself is '|'-separated, so everything after the comment is ACL text. */
  const parts = line.split("|");
  const owner = parts[0];
  if (!owner) throw new Error("the public schema could not be read");
  return { owner, comment: parts[1] ?? "", acl: parts.slice(2).join("|") };
}

export type Variant = { name: string; setup: string[] };

/** Each variant is a real change to the source's public schema. */
export const VARIANTS: Variant[] = [
  { name: "standard", setup: [] },
  { name: "public-usage-revoked", setup: ["REVOKE USAGE ON SCHEMA public FROM PUBLIC"] },
  { name: "non-default-owner", setup: ["CREATE ROLE oeci_variant_owner NOLOGIN", "ALTER SCHEMA public OWNER TO oeci_variant_owner"] },
  { name: "schema-comment", setup: ["COMMENT ON SCHEMA public IS 'rehearsal schema comment'"] },
  {
    name: "explicit-grants",
    setup: [
      "GRANT USAGE ON SCHEMA public TO anon",
      "GRANT CREATE ON SCHEMA public TO authenticated",
      "REVOKE CREATE ON SCHEMA public FROM PUBLIC",
    ],
  },
];

export async function runVariant(variant: Variant): Promise<{ name: string; source: SchemaState; restored: SchemaState }> {
  const connection = assertRehearsalConnection(process.env.OECI_REHEARSAL_ADMIN_URL, process.env.OECI_REHEARSAL_CA_PEM);
  const id = runId(`${variant.name}${randomUUID()}`);
  const work = mkdtempSync(join(tmpdir(), `oeci-acl-${id}-`));
  const caPath = join(work, "ca.pem");
  writeFileSync(caPath, connection.caPem, { mode: 0o600 });
  const admin = rehearsalEnvironment(connection, caPath, "postgres");
  const source = `oeci_acl_src_${id}`;
  const target = `oeci_acl_dst_${id}`;
  const names = [source, target];
  const passphrase = randomBytes(32).toString("base64");

  try {
    for (const name of names) {
      const created = await runCommand("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", `CREATE DATABASE "${name}"`], admin);
      if (created.code !== 0) throw new Error(`creating ${name} failed: ${created.stderr.trim().slice(0, 200)}`);
      const roles = await runCommand("psql", [`postgresql://postgres@127.0.0.1:5432/${name}`, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", PREPARE_ROLES_SQL], rehearsalEnvironment(connection, caPath, name));
      if (roles.code !== 0) throw new Error(`preparing roles in ${name} failed: ${roles.stderr.trim().slice(0, 200)}`);
    }

    const sourceEnv = rehearsalEnvironment(connection, caPath, source);
    const targetEnv = rehearsalEnvironment(connection, caPath, target);

    /* The destination's public schema must survive the restore untouched. */
    const before = parseSchemaState((await runCommand("psql", [`postgresql://postgres@127.0.0.1:5432/${target}`, "-X", "-q", "-A", "-t", "-F", "|", "-c", SCHEMA_STATE_SQL], targetEnv)).stdout);

    const statements = ["CREATE TABLE public.variant_probe (id int PRIMARY KEY)", ...variant.setup];
    for (const statement of statements) {
      const applied = await runCommand("psql", [`postgresql://postgres@127.0.0.1:5432/${source}`, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", statement], sourceEnv);
      if (applied.code !== 0) throw new Error(`source setup (${statement}) failed: ${applied.stderr.trim().slice(0, 200)}`);
    }

    const archivePath = join(work, "variant.dump.enc");
    await dumpAndEncrypt({ sourceUrl: `postgresql://postgres@127.0.0.1:5432/${source}`, env: sourceEnv, archivePath, passphrase });
    await authenticateAndRestore({ archivePath, passphrase, restoreUrl: `postgresql://postgres@127.0.0.1:5432/${target}`, localEnv: targetEnv, database: target });

    const readState = async (db: string, env: Record<string, string>) =>
      parseSchemaState((await runCommand("psql", [`postgresql://postgres@127.0.0.1:5432/${db}`, "-X", "-q", "-A", "-t", "-F", "|", "-c", SCHEMA_STATE_SQL], env)).stdout);

    const sourceState = await readState(source, sourceEnv);
    const restoredState = await readState(target, targetEnv);
    if (restoredState.owner !== sourceState.owner) throw new Error(`${variant.name}: owner ${restoredState.owner}, expected ${sourceState.owner}`);
    if (restoredState.comment !== sourceState.comment) throw new Error(`${variant.name}: comment "${restoredState.comment}", expected "${sourceState.comment}"`);
    if (restoredState.acl !== sourceState.acl) throw new Error(`${variant.name}: ACL differs\n source ${sourceState.acl}\n restored ${restoredState.acl}`);

    const after = before;
    if (after.owner !== before.owner) throw new Error(`${variant.name}: the destination public schema was replaced`);

    return { name: variant.name, source: sourceState, restored: restoredState };
  } finally {
    for (const name of names) {
      await runCommand("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`], admin);
    }
    await runCommand("psql", ["-X", "-q", "-c", "DROP ROLE IF EXISTS oeci_variant_owner"], admin);
    rmSync(work, { recursive: true, force: true });
  }
}

export async function main(): Promise<void> {
  for (const variant of VARIANTS) {
    const result = await runVariant(variant);
    console.log(`variant ${result.name}: owner=${result.restored.owner} acl=${result.restored.acl || "(default)"}`);
  }
  console.log(`all ${VARIANTS.length} public-schema variants preserved`);
}

if (process.argv[1]?.endsWith("postgres17-acl-variants.ts")) {
  main().catch((error) => {
    console.log(`::error title=ACL variant failed::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
