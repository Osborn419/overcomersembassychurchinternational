import type { Metadata } from "next";
import { PageHero } from "@/components/site/page-hero";
import { EmptyState } from "@/components/ui";
import { getPublishedAudio } from "@/lib/audio";
import { AudioPlayerCard } from "@/components/audio/audio-player";

export const metadata: Metadata = {
  title: "Audio Library",
  description:
    "Listen to sermons, teachings and programme recordings from Overcomers Embassy Church International.",
};

export const dynamic = "force-dynamic";

export default async function AudioPage() {
  const recordings = await getPublishedAudio().catch(() => []);

  return (
    <>
      <PageHero
        eyebrow="Audio Library"
        title="Listen, and keep growing."
        intro="Sermons, teachings and programme recordings from the Embassy — press play whenever you are ready."
      />
      <section className="bg-canvas py-16 sm:py-20">
        <div className="container-page">
          {recordings.length === 0 ? (
            <EmptyState
              title="No recordings published yet"
              body="The church's audio library is being prepared. Published sermons, teachings and programme recordings will appear here to listen to."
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
