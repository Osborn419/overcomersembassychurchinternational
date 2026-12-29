import type { Metadata } from "next";
import { AreaShell, type NavItem } from "@/components/portal/shell";
import { requireAdmin } from "@/lib/auth/guards";
import { can, roleLabel } from "@/lib/rbac";
import { appStore } from "@/lib/messages/app-store";
import { messageCounts } from "@/lib/messages/store";
import { LogoutButton } from "@/components/portal/logout-button";
import Link from "next/link";

export const metadata: Metadata = {
  title: { default: "Administration", template: "%s · Administration" },
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireAdmin();

  /*
   * The unread count is a convenience for the nav; the page itself re-checks the
   * permission. A layout that fails must not take the whole admin area down, so
   * the count is best-effort.
   */
  const canMessages = can(actor, "messages.manage");
  const unreadMessages = canMessages
    ? await messageCounts(appStore).then((counts) => counts.unread).catch(() => 0)
    : 0;

  const items: NavItem[] = [
    { href: "/admin", label: "Overview", icon: "home" },
    ...(can(actor, "content.manage")
      ? [{ href: "/admin/content", label: "Website content", icon: "book" as const }]
      : []),
    ...(can(actor, "teachings.manage") || can(actor, "quizzes.manage")
      ? [{ href: "/admin/academy", label: "Teachings & quizzes", icon: "graduation" as const }]
      : []),
    ...(can(actor, "leaderboard.manage") || can(actor, "leaderboard.approve")
      ? [{ href: "/admin/recognition", label: "Monthly recognition", icon: "trophy" as const }]
      : []),
    ...(can(actor, "results.view")
      ? [{ href: "/admin/results", label: "Results", icon: "chart" as const }]
      : []),
    ...(can(actor, "members.view")
      ? [{ href: "/admin/members", label: "Members", icon: "users" as const }]
      : []),
    ...(can(actor, "admins.view")
      ? [{ href: "/admin/administrators", label: "Administrators", icon: "shield" as const }]
      : []),
    ...(can(actor, "events.manage")
      ? [{ href: "/admin/events", label: "Events", icon: "calendar" as const }]
      : []),
    ...(can(actor, "attendance.manage")
      ? [{ href: "/admin/attendance", label: "Attendance", icon: "users" as const }]
      : []),
    ...(can(actor, "visitors.manage")
      ? [{ href: "/admin/visitors", label: "Visitors", icon: "user" as const }]
      : []),
    ...(can(actor, "events.approve")
      ? [{ href: "/admin/approvals", label: "Confirm programmes", icon: "shield" as const }]
      : []),
    ...(can(actor, "promotions.manage") || can(actor, "promotions.approve")
      ? [{ href: "/admin/promotions", label: "Media & promotions", icon: "activity" as const }]
      : []),
    ...(can(actor, "audio.manage")
      ? [{ href: "/admin/audio", label: "Audio library", icon: "book" as const }]
      : []),
    ...(can(actor, "announcements.manage")
      ? [{ href: "/admin/announcements", label: "Announcements", icon: "bell" as const }]
      : []),
    ...(can(actor, "branches.manage")
      ? [{ href: "/admin/branches", label: "Branches", icon: "map" as const }]
      : []),
    ...(can(actor, "ministries.manage")
      ? [{ href: "/admin/ministries", label: "Ministries", icon: "users" as const }]
      : []),
    ...(canMessages
      ? [
          {
            href: "/admin/messages",
            label: "Contact messages",
            icon: "mail" as const,
            badge: unreadMessages > 0 ? unreadMessages : undefined,
          },
        ]
      : []),
    ...(can(actor, "prayer.respond")
      ? [{ href: "/admin/prayer", label: "Prayer requests", icon: "heart" as const }]
      : []),
    ...(can(actor, "live.manage")
      ? [{ href: "/admin/live", label: "Live section", icon: "activity" as const }]
      : []),
    ...(can(actor, "faq.manage")
      ? [{ href: "/admin/faq", label: "Public FAQ", icon: "list" as const }]
      : []),
    ...(can(actor, "biography.manage")
      ? [{ href: "/admin/pastor", label: "Head Pastor biography", icon: "book" as const }]
      : []),
    ...(can(actor, "testimonies.review")
      ? [{ href: "/admin/testimonies", label: "Testimonies", icon: "heart" as const }]
      : []),
    ...(can(actor, "finance.view")
      ? [{ href: "/admin/giving", label: "Giving", icon: "chart" as const }]
      : []),
    ...(can(actor, "reports.view")
      ? [{ href: "/admin/reports", label: "Reports", icon: "list" as const }]
      : []),
    ...(can(actor, "activity.view")
      ? [{ href: "/admin/activity", label: "Activity log", icon: "activity" as const }]
      : []),
    ...(can(actor, "settings.manage")
      ? [{ href: "/admin/security", label: "Data exposure", icon: "shield" as const }]
      : []),
    ...(can(actor, "settings.manage")
      ? [{ href: "/admin/settings", label: "Settings", icon: "settings" as const }]
      : []),
  ];

  return (
    <AreaShell
      items={items}
      title="Administration"
      subtitle={roleLabel(actor.role)}
      user={{ name: actor.fullName, email: actor.email, roleLabel: roleLabel(actor.role) }}
      footer={
        <div className="space-y-1">
          <Link
            href="/portal"
            className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-muted hover:bg-subtle hover:text-fg"
          >
            Member portal
          </Link>
          <LogoutButton />
        </div>
      }
    >
      {children}
    </AreaShell>
  );
}
