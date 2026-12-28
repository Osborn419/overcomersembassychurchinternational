import { requireAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { readRows } from "@/lib/db/normalise";
import { Badge } from "@/components/ui";
import { AnnouncementForm, DeleteAnnouncementForm } from "@/components/admin/content-forms";
import { formatInTimezone } from "@/lib/academy/periods";

export const metadata = { title: "Announcements" };
export const dynamic = "force-dynamic";

export default async function AnnouncementsAdminPage() {
  await requireAdmin("announcements.manage");
  const announcements = readRows<{
    id: string;
    title: string;
    body: string | null;
    importance: string;
    category: string;
    audience: string;
    is_published: boolean;
    publish_at: string | null;
  }>(
    await q(
      `SELECT id, title, body, importance, category, audience, is_published, publish_at
         FROM announcements ORDER BY created_at DESC LIMIT 50`,
    ),
  );

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Announcements</h1>
        <p className="mt-1 text-[13px] text-muted">
          Public notices also appear on the website. Members-only and recognition notices stay in the portal.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">New announcement</h2>
          <div className="mt-4">
            <AnnouncementForm />
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">Recent ({announcements.length})</h2>
          </div>
          <ul className="divide-y divide-line">
            {announcements.map((announcement) => (
              <li key={announcement.id} className="px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="whitespace-pre-wrap break-words text-[12.5px] font-semibold text-fg">{announcement.title}</p>
                  <Badge tone={announcement.is_published ? "success" : "neutral"}>
                    {announcement.is_published ? "Published" : "Draft"}
                  </Badge>
                  {announcement.importance === "high" && <Badge tone="gold">Important</Badge>}
                  <Badge tone="neutral">{announcement.category === "recognition" ? "members" : announcement.audience}</Badge>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-[11.5px] leading-relaxed text-muted">
                  {announcement.body}
                </p>
                <div className="mt-1.5 flex items-center gap-3">
                  <span className="text-[10.5px] text-muted">
                    {announcement.publish_at ? formatInTimezone(announcement.publish_at) : "unscheduled"}
                  </span>
                  <DeleteAnnouncementForm id={announcement.id} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
