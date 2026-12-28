import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { Badge, ButtonLink, EmptyState } from "@/components/ui";
import { bannerFor, currentStream, isAllowedVideoUrl, recentRecordings, upcomingStreams } from "@/lib/ops/live";
import { formatInTimezone } from "@/lib/academy/periods";
import { CHURCH, WEEKLY_SERVICES, dayName } from "@/lib/church";

export const metadata: Metadata = publicPageMetadata({
  title: "Live",
  description: `Watch ${CHURCH.name} live, see the next scheduled stream, and find recent recordings.`,
  path: "/live",
});

export const dynamic = "force-dynamic";

/**
 * The Live page.
 *
 * "LIVE NOW" is derived, never decorative: the state comes from the published
 * stream record and its scheduled window. When nothing is streaming, the page says
 * so and offers the next scheduled time and the recording archive instead of an
 * empty player.
 */
export default async function LivePage() {
  const now = new Date();
  const [stream, upcoming, recordings] = await Promise.all([
    currentStream(now),
    upcomingStreams(4, now),
    recentRecordings(4, now),
  ]);
  const banner = bannerFor(stream, now);
  const showEmbed = banner.state === "live" && stream?.embedUrl && isAllowedVideoUrl(stream.embedUrl);

  return (
    <>
      <Breadcrumbs trail={[{ name: "Live", path: "/live" }]} />

      <PageHero
        eyebrow="Live"
        title={
          banner.state === "live"
            ? "We are live now."
            : banner.state === "upcoming"
              ? "The next service is scheduled."
              : "No live stream is running."
        }
        intro={banner.body}
        aside={
          <div className="rounded-2xl border border-[color:var(--t-band-rule)] bg-[color:var(--t-band-soft)]/70 px-5 py-4 text-center backdrop-blur-sm">
            <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[color:var(--t-band-accent)]">
              Status
            </p>
            <p className="mt-1.5 font-display text-xl leading-tight text-band-fg">
              {banner.state === "live" ? "LIVE NOW" : banner.state === "upcoming" ? "UPCOMING" : banner.state === "recorded" ? "RECORDING AVAILABLE" : "OFF AIR"}
            </p>
            <p className="mt-1 text-[11px] text-band-muted">Africa/Accra</p>
          </div>
        }
      />

      <div className="container-page grid gap-10 py-16 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {showEmbed ? (
            <div className="overflow-hidden rounded-2xl border border-rule bg-band">
              <div className="aspect-video w-full">
                <iframe
                  src={stream!.embedUrl!}
                  title={stream!.title}
                  loading="lazy"
                  className="h-full w-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-rule bg-surface p-8">
              <Badge tone={banner.state === "live" ? "success" : banner.state === "upcoming" ? "pending" : "neutral"}>
                {banner.state === "live" ? "LIVE NOW" : banner.state === "upcoming" ? "UPCOMING" : "OFF AIR"}
              </Badge>
              <h2 className="mt-3 font-display text-xl text-fg">{banner.heading}</h2>
              <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-muted">{banner.body}</p>
              {banner.cta && (
                <div className="mt-4">
                  <ButtonLink href={banner.cta.href}>{banner.cta.label}</ButtonLink>
                </div>
              )}
              {banner.state === "upcoming" && stream?.scheduledStart && (
                <p className="mt-3 text-[12.5px] font-medium text-fg">
                  Starts {formatInTimezone(stream.scheduledStart)}
                </p>
              )}
            </div>
          )}

          <section>
            <h2 className="font-display text-lg text-fg">Coming up</h2>
            {upcoming.length === 0 ? (
              <div className="mt-3">
                <EmptyState
                  title="Our next stream will appear here"
                  body="When a live broadcast is scheduled, its date and start time are shown here. Until then, you are welcome to join us in person at any of our weekly gatherings."
                />
              </div>
            ) : (
              <ul className="mt-3 space-y-3">
                {upcoming.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rule bg-surface px-4 py-3">
                    <div>
                      <p className="text-[13px] font-semibold text-fg">{entry.title}</p>
                      <p className="text-[11.5px] text-muted">
                        {entry.scheduledStart ? formatInTimezone(entry.scheduledStart) : "Time to be confirmed"}
                      </p>
                    </div>
                    <Badge tone="pending">Upcoming</Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-rule bg-surface p-5">
            <h2 className="text-[13px] font-semibold text-fg">Service times</h2>
            <ul className="mt-3 space-y-2 text-[12.5px] text-muted">
              {WEEKLY_SERVICES.map((service) => (
                <li key={service.key} className="flex items-baseline justify-between gap-3">
                  <span>
                    {dayName(service.dayOfWeek)} — {service.name}
                  </span>
                  <span className="whitespace-nowrap font-medium text-fg">
                    {service.start}–{service.end}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[11px] leading-relaxed text-muted">
              Times are West Africa (GMT), and do not change with daylight saving.
            </p>
          </div>
          {recordings.length > 0 && (
            <div className="rounded-2xl border border-rule bg-surface p-5">
              <h2 className="text-[13px] font-semibold text-fg">Recent services</h2>
              <ul className="mt-3 space-y-2">
                {recordings.map((entry) => (
                  <li key={entry.id} className="text-[12px] leading-relaxed">
                    <a
                      href={entry.recordingUrl ?? entry.watchUrl ?? "#"}
                      className="font-medium text-accent"
                      rel="noreferrer"
                    >
                      {entry.title}
                    </a>
                    {entry.scheduledStart && (
                      <span className="block text-[11px] text-muted">
                        {formatInTimezone(entry.scheduledStart)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="rounded-2xl border border-rule bg-surface p-5">
            <h2 className="text-[13px] font-semibold text-fg">Missed it?</h2>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
              Recordings are published to the sermon library once the Media Team supplies them.
            </p>
            <Link href="/sermons" className="mt-3 inline-block text-[12.5px] font-semibold text-accent">
              Go to the sermon library →
            </Link>
          </div>
        </aside>
      </div>
    </>
  );
}
