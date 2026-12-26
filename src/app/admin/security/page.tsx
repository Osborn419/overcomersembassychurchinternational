import { requireAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { readExposure, type ExposureQuery } from "@/lib/security/exposure";

export const metadata = { title: "Data exposure", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * What the Supabase client roles can reach, measured against the live database.
 *
 * This page exists because the answer changes: before `014_client_role_lockdown` is
 * applied it reads "not contained"; afterwards it reads "contained". A page that only
 * ever showed a reassuring constant would be worse than nothing, so every number here
 * is a query result, and a database that cannot be measured says so.
 */
export default async function SecurityAdminPage() {
  await requireAdmin("settings.manage");

  const query: ExposureQuery = async <T extends Record<string, unknown>>(sql: string, params?: unknown[]) =>
    q<T>(sql, params as never[] | undefined);

  const report = await readExposure(query);
  const bad = !report.contained;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Data exposure</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          The website connects to PostgreSQL directly as the table owner. It does not use
          the Supabase Data API, and no client key is served to a browser. This page shows
          what the Data API roles could still reach, so the answer is never assumed.
        </p>
      </header>

      <section
        className={`card p-5 ${bad ? "border-l-4 border-l-red-500" : "border-l-4 border-l-emerald-500"}`}
        aria-live="polite"
      >
        <p className="text-[13px] font-semibold text-fg">
          {bad ? "Not contained" : "Contained"}
        </p>
        <p className="mt-1 max-w-3xl text-[12px] leading-relaxed text-muted">
          {bad
            ? "At least one table is readable or writable through the anon or authenticated role, or a table has row level security turned off. Until migration 014_client_role_lockdown is applied, anyone holding the project's anon key can reach the tables listed below."
            : "No table is reachable through the anon or authenticated role, every table has row level security, and there are no policies. This is the deny-by-default posture 014_client_role_lockdown establishes."}
        </p>
        {report.missingRoles.length > 0 ? (
          <p className="mt-2 text-[11.5px] text-muted">
            Not measured for: {report.missingRoles.join(", ")} — those roles do not exist in this
            database, so the question could not be asked. That is reported as unknown, not as clear.
          </p>
        ) : null}
      </section>

      <section className="card grid gap-4 p-5 sm:grid-cols-4">
        <div>
          <p className="font-display text-2xl text-fg">{report.tables}</p>
          <p className="text-[11px] uppercase tracking-wide text-muted">Public tables</p>
        </div>
        <div>
          <p className="font-display text-2xl text-fg">{report.exposed.length}</p>
          <p className="text-[11px] uppercase tracking-wide text-muted">Reachable by a client role</p>
        </div>
        <div>
          <p className="font-display text-2xl text-fg">{report.withoutRls.length}</p>
          <p className="text-[11px] uppercase tracking-wide text-muted">Without row level security</p>
        </div>
        <div>
          <p className="font-display text-2xl text-fg">{report.policies}</p>
          <p className="text-[11px] uppercase tracking-wide text-muted">Policies</p>
        </div>
      </section>

      {report.exposed.length > 0 ? (
        <section className="card overflow-hidden">
          <table className="w-full text-left text-[12.5px]">
            <thead className="border-b border-line text-[11px] uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2.5">Table</th>
                <th className="px-4 py-2.5">RLS</th>
                <th className="px-4 py-2.5">anon read</th>
                <th className="px-4 py-2.5">authenticated read</th>
                <th className="px-4 py-2.5">anon write</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {report.exposed.map((row) => (
                <tr key={row.table}>
                  <td className="px-4 py-2 font-mono text-[11.5px] text-fg">{row.table}</td>
                  <td className="px-4 py-2">{row.rls ? "on" : "off"}</td>
                  <td className="px-4 py-2">{row.anonSelect ? "yes" : "no"}</td>
                  <td className="px-4 py-2">{row.authenticatedSelect ? "yes" : "no"}</td>
                  <td className="px-4 py-2">{row.anonWrite ? "yes" : "no"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <section className="card space-y-2 p-5 text-[12px] leading-relaxed text-muted">
        <h2 className="font-display text-lg text-fg">If this page says “not contained”</h2>
        <ol className="ml-4 list-decimal space-y-1">
          <li>
            Rotate the project&rsquo;s JWT secret and API keys, and disable the Data API or expose only
            an empty schema. The website is unaffected: it never calls that API.
          </li>
          <li>
            Apply <span className="font-mono text-[11.5px]">010</span>,{" "}
            <span className="font-mono text-[11.5px]">012</span>,{" "}
            <span className="font-mono text-[11.5px]">013</span> and{" "}
            <span className="font-mono text-[11.5px]">014</span> in one window, after a verified
            backup. That is the permanent fix, and this page is how you confirm it landed.
          </li>
          <li>
            Keep the <span className="font-mono text-[11.5px]">service_role</span> key out of every
            browser, script and repository. Row level security cannot contain it.
          </li>
        </ol>
        <p className="pt-1">
          The full procedure, including the evidence to collect and what it can and cannot prove, is
          in <span className="font-mono text-[11.5px]">docs/security/incident-containment.md</span>.
          An evidence snapshot for the record is taken with{" "}
          <span className="font-mono text-[11.5px]">npm run security:exposure</span>.
        </p>
      </section>
    </div>
  );
}
