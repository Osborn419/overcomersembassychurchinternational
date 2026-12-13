import { requireAdmin } from "@/lib/auth/guards";
import { getEvents } from "@/lib/content";
import { Badge } from "@/components/ui";
import { EventForm } from "@/components/admin/content-forms";
import { formatInTimezone } from "@/lib/academy/periods";
import { isSuperAdmin } from "@/lib/rbac";
import { EMPTY_EVENT_MEDIA, getEventMedia } from "@/lib/media/store";

export const metadata = { title: "Events" };
export const dynamic = "force-dynamic";

export default async function EventsAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  const actor = await requireAdmin("events.manage");
  const params = await searchParams;
  const events = await getEvents(true);
  const editing = events.find((event) => event.id === params.edit);

  /*
   * One query for the media of every listed event: the poster thumbnail in the
   * list and the editor both read from it, so opening an event cannot show a
   * different set of media from the one that is published.
   */
  const mediaByEvent = await getEventMedia(events.map((event) => event.id));
  const editingMedia = editing ? mediaByEvent.get(editing.id) ?? EMPTY_EVENT_MEDIA : null;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Events &amp; programmes</h1>
        <p className="mt-1 text-[13px] text-muted">
          Events become public only when published with a confirmed date and venue.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">All events ({events.length})</h2>
          </div>
          <ul className="divide-y divide-line">
            {events.map((event) => (
              <li key={event.id} className="flex items-start justify-between gap-3 px-5 py-3.5">
                {mediaByEvent.get(event.id)?.poster && (
                  <img
                    src={mediaByEvent.get(event.id)!.poster!.url}
                    alt=""
                    className="h-12 w-12 shrink-0 rounded-[8px] border border-rule object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[12.5px] font-semibold text-fg">{event.title}</p>
                    <Badge tone={event.contentStatus === "verified" ? "success" : "pending"}>
                      {event.contentStatus === "verified" ? "published" : "draft"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-muted">
                    {event.startsAt
                      ? formatInTimezone(event.startsAt, event.timezone, {
                          day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
                        })
                      : "date not supplied"}
                    {event.venue ? ` · ${event.venue}` : ""}
                    {event.registeredCount > 0 && ` · ${event.registeredCount} registered`}
                  </p>
                </div>
                <a href={`/admin/events?edit=${event.id}`} className="shrink-0 text-[11.5px] font-semibold text-gold-deep hover:underline">
                  Edit
                </a>
              </li>
            ))}
            {events.length === 0 && (
              <li className="px-5 py-8 text-center text-[12.5px] text-muted">No events yet.</li>
            )}
          </ul>
        </section>

        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">{editing ? `Edit ${editing.title}` : "Create an event"}</h2>
          <div className="mt-4">
            <EventForm
              key={editing?.id ?? "new"}
              event={
                editing
                  ? {
                      id: editing.id,
                      title: editing.title,
                      summary: editing.summary,
                      description: editing.description,
                      category: editing.category,
                      startsAt: editing.startsAt,
                      endsAt: editing.endsAt,
                      venue: editing.venue,
                      requiresRegistration: editing.requiresRegistration,
                      capacity: editing.capacity,
                      isPublished: editing.contentStatus === "verified",
                      media: editingMedia
                        ? {
                            poster: editingMedia.poster
                              ? { assetId: editingMedia.poster.assetId, url: editingMedia.poster.url }
                              : null,
                            photos: editingMedia.photos.map((photo) => ({
                              assetId: photo.assetId,
                              url: photo.url,
                            })),
                            video: editingMedia.video
                              ? {
                                  assetId: editingMedia.video.assetId,
                                  url: editingMedia.video.url,
                                  external: editingMedia.video.external,
                                }
                              : null,
                          }
                        : undefined,
                      canManageMedia: isSuperAdmin(actor),
                    }
                  : undefined
              }
            />
          </div>
          {editing && (
            <a href="/admin/events" className="mt-3 inline-block text-[11.5px] text-muted hover:text-fg">
              Cancel edit / create a new event
            </a>
          )}
        </section>
      </div>
    </div>
  );
}
