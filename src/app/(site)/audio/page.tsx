import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { EmptyState } from "@/components/ui";
import { getPublishedAudio } from "@/lib/audio";
import { AudioPlayerCard } from "@/components/audio/audio-player";
import { PromotionPlacements } from "@/components/site/promotion-placements";

export const metadata: Metadata = publicPageMetadata({
  title: "Audio Library",
  description:
    "Listen to sermons, teachings and programme recordings from Overcomers Embassy Church International.",
  path: "/audio",
});

export const dynamic = "force-dynamic";

export default async function AudioPage() {
  const recordings = await getPublishedAudio().catch(() => []);

  return (
    <>
      <Breadcrumbs trail={[{ name: "Audio Library", path: "/audio" }]} />
      <PageHero
        eyebrow="Audio Library"
        title="Listen, and keep growing."
        intro="Sermons, teachings and programme recordings from the Embassy — press play whenever you are ready."
      />
      <PromotionPlacements slot="audio_library" />
      <section className="bg-canvas py-16 sm:py-20">
        <div className="container-page">
          {recordings.length === 0 ? (
            <EmptyState
              title="No audio recordings are currently published"
              body="Please check this library after a sermon, teaching or programme recording is published."
            />
          ) : (
            <div className="grid gap-5 md:grid-cols-2" data-testid="audio-library">
              {recordings.map((recording) => (
                <AudioPlayerCard key={recording.id} recording={recording} />
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
