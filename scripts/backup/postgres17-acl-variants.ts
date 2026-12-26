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

/** The OID proves the schema object itself survived, whatever its attributes became. */
export const SCHEMA_IDENTITY_SQL = "SELECT oid FROM pg_namespace WHERE nspname = 'public'";

export function assertSameSchemaOid(before: string, after: string, label: string): string {
  const a = before.trim();
  const b = after.trim();
  if (!/^\d+$/.test(a) || !/^\d+$/.test(b)) throw new Error(`${label}: the public schema OID could not be read`);
  if (a !== b) throw new Error(`${label}: the destination public schema was replaced (oid ${a} became ${b})`);
  return a;
}

export function parseSchemaState(stdout: string): SchemaState {
  const line = stdout.trim().split("\n").filter(Boolean).pop() ?? "";
  /* The ACL itself is '|'-separated, so everything after the comment is ACL text. */
  const parts = line.split("|");
  const owner = parts[0];
  if (!owner) throw new Error("the public schema could not be read");
  return { owner, comment: parts[1] ?? "", acl: parts.slice(2).join("|") };
}

export type Variant = { name: string; setup: string[] };

/** The owner role exists only for this run and carries a per-run name. */
export function variantRoleName(id: string): string {
  const name = `oeci_variant_${id}`;
  if (!/^oeci_variant_[a-z0-9]{1,16}$/.test(name) || name.length > 63) throw new Error(`unsafe variant role name: ${name}`);
  return name;
}

/**
 * A role is owned only when *this run's* CREATE ROLE succeeded. If the role appeared between
 * the existence check and the create, the create fails and the run still owns nothing.
 */
export function roleOwnedAfterCreate(statement: string, exitCode: number, alreadyOwned: boolean): boolean {
  if (!/^\s*CREATE\s+ROLE\s/i.test(statement)) return alreadyOwned;
  return exitCode === 0 ? true : alreadyOwned;
}

/** A database is owned only after its own CREATE DATABASE returned 0. */
export function databaseOwnedAfterCreate(exitCode: number, alreadyOwned: boolean): boolean {
  return exitCode === 0 ? true : alreadyOwned;
}

/** Fail closed if the generated name is already taken: this run must not adopt a database. */
export function assertDatabaseAvailable(name: string, existing: string): void {
  if (existing.trim() !== "") throw new Error(`the database ${name} already exists; refusing to adopt it`);
}

export type CleanupPlan = { databases: string[]; role: string | null };
export type CleanupReport = { droppedDatabases: string[]; droppedRole: string | null; errors: Error[] };

/**
 * Databases first. The role is dropped only when this run created it *and* both databases
 * are confirmed gone; a surviving database keeps the role, because it may still own objects.
 */
export async function cleanupVariantResources(
  plan: CleanupPlan,
  exec: (sql: string) => Promise<{ code: number; stdout: string; stderr: string }>,
): Promise<CleanupReport> {
  const report: CleanupReport = { droppedDatabases: [], droppedRole: null, errors: [] };

  for (const name of plan.databases) {
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(name)) {
      report.errors.push(new Error(`refusing to drop a suspicious database name: ${name}`));
      continue;
    }
    const dropped = await exec(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    if (dropped.code !== 0) {
      report.errors.push(new Error(`dropping ${name} failed: ${dropped.stderr.trim().slice(0, 120)}`));
      continue;
    }
    const absent = await exec(`SELECT 1 FROM pg_database WHERE datname = '${name}'`);
    if (absent.code !== 0) report.errors.push(new Error(`could not confirm ${name} was dropped`));
    else if (absent.stdout.trim() !== "") report.errors.push(new Error(`${name} still exists after the drop`));
    else report.droppedDatabases.push(name);
  }

  const allGone = report.droppedDatabases.length === plan.databases.length;
  if (!allGone) {
    if (plan.role) report.errors.push(new Error(`role ${plan.role} was kept because a database could not be dropped`));
    return report;
  }
  if (!plan.role) return report;

  if (!/^oeci_variant_[a-z0-9]{1,16}$/.test(plan.role)) {
    report.errors.push(new Error(`refusing to drop a role this run does not own: ${plan.role}`));
    return report;
  }
  const droppedRole = await exec(`DROP ROLE IF EXISTS "${plan.role}"`);
  if (droppedRole.code !== 0) {
    report.errors.push(new Error(`dropping the role failed: ${droppedRole.stderr.trim().slice(0, 120)}`));
    return report;
  }
  const gone = await exec(`SELECT 1 FROM pg_roles WHERE rolname = '${plan.role}'`);
  if (gone.code !== 0) report.errors.push(new Error(`could not confirm the role ${plan.role} was dropped`));
  else if (gone.stdout.trim() !== "") report.errors.push(new Error(`the role ${plan.role} still exists`));
  else report.droppedRole = plan.role;
  return report;
}

/** Each variant is a real change to the source's public schema. */
export const VARIANTS: Variant[] = [
  { name: "standard", setup: [] },
  { name: "public-usage-revoked", setup: ["REVOKE USAGE ON SCHEMA public FROM PUBLIC"] },
  { name: "non-default-owner", setup: ["CREATE ROLE {{role}} NOLOGIN", "ALTER SCHEMA public OWNER TO {{role}}"] },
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

async function psql(database: string, env: Record<string, string>, sql: string): Promise<string> {
  const result = await runCommand("psql", [`postgresql://postgres@127.0.0.1:5432/${database}`, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-A", "-t", "-F", "|", "-c", sql], env);
  if (result.code !== 0) throw new Error(`psql failed for ${database}: ${result.stderr.trim().slice(0, 200)}`);
  return result.stdout;
}

export async function runVariant(variant: Variant): Promise<{ name: string; source: SchemaState; restored: SchemaState }> {
  const connection = assertRehearsalConnection(process.env.OECI_REHEARSAL_ADMIN_URL, process.env.OECI_REHEARSAL_CA_PEM);
  const id = runId(`${variant.name}${randomUUID()}`);
  let work: string | null = null;
  const admin = () => rehearsalEnvironment(connection, join(String(work), "ca.pem"), "postgres");
  const source = `oeci_acl_src_${id}`;
  const target = `oeci_acl_dst_${id}`;
  const names = [source, target];
  const roleName = variantRoleName(id);
  const passphrase = randomBytes(32).toString("base64");
  let ownedRole = false;
  const ownedDatabases: string[] = [];

  let primary: unknown;
  try {
    /* Setup that creates files happens inside the lifecycle, so a failure still cleans up. */
    work = mkdtempSync(join(tmpdir(), `oeci-acl-${id}-`));
    const caPath = join(work, "ca.pem");
    writeFileSync(caPath, connection.caPem, { mode: 0o600 });

    for (const name of names) {
      const taken = await runCommand("psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", `SELECT 1 FROM pg_database WHERE datname = '${name}'`], admin());
      if (taken.code !== 0) throw new Error(`checking for ${name} failed: ${taken.stderr.trim().slice(0, 200)}`);
      assertDatabaseAvailable(name, taken.stdout);

      const created = await runCommand("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", `CREATE DATABASE "${name}"`], admin());
      /* Ownership only after that database's own CREATE succeeded. */
      if (databaseOwnedAfterCreate(created.code, false)) ownedDatabases.push(name);
      if (created.code !== 0) throw new Error(`creating ${name} failed: ${created.stderr.trim().slice(0, 200)}`);
      const roles = await runCommand("psql", [`postgresql://postgres@127.0.0.1:5432/${name}`, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", PREPARE_ROLES_SQL], rehearsalEnvironment(connection, caPath, name));
      if (roles.code !== 0) throw new Error(`preparing roles in ${name} failed: ${roles.stderr.trim().slice(0, 200)}`);
    }

    const sourceEnv = rehearsalEnvironment(connection, caPath, source);
    const targetEnv = rehearsalEnvironment(connection, caPath, target);

    /* The destination's public schema must survive the restore as the same object. */
    const oidBefore = (await psql(target, targetEnv, SCHEMA_IDENTITY_SQL)).trim();
    const before = parseSchemaState(await psql(target, targetEnv, SCHEMA_STATE_SQL));

    /* Never alter a pre-existing role: if the per-run name is taken, this run owns nothing. */
    const existingRole = await runCommand("psql", [`postgresql://postgres@127.0.0.1:5432/${source}`, "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", `SELECT 1 FROM pg_roles WHERE rolname = '${roleName}'`], sourceEnv);
    if (existingRole.code !== 0) throw new Error(`checking for the variant role failed: ${existingRole.stderr.trim().slice(0, 200)}`);
    if (existingRole.stdout.trim() !== "") throw new Error(`the role ${roleName} already exists; refusing to adopt it`);

    const statements = [
      "CREATE TABLE public.variant_probe (id int PRIMARY KEY)",
      ...variant.setup.map((statement) => statement.replace(/\{\{role\}\}/g, roleName)),
    ];
    for (const statement of statements) {
      const applied = await runCommand("psql", [`postgresql://postgres@127.0.0.1:5432/${source}`, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-c", statement], sourceEnv);
      /* Ownership only after this run's own CREATE ROLE actually succeeded. */
      ownedRole = roleOwnedAfterCreate(statement, applied.code, ownedRole);
      if (applied.code !== 0) throw new Error(`source setup (${statement}) failed: ${applied.stderr.trim().slice(0, 200)}`);
    }

    const archivePath = join(work, "variant.dump.enc");
    await dumpAndEncrypt({ sourceUrl: `postgresql://postgres@127.0.0.1:5432/${source}`, env: sourceEnv, archivePath, passphrase });
    await authenticateAndRestore({ archivePath, passphrase, restoreUrl: `postgresql://postgres@127.0.0.1:5432/${target}`, localEnv: targetEnv, database: target });

    const readState = async (db: string, env: Record<string, string>) => parseSchemaState(await psql(db, env, SCHEMA_STATE_SQL));

    const sourceState = await readState(source, sourceEnv);
    const restoredState = await readState(target, targetEnv);
    if (restoredState.owner !== sourceState.owner) throw new Error(`${variant.name}: owner ${restoredState.owner}, expected ${sourceState.owner}`);
    if (restoredState.comment !== sourceState.comment) throw new Error(`${variant.name}: comment "${restoredState.comment}", expected "${sourceState.comment}"`);
    if (restoredState.acl !== sourceState.acl) throw new Error(`${variant.name}: ACL differs\n source ${sourceState.acl}\n restored ${restoredState.acl}`);

    const oidAfter = (await psql(target, targetEnv, SCHEMA_IDENTITY_SQL)).trim();
    assertSameSchemaOid(oidBefore, oidAfter, variant.name);
    /* The schema object is the same; its attributes legitimately follow the source. */
    void before;

    return { name: variant.name, source: sourceState, restored: restoredState };
  } catch (error) {
    primary = error;
    throw error;
  } finally {
    const cleanup = await cleanupVariantResources(
      { databases: ownedDatabases, role: ownedRole ? roleName : null },
      (sql) => runCommand("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-A", "-t", "-c", sql], admin()),
    );
    if (work) rmSync(work, { recursive: true, force: true });
    if (cleanup.errors.length) {
      /* The original failure must survive the cleanup failure. */
      const all = [primary, ...cleanup.errors].filter(Boolean) as Error[];
      throw new AggregateError(all, `cleanup failed for ${variant.name}: ${cleanup.errors.map((e) => e.message).join("; ")}`);
    }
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
