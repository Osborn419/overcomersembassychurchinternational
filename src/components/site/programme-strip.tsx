import Link from "next/link";
import { getEvents, type EventRecord } from "@/lib/content";
import { programmeDateLong } from "@/lib/confirmed-programmes";
import { EMPTY_EVENT_MEDIA, getEventMedia, type EventMedia } from "@/lib/media/store";
import { ProgrammeMedia } from "@/components/site/programme-media";
import { activePromotionHeadline, displayProgrammeTitle, featuredProgramme, mergeProgrammes, type Programme } from "@/lib/programmes";
import { ProgrammeCountdown } from "@/components/site/programme-countdown";
import { hasValidStart } from "@/lib/countdown";
import { ProgrammeSummary } from "@/components/site/programme-summary";

export async function ProgrammeStrip() {
  let events: EventRecord[] = [];
  try {
    events = await getEvents();
  } catch {
    events = [];
  }

  const list = mergeProgrammes({ events });
  if (list.length === 0) return null;

  const eventBySlug = new Map<string, EventRecord>(
    events.map((event): [string, EventRecord] => [event.slug, event]),
  );
  const mediaIds = list.flatMap((programme) => {
    const event = eventBySlug.get(programme.slug);
    return programme.source === "published" && event ? [event.id] : [];
  });
  const mediaByEvent = await getEventMedia(mediaIds).catch(
    () => new Map<string, EventMedia>(),
  );
  const mediaFor = (programme: Programme): EventMedia => {
    if (programme.source !== "published") return EMPTY_EVENT_MEDIA;
    const event = eventBySlug.get(programme.slug);
    return event ? mediaByEvent.get(event.id) ?? EMPTY_EVENT_MEDIA : EMPTY_EVENT_MEDIA;
  };

  const now = new Date();
  const featured = featuredProgramme(list, now) ?? list[0];
  const headline = activePromotionHeadline(featured, now);
  const serverNow = now.toISOString();
  const featuredMedia = mediaFor(featured);
  const featuredHasMedia = Boolean(
    featuredMedia.poster || featuredMedia.photos.length > 0 || featuredMedia.video,
  );
  const remaining = list.filter((programme) => programme.slug !== featured.slug);

  return (
    <section data-testid="home-programme-band" className="border-y border-rule bg-surface py-16 sm:py-20">
      <div className="container-page">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <p className="eyebrow flex items-center gap-3 text-[color:var(--t-accent)]">
              <span className="h-px w-8 bg-[color:var(--t-accent)]/60" />
              Upcoming at the Embassy
            </p>
            <h2 className="mt-4 font-display text-[1.9rem] leading-[1.1] text-fg sm:text-[2.4rem]">
              The next gathering.
            </h2>
            <p className="mt-3 text-[14.5px] leading-relaxed text-muted">
              Explore the next confirmed programme and its details.
            </p>
          </div>
          <Link
            href="/events"
            className="shrink-0 text-[13px] font-semibold text-[color:var(--t-accent)] underline decoration-[color:var(--t-accent)]/30 underline-offset-4 transition-colors hover:decoration-[color:var(--t-accent)]"
          >
            View all programmes
          </Link>
        </div>

        <article
          data-testid="home-featured-programme"
          data-programme-slug={featured.slug}
          className="mt-9 overflow-hidden rounded-[24px] border border-rule bg-canvas"
        >
          <div className={`grid ${featuredHasMedia ? "lg:grid-cols-[1fr_1fr]" : "lg:grid-cols-[1.1fr_0.9fr]"}`}>
            <div className="flex flex-col justify-center px-6 py-8 sm:px-9 sm:py-10">
              <p className="eyebrow text-[color:var(--t-accent)]">
                {featured.isFeatured ? "Featured programme" : "Next at the Embassy"}
              </p>
              {headline && (
                <p className="mt-3 text-[13px] font-medium leading-relaxed text-[color:var(--t-accent)]">
                  {headline}
                </p>
              )}
              <p className="mt-3 text-[12px] font-semibold uppercase tracking-[0.15em] text-muted">
                {programmeDateLong(featured.date)}
              </p>
              <h3 className="mt-3 font-display text-2xl leading-tight text-fg sm:text-3xl">
                {displayProgrammeTitle(featured.title)}
              </h3>
              <div className="mt-4">
                <ProgrammeSummary text={featured.note} title={featured.title} />
              </div>
              <p className="mt-4 text-[12px] leading-relaxed text-muted">{featured.timeNote}</p>
              {hasValidStart(featured.startsAt) && featured.startsAt && (
                <div className="mt-5">
                  <ProgrammeCountdown
                    title={displayProgrammeTitle(featured.title)}
                    startsAt={featured.startsAt}
                    endsAt={featured.endsAt}
                    serverNow={serverNow}
                  />
                </div>
              )}
              {featured.venue && (
                <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{featured.venue}</p>
              )}
              <Link
                href={featured.href}
                className="mt-7 inline-flex w-fit items-center gap-2 rounded-full bg-[color:var(--t-accent)] px-5 py-3 text-[12.5px] font-semibold text-[color:var(--t-accent-fg)] transition-opacity hover:opacity-90"
              >
                View programme details
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
            </div>

            {featuredHasMedia ? (
              <div className="border-t border-rule bg-subtle p-5 sm:p-7 lg:border-l lg:border-t-0">
                <ProgrammeMedia title={featured.title} media={featuredMedia} />
              </div>
            ) : (
              <div className="flex min-h-[230px] flex-col items-center justify-center border-t border-rule bg-[radial-gradient(100%_120%_at_50%_0%,var(--t-band-soft)_0%,var(--t-band)_85%)] px-6 py-9 text-center text-band-fg lg:border-l lg:border-t-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[color:var(--t-band-accent)]">
                  Featured upcoming programme
                </p>
                <p className="mt-4 max-w-sm font-display text-2xl leading-tight sm:text-3xl">
                  {programmeDateLong(featured.date)}
                </p>
                <p className="mt-3 text-[12px] text-band-muted">
                  Event artwork and media will appear here when attached to this programme.
                </p>
              </div>
            )}
          </div>
        </article>

        {remaining.length > 0 && (
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {remaining.map((programme) => {
              const media = mediaFor(programme);
              const hasMedia = Boolean(media.poster || media.photos.length > 0 || media.video);
              return (
                <article
                  key={programme.slug}
                  data-testid="home-programme-card"
                  data-programme-slug={programme.slug}
                  className="overflow-hidden rounded-[18px] border border-rule bg-canvas p-5 sm:p-6"
                >
                  {hasMedia && (
                    <div className="mb-5">
                      <ProgrammeMedia title={programme.title} media={media} />
                    </div>
                  )}
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--t-accent)]">
                    {programmeDateLong(programme.date)}
                  </p>
                  <h3 className="mt-2 font-display text-lg leading-snug text-fg">{displayProgrammeTitle(programme.title)}</h3>
                  <div className="mt-2">
                    <ProgrammeSummary text={programme.note} title={programme.title} tone="compact" />
                  </div>
                  <p className="mt-3 text-[11.5px] text-muted">{programme.timeNote}</p>
                  {hasValidStart(programme.startsAt) && programme.startsAt && (
                    <div className="mt-3">
                      <ProgrammeCountdown
                        title={displayProgrammeTitle(programme.title)}
                        startsAt={programme.startsAt}
                        endsAt={programme.endsAt}
                        serverNow={serverNow}
                        compact
                      />
                    </div>
                  )}
                  <Link
                    href={programme.href}
                    className="mt-5 inline-flex text-[12px] font-semibold text-[color:var(--t-accent)] hover:underline"
                  >
                    View details
                  </Link>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}