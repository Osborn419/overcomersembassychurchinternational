/**
 * A read-only snapshot of who can reach what, for the incident record.
 *
 *   DATABASE_URL='<production URL>' npm run security:exposure -- --out evidence.json
 *
 * It answers, with evidence rather than assertion: which tables exist, whether row
 * level security is on, which client-role privileges are granted, what policies
 * exist, what the Supabase roles are allowed to bypass, and how many rows each table
 * holds. It reads **no row content** — no email, no phone number, no message body —
 * because the question is what was reachable, not what it said.
 *
 * The output is JSON with a SHA-256 of its own body, so a copy can be shown later to
 * be the one that was taken. Nothing here writes to the database.
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { getDriver } from "../../src/lib/db/index";

type Row = Record<string, unknown>;

const argValue = (name: string): string | null => {
  const index = process.argv.indexOf(name);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
};

async function main() {
  const out = argValue("--out") ?? argValue("-o");
  const driver = await getDriver();

  const rows = async <T extends Row>(sql: string): Promise<T[] | null> => {
    try {
      return (await driver.query(sql)) as T[];
    } catch (error) {
      // A missing role or an unsupported function is recorded as null, not as an
      // empty answer: "could not ask" and "nothing there" are different facts.
      return null;
    }
  };

  const identity = await rows<Row>(
    `SELECT current_user AS db_role,
            current_database() AS database,
            current_setting('server_version') AS server_version,
            (SELECT coalesce(ssl::text, 'false') FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls,
            (SELECT coalesce(version, 'none') FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls_version`,
  );

  const ledger = await rows<Row>(
    "SELECT name, applied_at::text AS applied_at FROM public.schema_migrations ORDER BY name",
  );

  /*
   * The roles are read first, because `has_table_privilege('anon', ...)` is an error
   * rather than a false on a server with no anon role. When a role is absent the
   * column is null and a note says so — the table list must never be lost to a
   * question that could not be asked.
   */
  const roles = await rows<Row>(`
    SELECT rolname, rolsuper, rolbypassrls, rolcanlogin, rolinherit
      FROM pg_roles
     WHERE rolname IN ('anon', 'authenticated', 'service_role', 'postgres', 'authenticator')
     ORDER BY rolname
  `);

  const knownRoles = new Set((roles ?? []).map((row) => String(row.rolname)));
  const privilege = (role: string, action: string, alias: string) =>
    knownRoles.has(role)
      ? `has_table_privilege('${role}', c.oid, '${action}') AS ${alias}`
      : `NULL::boolean AS ${alias}`;

  const tables = await rows<Row>(`
    SELECT c.relname AS table_name,
           pg_get_userbyid(c.relowner) AS owner,
           c.relrowsecurity AS rls_enabled,
           c.relforcerowsecurity AS rls_forced,
           ${privilege("anon", "SELECT", "anon_select")},
           ${privilege("anon", "INSERT", "anon_insert")},
           ${privilege("anon", "UPDATE", "anon_update")},
           ${privilege("anon", "DELETE", "anon_delete")},
           ${privilege("authenticated", "SELECT", "authenticated_select")},
           ${privilege("authenticated", "INSERT", "authenticated_insert")},
           ${privilege("authenticated", "UPDATE", "authenticated_update")},
           ${privilege("authenticated", "DELETE", "authenticated_delete")},
           ${privilege("service_role", "SELECT", "service_role_select")}
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'
     ORDER BY c.relname
  `);

  const policies = await rows<Row>(`
    SELECT c.relname AS table_name, p.polname AS policy, p.polcmd::text AS command,
           (SELECT string_agg(r.rolname, ',' ORDER BY r.rolname)
              FROM unnest(p.polroles) AS ro(oid) JOIN pg_roles r ON r.oid = ro.oid) AS roles
      FROM pg_policy p
      JOIN pg_class c ON c.oid = p.polrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
     ORDER BY c.relname, p.polname
  `);

  const defaults = await rows<Row>(`
    SELECT pg_get_userbyid(d.defaclrole) AS granted_by,
           n.nspname AS schema,
           d.defaclobjtype AS object_type,
           pg_get_userbyid(d.defaclacl::oid[]) AS unused_placeholder,
           array_to_string(d.defaclacl, ',') AS acl
      FROM pg_default_acl d
      LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
     ORDER BY 1, 2, 3
  `);

  /* Counts only. The snapshot must never become a copy of the church's data. */
  const counts: Array<{ table: string; rows: number | null }> = [];
  for (const table of tables ?? []) {
    const name = String(table.table_name);
    const counted = await rows<Row>(`SELECT count(*)::bigint AS n FROM public."${name.replace(/"/g, '""')}"`);
    counts.push({ table: name, rows: counted ? Number(counted[0]?.n ?? 0) : null });
  }

  const missingRoles = ["anon", "authenticated", "service_role"].filter(
    (role) => (roles ?? []).every((row) => String(row.rolname) !== role),
  );
  const clientRolesKnown = !missingRoles.includes("anon") && !missingRoles.includes("authenticated");

  /* A count is only reported when the question could actually be asked. */
  const exposed = clientRolesKnown
    ? (tables ?? []).filter(
        (table) => table.anon_select === true || table.authenticated_select === true,
      ).length
    : null;
  const withoutRls = tables ? tables.filter((table) => table.rls_enabled !== true).length : null;

  const body = {
    schema: "oeci.exposure-snapshot/1",
    capturedAtUtc: new Date().toISOString(),
    identity: identity?.[0] ?? null,
    migrationLedger: ledger,
    summary: {
      tables: tables?.length ?? null,
      tablesReadableByClientRoles: exposed,
      tablesWithoutRls: withoutRls,
      policies: policies?.length ?? null,
      postgresMajor: identity?.[0] ? String(identity[0].server_version).split(".")[0] : null,
    },
    tables,
    policies,
    roles,
    defaultPrivileges: defaults,
    rowCounts: counts,
    missingRoles,
    notes: [
      "Read-only. No row content is read, selected or stored.",
      "Row counts are the count at capture time; they are not a record of what was accessed historically.",
      "A null collection means the question could not be asked (for example, a role that does not exist), not that the answer was empty.",
    ],
  };

  const canonical = JSON.stringify(body, Object.keys(body).sort());
  const sha256 = createHash("sha256").update(canonical).digest("hex");
  const document = { ...body, sha256 };

  const text = JSON.stringify(document, null, 2);
  if (out) {
    writeFileSync(out, `${text}\n`, { mode: 0o600 });
    console.log(`evidence written to ${out}`);
    console.log(`sha256 ${sha256}`);
  } else {
    console.log(text);
  }

  console.log(
    `\ntables ${body.summary.tables} | readable by anon/authenticated ${body.summary.tablesReadableByClientRoles} | ` +
      `without RLS ${body.summary.tablesWithoutRls} | policies ${body.summary.policies}`,
  );

  if ("close" in driver && typeof driver.close === "function") {
    await driver.close();
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`the snapshot could not be taken: ${message}`);
  process.exit(2);
});
