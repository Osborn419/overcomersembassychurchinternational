import { requireActor } from "@/lib/auth/guards";
import { getEvents } from "@/lib/content";
import { getMyEventRegistrations } from "@/components/portal/data";
import { Badge, ButtonLink, EmptyState } from "@/components/ui";
import { formatInTimezone } from "@/lib/academy/periods";
import { EventRegisterForm } from "@/components/forms/event-register-form";

export const metadata = { title: "Events" };
export const dynamic = "force-dynamic";

export default async function PortalEventsPage() {
  const actor = await requireActor("/portal/events");
  const [events, registrations] = await Promise.all([
    getEvents(),
    getMyEventRegistrations(actor.id),
  ]);

  const registeredIds = new Set(
    registrations.map((registration) => registration.title),
  );

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-ink">Events &amp; programmes</h1>
        <p className="mt-1 text-[13px] text-stone">
          Register for programmes that need a place reserved for you.
        </p>
      </header>

      {registrations.length > 0 && (
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-ink">My registrations</h2>
          <ul className="mt-3 divide-y divide-line">
            {registrations.map((registration) => (
              <li key={registration.id} className="flex items-center justify-between gap-3 py-2.5">
                <div>
                  <p className="text-[12.5px] font-medium text-ink">{registration.title}</p>
                  <p className="text-[10.5px] text-stone">
                    {registration.startsAt ? formatInTimezone(registration.startsAt, registration.timezone) : "Date TBC"}
                    {registration.guests > 0 && ` · ${registration.guests} guest(s)`}
                  </p>
                </div>
                <Badge tone="success">{registration.status}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}

      {events.length === 0 ? (
        <EmptyState
          title="No programmes published yet"
          body="The church is confirming the calendar. Check the announcements page for updates."
          action={<ButtonLink href="/portal/announcements" variant="outline" size="sm">Announcements</ButtonLink>}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {events.map((event) => (
            <article key={event.id} className="card p-5">
              <div className="flex items-start justify-between gap-2">
                <Badge tone="gold">{event.category}</Badge>
                {event.contentStatus !== "verified" && <Badge tone="pending">Details pending</Badge>}
              </div>
              <h2 className="mt-2.5 font-display text-lg text-ink">{event.title}</h2>
              <p className="mt-1 text-[12.5px] leading-relaxed text-stone">{event.summary}</p>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-[11.5px]">
                <div>
                  <dt className="text-stone/60">When</dt>
                  <dd className="text-ink">
                    {event.startsAt
                      ? formatInTimezone(event.startsAt, event.timezone, {
                          weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
                        })
                      : "Awaiting confirmation"}
                  </dd>
                </div>
                <div>
                  <dt className="text-stone/60">Where</dt>
                  <dd className="text-ink">{event.venue ?? "Awaiting confirmation"}</dd>
                </div>
              </dl>
              {event.requiresRegistration && event.startsAt && (
                <div className="mt-4 border-t border-line pt-3">
                  {registeredIds.has(event.title) ? (
                    <p className="text-[12px] font-medium text-emerald-700">You are registered.</p>
                  ) : (
                    <EventRegisterForm eventId={event.id} capacity={event.capacity} registered={event.registeredCount} />
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
