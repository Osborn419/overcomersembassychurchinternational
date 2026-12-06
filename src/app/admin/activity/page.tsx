import { requireAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { readRows } from "@/lib/db/normalise";
import { formatInTimezone } from "@/lib/academy/periods";

export const metadata = { title: "Activity log" };
export const dynamic = "force-dynamic";

export default async function ActivityAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  await requireAdmin("activity.view");
  const params = await searchParams;
  const page = Math.max(1, Number(params.page ?? "1") || 1);
  const perPage = 60;

  const entries = readRows<{
    id: string;
    actor_name: string | null;
    actor_role: string | null;
    action: string;
    entity_type: string | null;
    entity_id: string | null;
    summary: string | null;
    created_at: string;
  }>(
    await q(
      `SELECT a.id, p.full_name AS actor_name, p.role AS actor_role, a.action,
              a.entity_type, a.entity_id, a.summary, a.created_at
         FROM activity_log a
         LEFT JOIN profiles p ON p.id = a.actor_id
        ORDER BY a.created_at DESC
        LIMIT $1 OFFSET $2`,
      [perPage + 1, (page - 1) * perPage],
    ),
  );

  const hasMore = entries.length > perPage;
  const visible = entries.slice(0, perPage);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Activity log</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          Every administrative action is recorded with the person, the time and the record affected.
          Entries cannot be edited or deleted from this screen.
        </p>
      </header>

      <section className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table min-w-[760px]">
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>Action</th>
                <th>Summary</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((entry) => (
                <tr key={entry.id}>
                  <td className="whitespace-nowrap text-[11.5px] text-muted">
                    {formatInTimezone(entry.created_at, "Africa/Accra", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </td>
                  <td className="text-[12px] text-fg">
                    {entry.actor_name ?? "System"}
                    <span className="block text-[10.5px] text-muted">{entry.actor_role ?? "—"}</span>
                  </td>
                  <td className="font-mono text-[11px] text-ink/80">{entry.action}</td>
                  <td className="text-[11.5px] text-muted">{entry.summary ?? "—"}</td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-[12.5px] text-muted">
                    No activity recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="flex items-center justify-between text-[11.5px] text-muted">
        <a
          href={`/admin/activity?page=${Math.max(1, page - 1)}`}
          className={page <= 1 ? "pointer-events-none text-muted" : "hover:text-fg"}
          aria-disabled={page <= 1 || undefined}
        >
          ← Newer
        </a>
        <span>Page {page}</span>
        <a
          href={`/admin/activity?page=${page + 1}`}
          className={!hasMore ? "pointer-events-none text-muted" : "hover:text-fg"}
          aria-disabled={!hasMore || undefined}
        >
          Older →
        </a>
      </div>
    </div>
  );
}
