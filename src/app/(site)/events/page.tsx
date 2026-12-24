import { CongregationPhoto } from "@/components/site/gallery-grid";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { AwaitingConfirmation, Badge, ButtonLink, EmptyState } from "@/components/ui";
import { ProgrammeCalendar } from "@/components/site/programme-calendar";
import { getEvents, type EventRecord } from "@/lib/content";
import {
  programmeDateLong,
  programmeDateParts,
  todayInChurchTime,
} from "@/lib/confirmed-programmes";
import { groupProgrammesByDate, mergeProgrammes } from "@/lib/programmes";
import { CHURCH } from "@/lib/church";
import { DAY_NAMES, WEEKLY_SERVICES, formatServiceRange } from "@/lib/church";

export const metadata: Metadata = {
  title: "Events & Programmes",
  description:
    "Confirmed services and programmes at Overcomers Embassy Church International, including Pastor Appreciation Sunday and the 31st Night Service.",
};

export const dynamic = "force-dynamic";

export default async function EventsPage() {
  let events: EventRecord[] = [];
  try {
    events = await getEvents();
  } catch {
    // A preview without a database still shows the church's confirmed dates.
    events = [];
  }

  /*
   * One programme, one card, one source.
   *
   * `mergeProgrammes` is the same read model the homepage band and the AI
   * assistant use. A programme published in /admin/events appears here, on the
   * homepage and in the assistant's briefing together; an unpublished one leaves
   * all three together; and a programme the church had already confirmed is not
   * listed twice once it is published.
   */
  const list = mergeProgrammes({ events });
  const groups = groupProgrammesByDate(list);
  const today = todayInChurchTime();

  return (
    <>
      <PageHero
        eyebrow="Programmes"
        title="Gather, celebrate, belong."
        intro="Every confirmed activity is arranged in one church programme, grouped by date and kept in chronological order."      />

      {/* ----------------------------------------------------- one programme schedule */}
      <section id="programmes" className="bg-canvas py-16 sm:py-20">
        <div className="container-page">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow text-[color:var(--t-accent)]">One church programme</p>
              <h2 className="mt-3 font-display text-[1.75rem] leading-tight text-fg sm:text-[2rem]">
                Every date, together
              </h2>
              <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
                All confirmed programme activities are kept in one schedule. Activities on the same date appear together beneath that date.
              </p>
            </div>
            <Badge tone="success">{groups.length} dates</Badge>
          </div>

          {list.length === 0 ? (
            <div className="mt-8">
              <EmptyState
                title="No upcoming programmes are confirmed"
                body="Dates appear here as soon as the church fixes them. Nothing is invented to fill the space."
                action={<ButtonLink href="/visit" variant="outline">Plan a Sunday visit instead</ButtonLink>}
              />
            </div>
          ) : (
            <div className="mt-8 overflow-hidden rounded-[22px] border border-rule bg-surface">
              {groups.map((group) => {
                const parts = programmeDateParts(group.date);
                return (
                  <section
                    key={group.date}
                    data-testid="programme-date-group"
                    data-programme-date={group.date}
                    className="border-b border-rule last:border-b-0"
                  >
                    <div className="flex flex-wrap items-center gap-5 bg-subtle px-6 py-5 sm:px-8">
                      <div className="flex h-[4.25rem] w-[4.25rem] shrink-0 flex-col items-center justify-center rounded-xl border border-rule bg-surface">
                        <span className="font-display text-2xl leading-none text-fg">{parts.day}</span>
                        <span className="mt-1 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-[color:var(--t-accent)]">{parts.month}</span>
                      </div>
                      <div>
                        <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-accent)]">{parts.weekday}</p>
                        <h3 className="mt-1 font-display text-xl leading-tight text-fg">{programmeDateLong(group.date)}</h3>
                        <p className="mt-1 text-[11.5px] text-muted">
                          {group.programmes.length} {group.programmes.length === 1 ? "activity" : "activities"}
                        </p>
                      </div>
                    </div>
                    <ul className="divide-y divide-rule">
                      {group.programmes.map((programme) => (
                        <li key={programme.slug} data-testid="programme-list-item" data-programme-slug={programme.slug} data-programme-source={programme.source}>
                          <Link
                            href={programme.href}
                            className="group flex flex-col gap-3 px-6 py-5 transition-colors hover:bg-subtle/70 sm:flex-row sm:items-start sm:justify-between sm:px-8"
                          >
                            <div className="min-w-0">
                              <h4 className="font-display text-[1.1rem] leading-snug text-fg">{programme.title}</h4>
                              <p className="mt-2 max-w-3xl text-[13.5px] leading-relaxed text-fg-soft">{programme.note}</p>
                              <p className="mt-3 text-[12px] leading-relaxed text-muted">{programme.timeNote}</p>
                              {programme.venue && <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{programme.venue}</p>}
                            </div>
                            <span className="inline-flex shrink-0 items-center gap-1.5 pt-1 text-[12px] font-semibold text-[color:var(--t-accent)]">
                              Details
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="transition-transform group-hover:translate-x-0.5">
                                <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </section>
      {/* --------------------------------------------------------- calendar */}
      {list.length > 0 && (
        <section id="calendar" className="border-t border-rule bg-canvas py-16 sm:py-20">
          <div className="container-page">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow text-[color:var(--t-accent)]">Calendar</p>
                <h2 className="mt-3 font-display text-[1.75rem] leading-tight text-fg sm:text-[2rem]">
                  The months ahead
                </h2>
              </div>
              <Link
                href="/events#programmes"
                className="text-[13px] font-semibold text-[color:var(--t-accent)] underline decoration-[color:var(--t-accent)]/30 underline-offset-4"
              >
                See every programme
              </Link>
            </div>
            <div className="mt-8">
              <ProgrammeCalendar programmes={list} from={today} />
            </div>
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
                day: DAY_NAMES[service.dayOfWeek - 1] ?? "",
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
              needs="The order of service and guest ministers have not been supplied. Confirmed dates and times are shown above; additional details will appear when the church supplies them."
          />
        </div>
      </section>
    </>
  );
}
