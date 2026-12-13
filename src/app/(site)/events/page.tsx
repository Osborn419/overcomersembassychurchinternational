import { CongregationPhoto } from "@/components/site/gallery-grid";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { AwaitingConfirmation, Badge, ButtonLink, EmptyState } from "@/components/ui";
import { getEvents } from "@/lib/content";
import { formatInTimezone } from "@/lib/academy/periods";
import {
  programmeDateLong,
  programmeDateParts,
  upcomingProgrammes,
} from "@/lib/confirmed-programmes";
import { CHURCH } from "@/lib/church";
import { DAY_NAMES, WEEKLY_SERVICES, formatServiceRange } from "@/lib/church";

export const metadata: Metadata = {
  title: "Events & Programmes",
  description:
    "Confirmed services and programmes at Overcomers Embassy Church International, including Pastor Appreciation Sunday and the 31st Night Service.",
};

export const dynamic = "force-dynamic";

export default async function EventsPage() {
  const events = await getEvents();
  const upcoming = upcomingProgrammes();

  /*
   * One programme, one card. The confirmed programmes are described both by the
   * read-only overlay (`upcomingProgrammes`) and, since publication, by real
   * `events` rows. Showing both would list each programme twice, so the calendar
   * list excludes any slug the overlay already presents and keeps only genuinely
   * additional published events.
   */
  const overlaySlugs = new Set(upcomingProgrammes().map((programme) => programme.slug));
  const confirmed = events.filter(
    (event) =>
      event.startsAt && event.contentStatus === "verified" && !overlaySlugs.has(event.slug),
  );
  const next = upcoming[0];

  return (
    <>
      <PageHero
        eyebrow="Programmes"
        title="Gather, celebrate, belong."
        intro="The programmes the church has supplied are listed here with the dates it gave. Nothing is filled in around a date, time or speaker that was not supplied."
        aside={
          next ? (
            <div className="rounded-2xl border border-[color:var(--t-band-rule)] bg-[color:var(--t-band-soft)]/70 px-6 py-5 backdrop-blur-sm">
              <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[color:var(--t-band-accent)]">
                Next
              </p>
              <p className="mt-2 font-display text-lg leading-tight text-band-fg">{next.title}</p>
              <p className="mt-1.5 text-[12px] text-band-muted">{programmeDateLong(next.date)}</p>
            </div>
          ) : undefined
        }
      />

      {/* ------------------------------------------------- confirmed dates */}
      <section className="bg-canvas py-16 sm:py-20">
        <div className="container-page">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow text-[color:var(--t-accent)]">Programmes</p>
              <h2 className="mt-3 font-display text-[1.75rem] leading-tight text-fg sm:text-[2rem]">
                Upcoming programmes
              </h2>
            </div>
            <Badge tone="success">{upcoming.length} confirmed</Badge>
          </div>

          {upcoming.length === 0 ? (
            <div className="mt-8">
              <EmptyState
                title="No upcoming programmes are confirmed"
                body="Dates appear here as soon as the church fixes them. Nothing is invented to fill the space."
                action={<ButtonLink href="/visit" variant="outline">Plan a Sunday visit instead</ButtonLink>}
              />
            </div>
          ) : (
            <ul className="mt-8 grid gap-5 lg:grid-cols-3">
              {upcoming.map((programme, index) => {
                const parts = programmeDateParts(programme.date);
                return (
                  <li key={programme.slug} className="group relative">
                    <Link
                      href={`/events/${programme.slug}`}
                      className="flex h-full flex-col overflow-hidden rounded-[18px] border border-rule bg-surface transition-colors hover:border-[color:var(--t-accent)]/45"
                    >
                      <div className="flex items-stretch gap-5 border-b border-rule bg-subtle px-6 py-5">
                        {/* Date block — the anchor of the card. */}
                        <div className="flex w-16 shrink-0 flex-col items-center justify-center rounded-xl border border-rule bg-surface py-2.5 text-center">
                          <span className="font-display text-2xl leading-none text-fg">
                            {parts.day}
                          </span>
                          <span className="mt-1 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-[color:var(--t-accent)]">
                            {parts.month}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-muted">
                            {parts.weekday}
                            {index === 0 && (
                              <span className="ml-2 rounded-full bg-[color:var(--t-accent)]/12 px-2 py-0.5 text-[9px] text-[color:var(--t-accent)]">
                                Next
                              </span>
                            )}
                          </p>
                          <h3 className="mt-1.5 font-display text-[1.15rem] leading-snug text-fg">
                            {programme.title}
                          </h3>
                        </div>
                      </div>

                      <div className="flex flex-1 flex-col px-6 py-5">
                        <p className="text-[13.5px] leading-relaxed text-fg-soft">
                          {programme.note}
                        </p>
                        <p className="mt-3 text-[12px] leading-relaxed text-muted">
                          {programme.timeNote}
                        </p>
                        {programme.venue && (
                          <p className="mt-1.5 flex items-start gap-1.5 text-[12px] leading-relaxed text-muted">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="mt-1 shrink-0" aria-hidden>
                              <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" />
                            </svg>
                            {programme.venue}
                          </p>
                        )}
                        <span className="mt-auto inline-flex items-center gap-1.5 pt-5 text-[12.5px] font-semibold text-[color:var(--t-accent)]">
                          Details
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="transition-transform group-hover:translate-x-0.5">
                            <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* --------------------------------------------- published DB records */}
      {confirmed.length > 0 && (
        <section className="border-t border-rule bg-surface py-16 sm:py-20">
          <div className="container-page">
            <p className="eyebrow text-[color:var(--t-accent)]">Published programmes</p>
            <h2 className="mt-3 font-display text-[1.75rem] leading-tight text-fg sm:text-[2rem]">
              From the church calendar
            </h2>
            <ul className="mt-8 grid gap-5 md:grid-cols-2">
              {confirmed.map((event) => (
                <li key={event.id} className="card card-hover overflow-hidden">
                  <div className="border-b border-rule bg-subtle px-6 py-5">
                    <Badge tone="gold">{event.category}</Badge>
                    <h3 className="mt-2.5 font-display text-xl text-fg">
                      <Link href={`/events/${event.slug}`} className="hover:text-[color:var(--t-accent)]">
                        {event.title}
                      </Link>
                    </h3>
                    {event.startsAt && (
                      <p className="mt-1.5 text-[12.5px] text-muted">
                        {formatInTimezone(event.startsAt)}
                      </p>
                    )}
                  </div>
                  {event.summary && (
                    <p className="px-6 py-5 text-[13.5px] leading-relaxed text-fg-soft">
                      {event.summary}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* ----------------------------------------------------- weekly rhythm */}
      <section className="border-t border-rule bg-band py-16 text-band-fg sm:py-20">
        <div className="container-page">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="eyebrow text-[color:var(--t-band-accent)]">Every week</p>
              <h2 className="mt-3 font-display text-[1.75rem] leading-tight text-band-fg sm:text-[2rem]">
                The weekly rhythm
              </h2>
              <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-band-muted">
                Two services shape the week at the Embassy. Both are held at the church in{" "}
                {CHURCH.country}, in the {CHURCH.defaultTimezone.replace("_", " ")} timezone.
              </p>
            </div>
            <ButtonLink href="/services" variant="ghost-light">
              Full service details
            </ButtonLink>
          </div>

          <dl className="mt-9 grid gap-4 sm:grid-cols-2">
            {[
              ...WEEKLY_SERVICES.map((service) => ({
                day: DAY_NAMES[service.dayOfWeek] ?? "",
                label: service.name,
                time: formatServiceRange(service.start, service.end) ?? "",
              })),
            ].map((service) => (
              <div
                key={service.day}
                className="rounded-[18px] border border-[color:var(--t-band-rule)] bg-[color:var(--t-band-soft)]/60 px-6 py-5"
              >
                <dt className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-[color:var(--t-band-accent)]">
                  {service.day}
                </dt>
                <dd className="mt-2 font-display text-xl text-band-fg">{service.label}</dd>
                <dd className="mt-1 text-[13.5px] text-band-muted">{service.time}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

        {/* ------------------------------------------------------ church life */}
        <section className="border-t border-rule bg-canvas py-16 sm:py-20">
          <div className="container-page">
            <p className="eyebrow text-[color:var(--t-accent)]">The people who gather</p>
            <h2 className="mt-3 font-display text-[1.75rem] leading-tight text-fg sm:text-[2rem]">
              Programmes are for a family, not a calendar.
            </h2>
            <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              <CongregationPhoto
                slotId="worship"
                aspect="aspect-[3/2]"
                sizes="(max-width: 1024px) 100vw, 360px"
                showPermissionNote={false}
              />
              <CongregationPhoto
                slotId="congregation"
                aspect="aspect-[3/2]"
                sizes="(max-width: 1024px) 100vw, 360px"
                showPermissionNote={false}
              />
              {/* The church's own Christmas artwork, beside the gatherings rather
                  than in place of them. It is a greeting, not a photograph of the
                  congregation, so it is captioned as such. */}
              <CongregationPhoto
                slotId="christmas"
                aspect="aspect-[4/5]"
                sizes="(max-width: 1024px) 100vw, 360px"
                showPermissionNote={false}
                className="sm:col-span-2 lg:col-span-1"
              />
            </div>
            <p className="mt-4 max-w-2xl text-[12px] leading-relaxed text-muted">
              Genuine photographs of the congregation at Sakumono, and the church's own Christmas
              greeting artwork. The church has confirmed it holds permission to publish them.
            </p>
          </div>
        </section>

        {/* ---------------------------------------------------------- clarity */}
        <section className="border-t border-rule bg-subtle py-14">
        <div className="container-page">
          <AwaitingConfirmation
              subject="Guest ministers & programme order"
              needs="The order of service and guest ministers have not been supplied, and no start time has been given for the 31st Night Service. Every programme's venue is confirmed and shown; anything not supplied is absent rather than guessed."
          />
        </div>
      </section>
    </>
  );
}
