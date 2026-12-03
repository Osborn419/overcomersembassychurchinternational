import { requireAdmin } from "@/lib/auth/guards";
import { getEvents } from "@/lib/content";
import { Badge } from "@/components/ui";
import { EventForm } from "@/components/admin/content-forms";
import { formatInTimezone } from "@/lib/academy/periods";

export const metadata = { title: "Events" };
export const dynamic = "force-dynamic";

export default async function EventsAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  await requireAdmin("events.manage");
  const params = await searchParams;
  const events = await getEvents(true);
  const editing = events.find((event) => event.id === params.edit);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-ink">Events &amp; programmes</h1>
        <p className="mt-1 text-[13px] text-stone">
          Events become public only when published with a confirmed date and venue.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
        <section className="card overflow-hidden">
          <div className="border-b border-line px-5 py-4">
            <h2 className="text-[13px] font-semibold text-ink">All events ({events.length})</h2>
          </div>
          <ul className="divide-y divide-line">
            {events.map((event) => (
              <li key={event.id} className="flex items-start justify-between gap-3 px-5 py-3.5">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[12.5px] font-semibold text-ink">{event.title}</p>
                    <Badge tone={event.contentStatus === "verified" ? "success" : "pending"}>
                      {event.contentStatus === "verified" ? "published" : "draft"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-stone">
                    {event.startsAt
                      ? formatInTimezone(event.startsAt, event.timezone, {
                          day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
                        })
                      : "date awaiting confirmation"}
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
              <li className="px-5 py-8 text-center text-[12.5px] text-stone">No events yet.</li>
            )}
          </ul>
        </section>

        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-ink">{editing ? `Edit ${editing.title}` : "Create an event"}</h2>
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
                    }
                  : undefined
              }
            />
          </div>
          {editing && (
            <a href="/admin/events" className="mt-3 inline-block text-[11.5px] text-stone hover:text-ink">
              Cancel edit / create a new event
            </a>
          )}
        </section>
      </div>
    </div>
  );
}
