import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/site/page-hero";
import { AwaitingConfirmation, Badge } from "@/components/ui";
import { getSermonBySlug, getSermons } from "@/lib/content";
import { formatInTimezone } from "@/lib/academy/periods";
import { PENDING_VERIFICATION } from "@/lib/church";

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const sermon = await getSermonBySlug(slug).catch(() => null);
  if (!sermon) return { title: "Message not found" };
  return { title: sermon.title, description: sermon.summary ?? undefined };
}

export default async function SermonDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const sermon = await getSermonBySlug(slug);
  if (!sermon) notFound();

  const related = (await getSermons())
    .filter((item) => item.id !== sermon.id)
    .slice(0, 3);

  return (
    <>
      <PageHero
        eyebrow={sermon.series ?? "Message"}
        title={sermon.title}
        intro={sermon.summary ?? undefined}
      />
      <div className="container-page grid gap-10 py-14 lg:grid-cols-[1.6fr_1fr]">
        <article>
          {sermon.videoUrl ? (
            <div className="aspect-video overflow-hidden rounded-[16px] bg-ink">
              <iframe
                src={sermon.videoUrl}
                title={sermon.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full"
              />
            </div>
          ) : sermon.audioUrl ? (
            <div className="rounded-[16px] border border-line bg-white p-5">
              <audio controls preload="metadata" src={sermon.audioUrl} className="w-full" />
            </div>
          ) : (
            <AwaitingConfirmation
              subject="Recording not yet published"
              needs={`The ${sermon.mediaStatus === "awaiting_asset" ? "recording" : "media asset"} for this message is still being prepared by the Media Team.`}
            />
          )}

          <dl className="mt-6 grid grid-cols-2 gap-4 border-y border-line py-4 text-[12.5px]">
            <div>
              <dt className="text-stone/70">Preacher</dt>
              <dd className="font-medium text-ink">{sermon.preacher ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-stone/70">Date</dt>
              <dd className="font-medium text-ink">
                {sermon.preachedOn ? formatInTimezone(sermon.preachedOn) : "—"}
              </dd>
            </div>
          </dl>

          {sermon.scriptureRefs.length > 0 && (
            <section className="mt-6">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-stone/70">
                Scripture
              </h2>
              <ul className="mt-2 flex flex-wrap gap-2">
                {sermon.scriptureRefs.map((reference) => (
                  <li key={reference}>
                    <Badge tone="gold">{reference}</Badge>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {sermon.notes && (
            <section className="prose-sacred mt-8">
              <h2>Sermon notes</h2>
              {sermon.notes.split(/\n{2,}/).map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
            </section>
          )}
        </article>

        <aside className="space-y-4">
          <div className="card p-5">
            <h2 className="font-display text-lg text-ink">Keep growing</h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-stone">
              Pair this message with the teaching and assessment that unpack it.
            </p>
            <Link href="/academy" className="btn btn-primary btn-sm mt-3 inline-flex">
              Open the Academy
            </Link>
          </div>

          {related.length > 0 && (
            <div className="card p-5">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-stone/70">
                More messages
              </h2>
              <ul className="mt-3 space-y-3">
                {related.map((item) => (
                  <li key={item.id}>
                    <Link href={`/sermons/${item.slug}`} className="group block">
                      <p className="text-[13px] font-medium text-ink group-hover:text-gold-deep">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-stone">
                        {item.preacher}
                        {item.preachedOn && ` · ${formatInTimezone(item.preachedOn)}`}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <AwaitingConfirmation
            compact
            subject={PENDING_VERIFICATION.media.subject}
            needs="Official channel links are added once the church confirms each account."
          />
        </aside>
      </div>
    </>
  );
}
