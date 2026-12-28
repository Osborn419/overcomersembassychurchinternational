import { requireActor } from "@/lib/auth/guards";
import { getAnnouncements } from "@/lib/content";
import { Badge } from "@/components/ui";
import { formatInTimezone } from "@/lib/academy/periods";

export const metadata = { title: "Announcements" };
export const dynamic = "force-dynamic";

export default async function AnnouncementsPage() {
  await requireActor("/portal/announcements");
  const announcements = await getAnnouncements(20, "members");

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Announcements</h1>
        <p className="mt-1 text-[13px] text-muted">Official notices from the church office.</p>
      </header>

      {announcements.length === 0 ? (
        <div className="card p-8 text-center text-[13px] text-muted">No announcements at the moment.</div>
      ) : (
        <ul className="space-y-3">
          {announcements.map((announcement) => (
            <li key={announcement.id} className="card p-5">
              <div className="flex flex-wrap items-center gap-2">
                {announcement.importance === "high" && <Badge tone="gold">Important</Badge>}
                <Badge tone="neutral">{announcement.category}</Badge>
                {announcement.publishAt && (
                  <span className="text-[10.5px] text-muted">
                    {formatInTimezone(announcement.publishAt)}
                  </span>
                )}
              </div>
              <h2 className="mt-2 text-[14.5px] font-semibold text-fg">{announcement.title}</h2>
              <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-muted">
                {announcement.body}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
