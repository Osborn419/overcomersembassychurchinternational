import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { JsonLd } from "@/components/site/json-ld";
import { publicPageMetadata } from "@/lib/site-metadata";
import { programmeEventJsonLd } from "@/lib/structured-data";
import { AwaitingConfirmation, Badge, ButtonLink } from "@/components/ui";
import { getEvents } from "@/lib/content";
import { EMPTY_EVENT_MEDIA, getEventMedia } from "@/lib/media/store";
import { formatInTimezone } from "@/lib/academy/periods";
import {
  DIRECTIONS_URL,
  MAPS_PLACE_URL,
  programmeBySlug,
  programmeDateLong,
  SUNDAY_VENUE_FULL,
  upcomingProgrammes,
} from "@/lib/confirmed-programmes";
import { CHURCH, dayName, formatServiceRange, WEEKLY_SERVICES } from "@/lib/church";
import { displayProgrammeTitle, findProgramme, mergeProgrammes } from "@/lib/programmes";
import { ProgrammeCountdown } from "@/components/site/programme-countdown";
import { hasValidStart } from "@/lib/countdown";
import { getAudioForEventId } from "@/lib/audio";
import { AudioPlayerCard } from "@/components/audio/audio-player";
import { ProgrammeSummary } from "@/components/site/programme-summary";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  /*
   * Published records first: an edited, published events row wins over the
   * read-only confirmed overlay, so metadata always describes the same record
   * the page renders. `publicPageMetadata` (PR #31) adds the canonical URL and
   * the Open Graph/Twitter fields on top of both branches.
   */
  const list = mergeProgrammes({ events: await getEvents().catch(() => []) });
  const entry = findProgramme(list, slug);
  if (entry) {
    return publicPageMetadata({
      title: `${entry.title} — ${programmeDateLong(entry.date)}`,
      description: entry.note,
      path: `/events/${slug}`,
    });
  }
  const programme = programmeBySlug(slug);
  return programme
    ? publicPageMetadata({
        title: `${programme.title} — ${programmeDateLong(programme.date)}`,
        description: programme.note,
        path: `/events/${slug}`,
      })
    : { title: "Programme not found" };
}

export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const serverNow = new Date().toISOString();

  /*
   * Published records first. The 31st Night Service is an ordinary editable
   * events row (migration 015); when it is published, `mergeProgrammes`
   * returns it — not the read-only overlay — and admin edits (title, times,
   * venue, poster, featured flag) appear here with no code change. The
   * overlay branch below is only the fallback for a confirmed programme with
   * no published record yet, or the no-database preview.
   */
  const events = await getEvents().catch(() => []);
  const merged = mergeProgrammes({ events });
  const publishedEntry = findProgramme(merged, slug);
  const programme =
    publishedEntry?.source === "confirmed" ? programmeBySlug(slug) : undefined;

  if (programme) {
    const others = merged.filter((p) => p.slug !== slug);

    return (
      <>
        <Breadcrumbs
          trail={[
            { name: "Events & Programmes", path: "/events" },
            { name: displayProgrammeTitle(programme.title), path: `/events/${slug}` },
          ]}
        />
        <PageHero
          eyebrow="Programme"
          title={displayProgrammeTitle(programme.title)}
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

              {programme.startsAt && (
                <div className="mt-6">
                  <ProgrammeCountdown
                    title={programme.title}
                    startsAt={programme.startsAt}
                    endsAt={programme.endsAt ?? null}
                    serverNow={serverNow}
                  />
                </div>
              )}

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
                  needs="The order of service and the names of any guest ministers have not been supplied. The date, time and venue above are confirmed; further details will appear when the church supplies them."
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
                        {dayName(service.dayOfWeek)} — {service.name}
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

  /*
   * Fall back to a published database record — through the canonical read model,
   * so publication and deduplication mean here exactly what they mean on the
   * list, the homepage, the calendar, the sitemap and in the assistant briefing.
   * A record that is unpublished, unverified, undated, or already represented by
   * the church's confirmed overlay has no page of its own.
   */
  const entry = publishedEntry;
  const event = entry?.source === "published" ? events.find((row) => row.slug === entry.slug) : undefined;
  if (!entry || !event) notFound();
  const programmeAudio = await getAudioForEventId(event.id).catch(() => []);

  const media = (await getEventMedia([event.id])).get(event.id) ?? EMPTY_EVENT_MEDIA;
  const isDirectVideo = (url: string) => /\.(mp4|webm)(\?|#|$)/i.test(url);
  const missing = !entry.venue || !entry.startsAt;

  return (
    <>
      <Breadcrumbs
        trail={[
          { name: "Events & Programmes", path: "/events" },
          { name: displayProgrammeTitle(entry.title), path: `/events/${slug}` },
        ]}
      />
      <JsonLd data={programmeEventJsonLd(entry)} />
      <PageHero
        eyebrow="Programme"
title={displayProgrammeTitle(entry.title)}
        intro={<ProgrammeSummary text={event.summary} title={entry.title} tone="hero" />}
        caption={entry.venue ?? programmeDateLong(entry.date)}
      />
      <section
        className="bg-canvas py-16 sm:py-20"
        data-testid="programme-detail"
        data-programme-slug={entry.slug}
        data-programme-date={entry.date}
      >
        <div className="container-page grid gap-10 lg:grid-cols-[1.55fr_1fr] lg:gap-14">
          <div className="min-w-0">
            {media.poster && (
              /* The stored asset is already sized and compressed; it is served
                 from an immutable URL, so no optimiser pass is needed. */
              <figure className="flex items-center justify-center overflow-hidden rounded-[18px] border border-[color:var(--t-band-rule)] bg-band p-3 sm:p-5">
                <img
                  src={media.poster.url}
                  alt={`Poster for ${displayProgrammeTitle(event.title)}`}
                  /* Below the fold on phones and not the page's LCP element:
                     load it only when the visitor scrolls to it. */
                  loading="lazy"
                  decoding="async"
                  className="mx-auto max-h-[70vh] w-auto max-w-full rounded-[10px] object-contain shadow-2xl"
                />
              </figure>
            )}

            {event.description && (
              <div className="mt-8">
                <ProgrammeSummary text={event.description} title={event.title} />
              </div>
            )}

            {media.video && (
              <div className="mt-10">
                <h2 className="font-display text-[1.35rem] leading-tight text-fg">Video</h2>
                {media.video.external ? (
                  <div className="mt-4">
                    <a
                      href={media.video.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-outline"
                    >
                      Watch the video
                    </a>
                    <p className="mt-2 break-all text-[11.5px] text-muted">{media.video.url}</p>
                  </div>
                ) : isDirectVideo(media.video.url) ? (
                  <video
                    src={media.video.url}
                    controls
                    playsInline
                    preload="metadata"
                    className="mt-4 w-full rounded-[14px] border border-rule bg-band"
                  >
                    Your browser cannot play this video.
                  </video>
                ) : (
                  <div className="mt-4">
                    <a
                      href={media.video.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-outline"
                    >
                      Watch the video
                    </a>
                  </div>
                )}
              </div>
            )}

            {media.photos.length > 0 && (
              <div className="mt-10">
                <h2 className="font-display text-[1.35rem] leading-tight text-fg">
                  Photographs{media.photos.length > 1 ? ` (${media.photos.length})` : ""}
                </h2>
                <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                  {media.photos.map((photo, index) => (
                    <li key={photo.assetId} className="overflow-hidden rounded-[14px] border border-rule bg-surface">
                      <img
                        src={photo.url}
                        alt={photo.caption ?? `Photograph ${index + 1} from ${event.title}`}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {programmeAudio.length > 0 && (
              <div className="mt-10">
                <h2 className="font-display text-[1.35rem] leading-tight text-fg">
                  Listen again
                </h2>
                <div className="mt-4 space-y-4">
                  {programmeAudio.map((recording) => (
                    <AudioPlayerCard key={recording.id} recording={recording} />
                  ))}
                </div>
              </div>
            )}
          </div>

          <aside className="space-y-5">
            <div className="rounded-[18px] border border-rule bg-surface p-6">
              <p className="eyebrow text-[color:var(--t-accent)]">Details</p>
              <dl className="mt-4 space-y-3 text-[13px]">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Date</dt>
                  <dd className="text-right text-fg-soft" data-testid="programme-detail-date">
                    {programmeDateLong(entry.date)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Time</dt>
                  <dd className="text-right text-fg-soft" data-testid="programme-detail-time">
                    {entry.timeNote}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Venue</dt>
                  <dd className="text-right text-fg-soft" data-testid="programme-detail-venue">
                    {entry.venue ?? "Not supplied"}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Category</dt>
                  <dd className="text-right capitalize text-fg-soft">{event.category}</dd>
                </div>
                {event.requiresRegistration && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted">Registration</dt>
                    <dd className="text-right text-fg-soft">
                      Required{event.capacity ? ` · ${event.capacity} places` : ""}
                    </dd>
                  </div>
                )}
              </dl>
              <ButtonLink href="/visit" variant="primary" className="mt-5 w-full">
                Plan your visit
              </ButtonLink>
            </div>

            {hasValidStart(entry.startsAt) && entry.startsAt && (
              <div className="rounded-[18px] border border-rule bg-surface p-6">
                <p className="eyebrow text-[color:var(--t-accent)]">Countdown</p>
                <div className="mt-3">
                  <ProgrammeCountdown
                    title={displayProgrammeTitle(entry.title)}
                    startsAt={entry.startsAt}
                    endsAt={entry.endsAt}
                    serverNow={serverNow}
                  />
                </div>
                {entry.promotionHeadline && (
                  <p className="mt-3 text-[12.5px] font-medium leading-relaxed text-[color:var(--t-accent)]">
                    {entry.promotionHeadline}
                  </p>
                )}
              </div>
            )}

            {missing && (
              <AwaitingConfirmation
                subject="Programme details"
                needs="Some details for this programme have not been supplied, so they are shown as not supplied rather than guessed."
              />
            )}

            <ButtonLink href="/events" variant="outline" className="w-full">
              All programmes
            </ButtonLink>
          </aside>
        </div>
      </section>
    </>
  );
}
