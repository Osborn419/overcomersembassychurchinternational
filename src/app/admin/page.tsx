import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { can, roleLabel } from "@/lib/rbac";
import { q, queryOne } from "@/lib/db";
import { Badge, ButtonLink } from "@/components/ui";
import { periodKey, periodLabel, formatInTimezone } from "@/lib/academy/periods";
import { getCycle } from "@/lib/academy/recognition";
import { PENDING_VERIFICATION } from "@/lib/church";

export const dynamic = "force-dynamic";

export default async function AdminOverview() {
  const actor = await requireAdmin();
  const period = periodKey(new Date());
  const cycle = await getCycle(period);

  const [members, newMembers, attempts, openPrayer, visits, recentActivity, drafts] =
    await Promise.all([
      queryOne<{ total: number }>("SELECT COUNT(*)::int AS total FROM profiles WHERE status = 'active'"),
      queryOne<{ total: number }>(
        "SELECT COUNT(*)::int AS total FROM profiles WHERE created_at > now() - interval '30 days'",
      ),
      queryOne<{ total: number }>(
        "SELECT COUNT(*)::int AS total FROM attempts WHERE status = 'submitted' AND submitted_at > now() - interval '30 days'",
      ),
      queryOne<{ total: number }>(
        "SELECT COUNT(*)::int AS total FROM prayer_requests WHERE status = 'open'",
      ),
      queryOne<{ total: number }>(
        "SELECT COUNT(*)::int AS total FROM visit_requests WHERE status = 'new'",
      ),
      q<{ id: string; action: string; summary: string | null; actor_email: string | null; created_at: string }>(
        "SELECT id::text, action, summary, actor_email, created_at FROM activity_log ORDER BY created_at DESC LIMIT 8",
      ),
      queryOne<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM teachings WHERE is_published = false
         UNION ALL SELECT COUNT(*)::int FROM quizzes WHERE is_published = false`,
      ),
    ]);

  const cards = [
    { label: "Active members", value: members?.total ?? 0, href: can(actor, "members.view") ? "/admin/members" : null },
    { label: "Joined in 30 days", value: newMembers?.total ?? 0, href: null },
    { label: "Assessments (30 days)", value: attempts?.total ?? 0, href: can(actor, "results.view") ? "/admin/results" : null },
    { label: "Open prayer requests", value: openPrayer?.total ?? 0, href: can(actor, "prayer.respond") ? "/admin/prayer" : null },
    { label: "New visit requests", value: visits?.total ?? 0, href: null },
  ];

  const permissionGroups = new Map<string, typeof actor.permissions>();
  for (const permission of actor.permissions) {
    // Grouped for a compact "what you can do" panel.
    const key = permission.split(".")[0];
    permissionGroups.set(key, [...(permissionGroups.get(key) ?? []), permission]);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl text-ink">Administration overview</h1>
          <p className="mt-1 text-[13px] text-stone">
            {roleLabel(actor.role)} · signed in as {actor.email}
          </p>
        </div>
        <Badge tone={actor.role === "super_admin" ? "gold" : "ink"}>
          {actor.role === "super_admin" ? "Super Admin" : "Scoped administrator"}
        </Badge>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map((card) => {
          const body = (
            <>
              <p className="text-[10.5px] uppercase tracking-[0.14em] text-stone/70">{card.label}</p>
              <p className="mt-1 font-display text-2xl text-ink">{card.value}</p>
            </>
          );
          return card.href ? (
            <Link key={card.label} href={card.href} className="card card-hover p-4">
              {body}
            </Link>
          ) : (
            <div key={card.label} className="card p-4">
              {body}
            </div>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-ink">Monthly recognition</h2>
            <Badge
              tone={
                cycle?.status === "published"
                  ? "success"
                  : cycle?.status === "approved"
                    ? "gold"
                    : cycle?.status === "pending_approval"
                      ? "warn"
                      : "neutral"
              }
            >
              {cycle?.status?.replace("_", " ") ?? "not started"}
            </Badge>
          </div>
          <p className="mt-2 text-[12.5px] leading-relaxed text-stone">
            {periodLabel(period)} ·{" "}
            {cycle?.status === "published"
              ? `Published ${cycle.publishedAt ? formatInTimezone(cycle.publishedAt) : ""}`
              : cycle?.status === "approved"
                ? "Winners approved — publish the announcement when ready."
                : cycle?.status === "pending_approval"
                  ? "Rankings prepared and awaiting the Head Pastor's approval."
                  : "Scores are being collected from this month's assessments."}
          </p>
          {can(actor, "leaderboard.manage") || can(actor, "leaderboard.approve") ? (
            <ButtonLink href="/admin/recognition" size="sm" className="mt-3">
              Open recognition
            </ButtonLink>
          ) : null}
        </section>

        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-ink">Your permissions</h2>
          {actor.role === "super_admin" ? (
            <p className="mt-2 text-[12px] leading-relaxed text-stone">
              Full authority as Head Pastor: administrators, permissions, content, academy, results,
              recognition approval and settings.
            </p>
          ) : (
            <ul className="mt-3 space-y-1.5">
              {[...permissionGroups.keys()].map((group) => (
                <li key={group} className="flex items-center gap-2 text-[12px] text-ink/80">
                  <span className="h-1 w-1 rounded-full bg-gold" />
                  {group}
                </li>
              ))}
              {actor.permissions.length === 0 && (
                <li className="text-[12px] text-stone">No administrative permissions.</li>
              )}
            </ul>
          )}
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-ink">Awaiting the church</h2>
          <p className="mt-1.5 text-[12px] leading-relaxed text-stone">
            These items keep the public site honest. Supply them and the placeholders disappear.
          </p>
          <ul className="mt-3 space-y-2">
            {Object.values(PENDING_VERIFICATION)
              .slice(0, 6)
              .map((item) => (
                <li key={item.subject} className="flex items-start gap-2 text-[12px] text-ink/80">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span>
                    <span className="font-medium">{item.subject}</span>
                    <span className="block text-[11px] text-stone">{item.needs}</span>
                  </span>
                </li>
              ))}
          </ul>
        </section>

        <section className="card p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-ink">Recent administrative activity</h2>
            {can(actor, "activity.view") && (
              <Link href="/admin/activity" className="text-[11.5px] font-semibold text-gold-deep">
                Full log
              </Link>
            )}
          </div>
          {recentActivity.length === 0 ? (
            <p className="mt-3 text-[12px] text-stone">No administrative actions recorded yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {recentActivity.map((entry) => (
                <li key={entry.id} className="py-2">
                  <p className="text-[12px] font-medium text-ink">{entry.summary ?? entry.action}</p>
                  <p className="text-[10.5px] text-stone">
                    {entry.actor_email ?? "system"} · {formatInTimezone(entry.created_at, "Africa/Accra", { hour: "2-digit", minute: "2-digit" })}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
