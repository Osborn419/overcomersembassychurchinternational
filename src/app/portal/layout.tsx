import type { Metadata } from "next";
import { AreaShell, type NavItem } from "@/components/portal/shell";
import { requireActor } from "@/lib/auth/guards";
import { getUnreadCount } from "@/components/portal/data";
import { isAdminRole, roleLabel } from "@/lib/rbac";
import { LogoutButton } from "@/components/portal/logout-button";
import Link from "next/link";

export const metadata: Metadata = {
  title: { default: "Member Portal", template: "%s · Member Portal" },
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireActor("/portal");
  const unread = await getUnreadCount(actor.id).catch(() => 0);

  const items: NavItem[] = [
    { href: "/portal", label: "Dashboard", icon: "home" },
    { href: "/portal/academy", label: "My learning", icon: "graduation" },
    { href: "/portal/results", label: "Quiz results", icon: "chart" },
    { href: "/portal/achievements", label: "Achievements", icon: "award" },
    { href: "/portal/leaderboard", label: "Monthly ranking", icon: "trophy" },
    { href: "/portal/events", label: "Events", icon: "calendar" },
    { href: "/portal/announcements", label: "Announcements", icon: "bell" },
    { href: "/portal/notifications", label: "Notifications", icon: "mail", badge: unread },
    { href: "/portal/attendance", label: "My attendance", icon: "users" },
    { href: "/portal/giving", label: "My giving", icon: "activity" },
    { href: "/portal/prayer", label: "Prayer requests", icon: "heart" },
    { href: "/portal/profile", label: "Profile & privacy", icon: "user" },
  ];

  return (
    <AreaShell
      items={items}
      title="Member Portal"
      subtitle={`Signed in as ${actor.email}`}
      user={{ name: actor.fullName, email: actor.email, roleLabel: roleLabel(actor.role) }}
      footer={
        <div className="space-y-1">
          {isAdminRole(actor.role) && (
            <Link
              href="/admin"
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-gold-deep hover:bg-subtle"
            >
              Administration
            </Link>
          )}
          <LogoutButton />
        </div>
      }
    >
      {children}
    </AreaShell>
  );
}
