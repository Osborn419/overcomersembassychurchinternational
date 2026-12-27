import type { Metadata } from "next";
import { AreaShell, type NavItem } from "@/components/portal/shell";
import { requireAdmin } from "@/lib/auth/guards";
import { can, roleLabel } from "@/lib/rbac";
import { LogoutButton } from "@/components/portal/logout-button";
import Link from "next/link";

export const metadata: Metadata = {
  title: { default: "Administration", template: "%s · Administration" },
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireAdmin();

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
    ...(can(actor, "events.approve")
      ? [{ href: "/admin/approvals", label: "Confirm programmes", icon: "shield" as const }]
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
    ...(can(actor, "prayer.respond")
      ? [{ href: "/admin/prayer", label: "Prayer requests", icon: "heart" as const }]
      : []),
    ...(can(actor, "reports.view")
      ? [{ href: "/admin/reports", label: "Reports", icon: "list" as const }]
      : []),
    ...(can(actor, "activity.view")
      ? [{ href: "/admin/activity", label: "Activity log", icon: "activity" as const }]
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
