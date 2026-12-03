import type { Metadata } from "next";
import { PageHero } from "@/components/site/page-hero";
import { AwaitingConfirmation, Badge, ButtonLink, EmptyState, PendingBadge } from "@/components/ui";
import { getEvents } from "@/lib/content";
import { formatInTimezone } from "@/lib/academy/periods";
import { PENDING_VERIFICATION } from "@/lib/church";

export const metadata: Metadata = {
  title: "Events & Programmes",
  description:
    "Upcoming services, conventions, conferences and programmes at Overcomers Embassy Church International.",
};

export const dynamic = "force-dynamic";

export default async function EventsPage() {
  const events = await getEvents();
  const confirmed = events.filter((event) => event.startsAt && event.contentStatus === "verified");
  const drafts = events.filter((event) => !event.startsAt || event.contentStatus !== "verified");

  return (
    <>
      <PageHero
        eyebrow="Programmes"
        title="Events & gatherings."
        intro="Conventions, conferences, special services and branch programmes. Every date and venue is confirmed by the church before it is published."
      />

      <div className="container-page py-16">
        {confirmed.length === 0 ? (
          <EmptyState
            title="The programme calendar is being confirmed"
            body="Dates, venues and speakers will appear here once the church confirms them. Nothing is invented to fill the space."
            action={<ButtonLink href="/visit" variant="outline">Plan a Sunday visit instead</ButtonLink>}
          />
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {confirmed.map((event) => (
              <li key={event.id} className="card card-hover overflow-hidden">
                <div className="flex items-start justify-between gap-3 border-b border-line p-5">
                  <div>
                    <Badge tone="gold">{event.category}</Badge>
                    <h2 className="mt-2.5 font-display text-xl text-ink">
                      <a href={`/events/${event.slug}`} className="hover:text-gold-deep">
                        {event.title}
                      </a>
                    </h2>
                  </div>
                  {event.startsAt && (
                    <div className="shrink-0 rounded-lg bg-mist px-3 py-2 text-center">
                      <p className="font-display text-lg leading-none text-ink">
                        {new Date(event.startsAt).getDate()}
                      </p>
                      <p className="mt-1 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-stone">
                        {formatInTimezone(event.startsAt, event.timezone, { month: "short" })}
                      </p>
                    </div>
                  )}
                </div>
                <div className="p-5">
                  <p className="text-[13.5px] leading-relaxed text-stone">{event.summary}</p>
                  <dl className="mt-4 grid grid-cols-2 gap-2 text-[12px]">
                    <div>
                      <dt className="text-stone/60">When</dt>
                      <dd className="text-ink">
                        {event.startsAt
                          ? formatInTimezone(event.startsAt, event.timezone, {
                              weekday: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-stone/60">Where</dt>
                      <dd className="text-ink">{event.venue ?? "Awaiting confirmation"}</dd>
                    </div>
                  </dl>
                  <ButtonLink href={`/events/${event.slug}`} variant="outline" size="sm" className="mt-4">
                    Details &amp; registration
                  </ButtonLink>
                </div>
              </li>
            ))}
          </ul>
        )}

        {drafts.length > 0 && (
          <div className="mt-12">
            <h2 className="font-display text-xl text-ink">Awaiting confirmation</h2>
            <ul className="mt-4 space-y-3">
              {drafts.map((event) => (
                <li
                  key={event.id}
                  className="flex flex-col gap-2 rounded-xl border border-dashed border-line bg-white/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="text-[13.5px] font-semibold text-ink">{event.title}</p>
                    <p className="mt-0.5 text-[12.5px] text-stone">{event.summary}</p>
                  </div>
                  <PendingBadge label="Not yet scheduled" />
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-12">
          <AwaitingConfirmation
            subject={PENDING_VERIFICATION.events.subject}
            needs={PENDING_VERIFICATION.events.needs}
          />
        </div>
      </div>
    </>
  );
}
