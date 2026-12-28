import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { CongregationPhoto } from "@/components/site/gallery-grid";
import { Badge, ButtonLink, EmptyState } from "@/components/ui";
import { noteParts } from "@/lib/sermon-notes";
import { formatInTimezone, periodLabel } from "@/lib/academy/periods";
import {
  getMediaLinks,
  getSermons,
} from "@/lib/content";
import { safeExternalUrl } from "@/lib/video";
import { getPublishedAudio } from "@/lib/audio";
import { AudioPlayerCard, AudioPlayerForUrl } from "@/components/audio/audio-player";
import { PromotionPlacements } from "@/components/site/promotion-placements";
import { bannerFor, currentStream } from "@/lib/ops/live";

export const metadata: Metadata = publicPageMetadata({
  title: "Sermons & Message Notes",
  description:
    "Messages from Overcomers Embassy Church International — recordings, and written summaries of recent services.",
  path: "/sermons",
});

export const revalidate = 300;


export default async function SermonsPage() {
  const [sermons, media, publishedAudio, live] = await Promise.all([
    getSermons(),
    getMediaLinks(),
    getPublishedAudio().catch(() => []),
    currentStream().catch(() => null),
  ]);
  /*
   * The live panel now reads the same state the /live page renders, instead of a
   * fixed "nothing is streamed" sentence. If the church is streaming, this page
   * says so; if not, it says that too — and points at the Live page either way.
   */
  const liveBanner = bannerFor(live);
  const withMedia = sermons.filter((sermon) => sermon.audioUrl || sermon.videoUrl);

  const publishedNotes = sermons.filter((sermon) => !sermon.preacher && Boolean(sermon.summary));
  const notes = publishedNotes.sort((a, b) => (b.preachedOn ?? "").localeCompare(a.preachedOn ?? ""));
  const officialMedia = media.flatMap((link) => {
    const url = safeExternalUrl(link.url);
    return link.isOfficial && url ? [{ ...link, url }] : [];
  });

  return (
    <>
      <Breadcrumbs trail={[{ name: "Sermons & Message Notes", path: "/sermons" }]} />

      <PageHero
        eyebrow="Media library"
        title="Messages that shape a family."
        intro="Recordings and published written summaries from Overcomers Embassy Church International."
        aside={
          <div className="rounded-2xl border border-[color:var(--t-band-rule)] bg-[color:var(--t-band-soft)]/70 px-5 py-4 text-center backdrop-blur-sm">
            <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[color:var(--t-band-accent)]">
              Recordings
            </p>
            <p className="mt-1.5 font-display text-3xl leading-none text-band-fg">
              {withMedia.length}
            </p>
            <p className="mt-1.5 text-[11.5px] text-band-muted">recordings</p>
          </div>
        }
      />
      <PromotionPlacements slot="sermons_sidebar" />

      {/* --------------------------------------------------------- live state */}
      {/*
        There is no live stream today. Rather than a "Live now" player with
        nothing behind it — or a promise that a service will be streamed when the
        church has never given an address — the page states the position and
        offers the office as the human channel.
      */}
      <section aria-labelledby="live-broadcast" className="bg-canvas pt-14">
        <div className="container-page">
          <div className="flex flex-col gap-4 rounded-2xl border border-rule bg-surface p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <p className="eyebrow flex items-center gap-2 text-[color:var(--t-accent)]">
                <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[color:var(--t-accent)]" />
                Live broadcast
              </p>
              <h2 id="live-broadcast" className="mt-2 font-display text-xl text-fg">
                {liveBanner.heading}
              </h2>
              <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-muted">
                {liveBanner.body} This page never shows a player that has nothing behind it.
              </p>
            </div>
            <ButtonLink href="/live" variant="outline" className="shrink-0">
              {liveBanner.state === "live" ? "Watch live" : "Live page"}
            </ButtonLink>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------- recordings */}
      <section className="bg-canvas py-16 sm:py-20">
        <div className="container-page">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow text-[color:var(--t-accent)]">Recording library</p>
              <h2 className="mt-3 font-display text-[1.75rem] leading-tight text-fg sm:text-[2rem]">
                Watch and listen
              </h2>
              <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-muted">
                {withMedia.length > 0
                  ? `${withMedia.length} verified recording${withMedia.length === 1 ? "" : "s"} available.`
                  : "No recordings are currently published."}
              </p>
            </div>
            <Badge tone="neutral">Church media library</Badge>
          </div>

          <div className="mt-8">
            {withMedia.length === 0 ? (
              <EmptyState
                title="No recordings are currently published"
                body="You can continue with the published teachings in the Academy while recordings are unavailable."
                action={
                  <div className="flex flex-wrap justify-center gap-3">
                    <ButtonLink href="/services" variant="primary">
                      See our service times
                    </ButtonLink>
                    <ButtonLink href="/academy" variant="outline">
                      Study in the Academy
                    </ButtonLink>
                  </div>
                }
              />
            ) : (
              <ul className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                {withMedia.map((sermon) => (
                  <li key={sermon.id} className="card card-hover group overflow-hidden">
                    <div className={safeExternalUrl(sermon.videoUrl) ? "relative flex aspect-video items-center justify-center overflow-hidden bg-band" : "relative"}>
                      {safeExternalUrl(sermon.videoUrl) && (
                        <div className="absolute inset-0 bg-[radial-gradient(80%_80%_at_50%_20%,var(--t-band-soft),var(--t-band))]" />
                      )}
                      {safeExternalUrl(sermon.videoUrl) ? (
                        <a
                          href={safeExternalUrl(sermon.videoUrl) as string}
                          className="btn btn-primary btn-sm relative"
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          Watch message
                        </a>
                      ) : sermon.audioUrl ? (
                        <AudioPlayerForUrl
                          audioUrl={sermon.audioUrl}
                          title={sermon.title}
                          id={sermon.id}
                          slug={sermon.slug}
                          description={sermon.summary}
                          speaker={sermon.preacher}
                          recordedOn={sermon.preachedOn}
                          category="sermon"
                        />
                      ) : null}
                    </div>
                    <div className="p-5">
                      <h3 className="font-display text-lg leading-snug text-fg">
                        <Link href={`/sermons/${sermon.slug}`} className="hover:text-[color:var(--t-accent)]">
                          {sermon.title}
                        </Link>
                      </h3>
                      <p className="mt-1.5 text-[12px] text-muted">
                        {(sermon.preacher || sermon.preachedOn) &&
                          [sermon.preacher, sermon.preachedOn ? formatInTimezone(sermon.preachedOn) : null]
                            .filter(Boolean)
                            .join(" · ")}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------ message notes */}
      {notes.length > 0 && (
        <section className="border-t border-rule bg-surface py-16 sm:py-20">
          <div className="container-page">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow text-[color:var(--t-accent)]">Message notes</p>
                <h2 className="mt-3 font-display text-[1.75rem] leading-tight text-fg sm:text-[2rem]">
                  Summaries of recent services
                </h2>
                <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-muted">
                  Written summaries of services held at the Embassy in November and December 2026,
                  published as supplied by the church. They are summaries, not verbatim transcripts,
                  and nothing has been added to them here.
                </p>
              </div>
              <Badge tone="success">
                {notes.filter((note) => note.isPublished).length} published
                </Badge>
              </div>

              {/* Preaching is what these pages hold, so the library shows it. Wide
                  and quiet, beneath the heading, above the notes themselves. */}
              <CongregationPhoto
                slotId="teaching"
                aspect="aspect-[3/2]"
                sizes="(max-width: 1024px) 100vw, 1100px"
                label="The Word taught"
                alt="A minister of Overcomers Embassy Church International preaching from a lectern during a church service."
                showPermissionNote={false}
                className="mt-8"
              />

              <div className="mt-8 grid gap-5 lg:grid-cols-3">
              {notes.map((note) => {
                const { lead, blocks } = noteParts(note.summary);
                return (
                  <article
                    key={note.id}
                    className="flex flex-col overflow-hidden rounded-[18px] border border-rule bg-surface"
                  >
                    <div className="border-b border-rule bg-subtle px-6 pb-5 pt-6">
                      <p className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-accent)]">
                        <span className="h-1 w-1 rounded-full bg-[color:var(--t-accent)]" />
                        Sermon summary
                      </p>
                      <h3 className="mt-3 font-display text-[1.2rem] leading-snug text-fg">
                        {note.title}
                      </h3>
                      <p className="mt-2 text-[12px] text-muted">
                        {note.preachedOn && formatInTimezone(note.preachedOn)}
                        {note.preachedOn && note.scriptureRefs.length > 0 && " · "}
                        {note.scriptureRefs.length > 0 && (
                          <> · {note.scriptureRefs.join(", ")}</>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-1 flex-col p-6">
                      <p className="text-[13.5px] leading-relaxed text-fg-soft">{lead}</p>
                      <div className="mt-4 space-y-3">
                        {blocks.slice(0, 3).map((block, i) => (
                          <p key={i} className="text-[12.5px] leading-relaxed text-muted">
                            {block}
                          </p>
                        ))}
                      </div>
                      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-5">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-rule bg-subtle px-2.5 py-1 text-[10.5px] font-semibold text-muted">
                          Message notes
                        </span>
                        <Link
                          href={`/sermons/${note.slug}`}
                          className="group inline-flex items-center gap-1.5 text-[12px] font-semibold text-[color:var(--t-accent)] hover:underline"
                        >
                          Read the full summary
                          <span aria-hidden className="transition-transform group-hover:translate-x-0.5">&#8594;</span>
                        </Link>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

          </div>
        </section>
      )}

      {/* ------------------------------------------------------ audio library */}
      {publishedAudio.length > 0 && (
        <section className="border-t border-rule bg-canvas py-16 sm:py-20" data-testid="sermons-audio-library">
          <div className="container-page">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow text-[color:var(--t-accent)]">Audio library</p>
                <h2 className="mt-3 font-display text-[1.75rem] leading-tight text-fg sm:text-[2rem]">
                  Listen to the latest recordings
                </h2>
              </div>
              <Link href="/audio" className="text-[13px] font-semibold text-[color:var(--t-accent)] underline decoration-[color:var(--t-accent)]/30 underline-offset-4">
                Open the audio library
              </Link>
            </div>
            <div className="mt-8 grid gap-5 md:grid-cols-2">
              {publishedAudio.slice(0, 4).map((recording) => (
                <AudioPlayerCard key={recording.id} recording={recording} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* --------------------------------------------------------- channels */}
      <section className="border-t border-rule bg-subtle py-16 sm:py-20">
        <div className="container-page">
          <p className="eyebrow text-[color:var(--t-accent)]">Stay connected</p>
          <h2 className="mt-3 font-display text-[1.75rem] leading-tight text-fg sm:text-[2rem]">
            Follow the church
          </h2>
          <p className="mt-2 max-w-xl text-[14px] leading-relaxed text-muted">
            Use only links explicitly identified as official church channels.
          </p>
          <div className="mt-7">
            {officialMedia.length > 0 ? (
              <div className="flex flex-wrap gap-3">
                {officialMedia.map((link) => (
                  <a
                    key={link.id}
                    href={link.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="btn btn-outline btn-sm"
                  >
                    {link.label}
                  </a>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-muted">
                For church updates, use the published contact details on the{' '}
                <Link href="/contact" className="link-underline text-gold-deep">contact page</Link>.
              </p>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
