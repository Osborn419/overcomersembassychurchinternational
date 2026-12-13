import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/site/page-hero";
import { AwaitingConfirmation, Badge, ButtonLink } from "@/components/ui";
import { getEvents } from "@/lib/content";
import { formatInTimezone } from "@/lib/academy/periods";
import {
  DIRECTIONS_URL,
  MAPS_PLACE_URL,
  programmeBySlug,
  programmeDateLong,
  SUNDAY_VENUE_FULL,
  upcomingProgrammes,
} from "@/lib/confirmed-programmes";
import { CHURCH, DAY_NAMES, WEEKLY_SERVICES, formatServiceRange } from "@/lib/church";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const programme = programmeBySlug(slug);
  if (programme) {
    return {
      title: `${programme.title} — ${programmeDateLong(programme.date)}`,
      description: programme.note,
    };
  }
  const events = await getEvents();
  const event = events.find((e) => e.slug === slug);
  return event
    ? { title: event.title, description: event.summary ?? undefined }
    : { title: "Programme not found" };
}

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const programme = programmeBySlug(slug);

  if (programme) {
    const others = upcomingProgrammes().filter((p) => p.slug !== slug);

    return (
      <>
        <PageHero
          eyebrow="Programme"
          title={programme.title}
          intro={programme.note}
          caption={programmeDateLong(programme.date)}
        />

        <section className="bg-canvas py-16 sm:py-20">
          <div className="container-page grid gap-12 lg:grid-cols-[1.6fr_1fr]">
            <div>
              <h2 className="font-display text-[1.5rem] leading-tight text-fg">
                What has been confirmed
              </h2>
              <dl className="mt-6 divide-y divide-[color:var(--t-rule)] border-y border-rule">
                {[
                  { label: "Date", value: programmeDateLong(programme.date) },
                  { label: "Time", value: programme.timeNote },
                    {
                      label: "Venue",
                      // The church has supplied one venue address. A programme with no
                      // venue line of its own is held there, not somewhere unknown.
                      value: programme.venue ?? SUNDAY_VENUE_FULL,
                    },
                  { label: "Registration", value: "Not required — simply attend" },
                ].map((row) => (
                  <div key={row.label} className="grid gap-1 py-4 sm:grid-cols-[140px_1fr] sm:gap-6">
                    <dt className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-muted">
                      {row.label}
                    </dt>
                    <dd className="text-[14px] leading-relaxed text-fg-soft">{row.value}</dd>
                  </div>
                ))}
              </dl>

              <div className="mt-6 flex flex-wrap gap-2.5">
                <a
                  href={DIRECTIONS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full bg-[color:var(--t-accent)] px-4 py-2.5 text-[12.5px] font-semibold text-[color:var(--t-accent-fg)] transition-opacity hover:opacity-90"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                    <path d="M12 2 4 21l8-4 8 4-8-19Z" strokeLinejoin="round" />
                  </svg>
                  Get directions
                </a>
                <a
                  href={MAPS_PLACE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-rule px-4 py-2.5 text-[12.5px] font-semibold text-fg transition-colors hover:border-[color:var(--t-accent)]/50"
                >
                  Open in Google Maps
                </a>
              </div>

              <div className="mt-8">
                <AwaitingConfirmation
                  subject="Programme details"
                  needs="The order of service and the names of any guest ministers have not been supplied. The date and the venue are confirmed and shown; the start time has not been supplied, so it is not displayed rather than guessed."
                />
              </div>
            </div>

            <aside className="space-y-4">
              <div className="rounded-[18px] border border-rule bg-surface p-6">
                <p className="eyebrow text-[color:var(--t-accent)]">Attending</p>
                <p className="mt-3 text-[13.5px] leading-relaxed text-muted">
                  If you are visiting the Embassy for the first time, the welcome team will meet you
                  at the door. Planning ahead takes a moment and helps us look out for you.
                </p>
                <ButtonLink href="/visit" variant="primary" className="mt-5 w-full">
                  Plan your visit
                </ButtonLink>
              </div>

              {others.length > 0 && (
                <div className="rounded-[18px] border border-rule bg-subtle p-6">
                  <p className="eyebrow text-[color:var(--t-accent)]">Also confirmed</p>
                  <ul className="mt-4 space-y-3">
                    {others.map((other) => (
                      <li key={other.slug}>
                        <Link
                          href={`/events/${other.slug}`}
                          className="group block border-b border-rule pb-3 last:border-0 last:pb-0"
                        >
                          <span className="block font-display text-[15px] leading-snug text-fg group-hover:text-[color:var(--t-accent)]">
                            {other.title}
                          </span>
                          <span className="mt-0.5 block text-[11.5px] text-muted">
                            {programmeDateLong(other.date)}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="rounded-[18px] border border-rule bg-surface p-6">
                <p className="eyebrow text-[color:var(--t-accent)]">Weekly services</p>
                <ul className="mt-4 space-y-3 text-[13px] text-fg-soft">
                  {WEEKLY_SERVICES.map((service) => (
                    <li key={service.key} className="flex justify-between gap-3">
                      <span className="text-muted">
                        {DAY_NAMES[service.dayOfWeek - 1]} — {service.name}
                      </span>
                      <span className="whitespace-nowrap">
                        {formatServiceRange(service.start, service.end)}
                      </span>
                    </li>
                  ))}
                </ul>
                <ButtonLink href="/services" variant="outline" className="mt-5 w-full">
                  Service details
                </ButtonLink>
              </div>
            </aside>
          </div>
        </section>
      </>
    );
  }

  // Fall back to a published database record, if one exists.
  const events = await getEvents();
  const event = events.find((e) => e.slug === slug);
  if (!event) notFound();

  return (
    <>
      <PageHero eyebrow="Programme" title={event.title} intro={event.summary ?? undefined} />
      <section className="bg-canvas py-16">
        <div className="container-page max-w-3xl">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="gold">{event.category}</Badge>
            {event.startsAt && (
              <span className="text-[13px] text-muted">{formatInTimezone(event.startsAt)}</span>
            )}
          </div>
          <div className="mt-8">
            <AwaitingConfirmation
              subject="Programme details"
              needs="The venue and start time for this programme have not been supplied, so they are not displayed rather than guessed."
            />
          </div>
          <ButtonLink href="/events" variant="outline" className="mt-8">
            All programmes
          </ButtonLink>
        </div>
      </section>
    </>
  );
}
