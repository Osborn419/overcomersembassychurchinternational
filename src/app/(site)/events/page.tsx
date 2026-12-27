import { CongregationPhoto } from "@/components/site/gallery-grid";
import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { JsonLd } from "@/components/site/json-ld";
import { programmeEventJsonLdList } from "@/lib/structured-data";
import { AwaitingConfirmation, Badge, ButtonLink, EmptyState } from "@/components/ui";
import { ProgrammeCalendar } from "@/components/site/programme-calendar";
import { getEvents, type EventRecord } from "@/lib/content";
import {
  programmeDateLong,
  programmeDateParts,
  todayInChurchTime,
} from "@/lib/confirmed-programmes";
import { displayProgrammeTitle, mergeProgrammes, promotionActive } from "@/lib/programmes";
import { ProgrammeCountdown } from "@/components/site/programme-countdown";
import { hasValidStart } from "@/lib/countdown";
import { ProgrammeSummary } from "@/components/site/programme-summary";
import { EMPTY_EVENT_MEDIA, getEventMedia, type EventMedia } from "@/lib/media/store";
import { ProgrammeMedia } from "@/components/site/programme-media";
import { CHURCH, dayName, formatServiceRange, WEEKLY_SERVICES } from "@/lib/church";

export const metadata: Metadata = publicPageMetadata({
  title: "Events & Programmes",
  description:
    "Confirmed services and programmes at Overcomers Embassy Church International — the published date, time and venue for each.",
  path: "/events",
});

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
  const eventBySlug = new Map<string, EventRecord>(
    events.map((event): [string, EventRecord] => [event.slug, event]),
  );
  const mediaByEvent = await getEventMedia(events.map((event) => event.id)).catch(
    () => new Map<string, EventMedia>(),
  );
  const today = todayInChurchTime();
  const serverNow = new Date().toISOString();
  const now = new Date();

  return (
    <>
      <Breadcrumbs trail={[{ name: "Events & Programmes", path: "/events" }]} />
      <JsonLd data={programmeEventJsonLdList(list)} />

      <PageHero
        eyebrow="Programmes"
        title="Gather, celebrate, belong."
        intro="Every confirmed programme is shown separately with its own date, time and details."      />

      {/* ----------------------------------------------------- one programme schedule */}
      <section id="programmes" className="bg-canvas py-16 sm:py-20">
        <div className="container-page">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow text-[color:var(--t-accent)]">Upcoming programmes</p>
              <h2 className="mt-3 font-display text-[1.75rem] leading-tight text-fg sm:text-[2rem]">
                Upcoming at the Embassy
              </h2>
              <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
                Browse the church’s confirmed gatherings, with dates, times and available event media.
              </p>
            </div>
            <Badge tone="success">{list.length} {list.length === 1 ? "programme" : "programmes"}</Badge>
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
            <div className="mt-8 grid gap-5 md:grid-cols-2">
              {list.map((programme) => {
                const parts = programmeDateParts(programme.date);
                const event = eventBySlug.get(programme.slug);
                const media = event ? mediaByEvent.get(event.id) ?? EMPTY_EVENT_MEDIA : EMPTY_EVENT_MEDIA;
                return (
                  <article
                    key={programme.slug}
                    data-testid="programme-list-item"
                    data-programme-date={programme.date}
                    data-programme-slug={programme.slug}
                    data-programme-source={programme.source}
                    className="flex flex-col overflow-hidden rounded-[22px] border border-rule bg-surface shadow-[0_8px_28px_-22px_rgba(7,11,22,0.45)] transition-shadow hover:shadow-[0_14px_34px_-22px_rgba(7,11,22,0.5)]"
                  >
                    <div className="flex items-center gap-4 border-b border-rule bg-subtle px-5 py-4 sm:px-6">
                      <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl border border-rule bg-surface">
                        <span className="font-display text-2xl leading-none text-fg">{parts.day}</span>
                        <span className="mt-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-[color:var(--t-accent)]">{parts.month}</span>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-accent)]">{parts.weekday}</p>
                        <p className="mt-1 font-display text-base leading-tight text-fg">{programmeDateLong(programme.date)}</p>
                      </div>
                    </div>
                    <ProgrammeMedia title={programme.title} media={media} />
                    <Link
                      href={programme.href}
                      className="group flex flex-1 flex-col justify-between gap-5 px-6 py-6 transition-colors hover:bg-subtle/50"
                    >
                      <div className="min-w-0">
                        {programme.isFeatured && promotionActive(programme, now) && (
                          <p className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-[color:var(--t-accent)]/12 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--t-accent)]">
                            Featured programme
                          </p>
                        )}
                        {programme.promotionHeadline && (
                          <p className="mb-2 text-[12.5px] font-medium leading-relaxed text-[color:var(--t-accent)]">
                            {programme.promotionHeadline}
                          </p>
                        )}
                        <h3 className="font-display text-[1.35rem] leading-snug text-fg">{displayProgrammeTitle(programme.title)}</h3>
                        <div className="mt-3">
                          <ProgrammeSummary text={programme.note} title={programme.title} />
                        </div>
                        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-rule pt-4 text-[11.5px] leading-relaxed text-muted">
                          <span>{programme.timeNote}</span>
                          {programme.venue && <span>{programme.venue}</span>}
                        </div>
                        {hasValidStart(programme.startsAt) && programme.startsAt && (
                          <div className="mt-4">
                            <ProgrammeCountdown
                              title={displayProgrammeTitle(programme.title)}
                              startsAt={programme.startsAt}
                              endsAt={programme.endsAt}
                              serverNow={serverNow}
                              compact
                            />
                          </div>
                        )}
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-2 text-[12px] font-semibold text-[color:var(--t-accent)]">
                        View programme details
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="transition-transform group-hover:translate-x-0.5">
                          <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </span>
                    </Link>
                  </article>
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
                day: dayName(service.dayOfWeek),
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
