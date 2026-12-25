import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { can, roleLabel } from "@/lib/rbac";
import { loadDashboardData } from "@/lib/admin/dashboard";
import { q } from "@/lib/db";
import { Badge, ButtonLink, Notice } from "@/components/ui";
import { periodKey, periodLabel, formatInTimezone } from "@/lib/academy/periods";
import { getCycle } from "@/lib/academy/recognition";
import { PENDING_VERIFICATION } from "@/lib/church";
import { appStore } from "@/lib/messages/app-store";
import { deliveryHealth } from "@/lib/messages/store";

export const dynamic = "force-dynamic";

export default async function AdminOverview() {
  const actor = await requireAdmin();
  const period = periodKey(new Date());
  const cycle = await getCycle(period);

  /*
   * Every figure is fetched through the scoped loader: unauthorised queries are
   * not executed at all, so nothing to leak ever reaches this component or the
   * RSC payload. `null` means "not permitted" and renders no card.
   */
  const data = await loadDashboardData(actor, q);

  const cards = [
    data.members && { label: "Active members", value: data.members.active, href: can(actor, "members.view") ? "/admin/members" : null },
    data.members && { label: "Joined in 30 days", value: data.members.joinedIn30Days, href: null },
    data.assessments && { label: "Assessments (30 days)", value: data.assessments.submittedIn30Days, href: can(actor, "results.view") ? "/admin/results" : null },
    data.prayer && { label: "Open prayer requests", value: data.prayer.open, href: can(actor, "prayer.respond") ? "/admin/prayer" : null },
    // No visitor-request card. It is not merely hidden by permission: the count
    // is never queried, so nothing can reach this component or the RSC payload.
  ].filter((card): card is { label: string; value: number; href: string | null } => Boolean(card));

  /*
   * Delivery alert (MSG8). Shown only to administrators who handle messages, and
   * only when a notification has actually failed — an open X15 decision is not a
   * failure, so an unconfigured provider alone raises nothing here.
   */
  const delivery = can(actor, "messages.manage")
    ? await deliveryHealth(appStore).catch(() => null)
    : null;
  const brokenNotifications = (delivery?.failed ?? 0) + (delivery?.abandoned ?? 0);

  const recentActivity = data.recentActivity;

  const permissionGroups = new Map<string, typeof actor.permissions>();
  for (const permission of actor.permissions) {
    // Grouped for a compact "what you can do" panel.
    const key = permission.split(".")[0];
    permissionGroups.set(key, [...(permissionGroups.get(key) ?? []), permission]);
  }

  return (
    <div className="space-y-6">
      {brokenNotifications > 0 && (
        <Notice tone="error" title="Contact message email needs attention">
          {brokenNotifications} notification{brokenNotifications === 1 ? "" : "s"} could not be
          delivered. The messages themselves are saved —{" "}
          <Link href="/admin/messages" className="underline">
            open the contact message inbox
          </Link>{" "}
          to read them and see what happened.
        </Notice>
      )}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl text-fg">Administration overview</h1>
          <p className="mt-1 text-[13px] text-muted">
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
              <p className="text-[10.5px] uppercase tracking-[0.14em] text-muted">{card.label}</p>
              <p className="mt-1 font-display text-2xl text-fg">{card.value}</p>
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
            <h2 className="text-[13px] font-semibold text-fg">Monthly recognition</h2>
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
          <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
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
          <h2 className="text-[13px] font-semibold text-fg">Your permissions</h2>
          {actor.role === "super_admin" ? (
            <p className="mt-2 text-[12px] leading-relaxed text-muted">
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
                <li className="text-[12px] text-muted">No administrative permissions.</li>
              )}
            </ul>
          )}
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Still to be supplied</h2>
          <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
            These items keep the public site honest. Supply them and the placeholders disappear.
          </p>
          <ul className="mt-3 space-y-2">
            {Object.values(PENDING_VERIFICATION)
              .slice(0, 6)
              .map((item) => (
                <li key={item.subject} className="flex items-start gap-2 text-[12px] text-ink/80">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warn-bg0" />
                  <span>
                    <span className="font-medium">{item.subject}</span>
                    <span className="block text-[11px] text-muted">{item.needs}</span>
                  </span>
                </li>
              ))}
          </ul>
        </section>

        {can(actor, "activity.view") && (
        <section className="card p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-fg">Recent administrative activity</h2>
            <Link href="/admin/activity" className="text-[11.5px] font-semibold text-gold-deep">
              Full log
            </Link>
          </div>
          {recentActivity.length === 0 ? (
            <p className="mt-3 text-[12px] text-muted">No administrative actions recorded yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {recentActivity.map((entry) => (
                <li key={entry.id} className="py-2">
                  <p className="text-[12px] font-medium text-fg">{entry.summary ?? entry.action}</p>
                  <p className="text-[10.5px] text-muted">
                    {entry.actor_email ?? "system"} · {formatInTimezone(entry.created_at, "Africa/Accra", { hour: "2-digit", minute: "2-digit" })}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
        )}
      </div>
    </div>
  );
}
