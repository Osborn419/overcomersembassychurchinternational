import { requireActor } from "@/lib/auth/guards";
import { getNotifications } from "@/components/portal/data";
import { EmptyState, ButtonLink, Badge } from "@/components/ui";
import { formatInTimezone } from "@/lib/academy/periods";
import { MarkAllRead } from "@/components/portal/mark-all-read";
import Link from "next/link";
import { q } from "@/lib/db";

export const metadata = { title: "Notifications" };
export const dynamic = "force-dynamic";

function notificationKindLabel(kind: string): string {
  if (kind === "contact_message") return "Contact message";
  return kind.replaceAll("_", " ");
}

export default async function NotificationsPage() {
  const actor = await requireActor("/portal/notifications");
  const notifications = await getNotifications(actor.id, 50);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-fg">Notifications</h1>
          <p className="mt-1 text-[13px] text-muted">Church, account and learning updates that need your attention.</p>
        </div>
        {notifications.some((item) => !item.readAt) && <MarkAllRead />}
      </header>

      {notifications.length === 0 ? (
        <EmptyState
          title="Nothing yet"
          body="When something needs your attention — such as results, announcements, recognition or an office message for authorised staff — it will appear here."
          action={<ButtonLink href="/portal/academy" size="sm">Start learning</ButtonLink>}
        />
      ) : (
        <ul className="card divide-y divide-line">
          {notifications.map((notification) => (
            <li key={notification.id} className={`px-5 py-4 ${notification.readAt ? "" : "bg-[color-mix(in oklab,var(--color-gold) 6%,var(--t-surface))]"}`}>
              <div className="flex flex-wrap items-center gap-2">
                {!notification.readAt && <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-label="Unread" />}
                <p className="text-[13px] font-semibold text-fg">{notification.title}</p>
                <Badge tone="neutral">{notificationKindLabel(notification.kind)}</Badge>
              </div>
              {notification.body && (
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{notification.body}</p>
              )}
              <div className="mt-1.5 flex items-center gap-3">
                <p className="text-[10.5px] text-muted">{formatInTimezone(notification.createdAt)}</p>
                {notification.href && (
                  <Link href={notification.href} className="text-[11.5px] font-semibold text-gold-deep hover:underline">
                    Open
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
