import type { Metadata } from "next";
import { PageHero } from "@/components/site/page-hero";
import { AwaitingConfirmation, Badge, ButtonLink, EmptyState } from "@/components/ui";
import { getMediaLinks, getSermons } from "@/lib/content";
import { formatInTimezone } from "@/lib/academy/periods";
import { PENDING_VERIFICATION } from "@/lib/church";

export const metadata: Metadata = {
  title: "Sermons & Media",
  description:
    "Watch and listen to messages from Overcomers Embassy Church International, and follow the church's official media channels.",
};

export const revalidate = 300;

export default async function SermonsPage() {
  const [sermons, media] = await Promise.all([getSermons(), getMediaLinks()]);
  const withMedia = sermons.filter((sermon) => sermon.audioUrl || sermon.videoUrl);

  return (
    <>
      <PageHero
        eyebrow="Media library"
        title="Sermons & the Word."
        intro="Messages from the pulpit, available to watch, listen and revisit. Recordings are published by the Media Administrator once verified."
      />

      <div className="container-page py-16">
        <section aria-labelledby="latest">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 id="latest" className="font-display text-2xl text-ink">
                Latest messages
              </h2>
              <p className="mt-1.5 text-[13.5px] text-stone">
                {withMedia.length > 0
                  ? `${withMedia.length} recording${withMedia.length === 1 ? "" : "s"} available`
                  : "No recordings have been published yet"}
              </p>
            </div>
            <Badge tone="neutral">Updated by the Media Team</Badge>
          </div>

          <div className="mt-7">
            {withMedia.length === 0 ? (
              <EmptyState
                title="The sermon library is being prepared"
                body="Verified recordings, titles, dates and speakers are required before anything is published here. No placeholder audio or video is used."
                action={<ButtonLink href="/academy" variant="outline">Study in the Academy meanwhile</ButtonLink>}
              />
            ) : (
              <ul className="grid gap-4 md:grid-cols-2">
                {withMedia.map((sermon) => (
                  <li key={sermon.id} className="card card-hover overflow-hidden">
                    <div className="flex aspect-video items-center justify-center bg-ink">
                      {sermon.videoUrl ? (
                        <a
                          href={sermon.videoUrl}
                          className="btn btn-primary btn-sm"
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          Watch message
                        </a>
                      ) : (
                        <audio controls preload="none" src={sermon.audioUrl ?? undefined} className="w-11/12" />
                      )}
                    </div>
                    <div className="p-5">
                      <h3 className="font-display text-lg text-ink">
                        <a href={`/sermons/${sermon.slug}`} className="hover:text-gold-deep">
                          {sermon.title}
                        </a>
                      </h3>
                      <p className="mt-1 text-[12px] text-stone">
                        {sermon.preacher} {sermon.preachedOn && `· ${formatInTimezone(sermon.preachedOn)}`}
                      </p>
                      {sermon.summary && (
                        <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-stone">
                          {sermon.summary}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-8">
            <AwaitingConfirmation
              subject="Sermon recordings & archive"
              needs="Uploaded audio/video files (or an official channel URL), confirmed titles, speakers and dates for each message."
            />
          </div>
        </section>

        <section aria-labelledby="channels" className="mt-16">
          <h2 id="channels" className="font-display text-2xl text-ink">
            Official channels
          </h2>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-stone">
            Only accounts confirmed by the church are linked. We do not guess handles, and no
            unverified social profile is ever presented as official.
          </p>

          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {media.map((link) => (
              <div
                key={link.id}
                className={`rounded-xl border p-4 ${
                  link.url ? "border-line bg-white" : "border-dashed border-line bg-white/60"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-semibold text-ink">{link.platform}</p>
                  {link.url && link.isOfficial ? (
                    <Badge tone="success">Verified</Badge>
                  ) : (
                    <Badge tone="pending">Pending</Badge>
                  )}
                </div>
                {link.url ? (
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="link-underline mt-1.5 inline-block text-[12px] text-gold-deep"
                  >
                    {link.handle ?? "Open channel"}
                  </a>
                ) : (
                  <p className="mt-1.5 text-[12px] text-stone/70">
                    {PENDING_VERIFICATION.media.needs.split(".")[0]}.
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
