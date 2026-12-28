import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { publicPageMetadata } from "@/lib/site-metadata";
import { Badge } from "@/components/ui";
import { getSermonNoteBySlug, getSermons } from "@/lib/content";
import { noteParts } from "@/lib/sermon-notes";
import { formatInTimezone } from "@/lib/academy/periods";
import { resolveVideoEmbed, safeExternalUrl } from "@/lib/video";
import { getAudioForSermonSlug } from "@/lib/audio";
import { AudioPlayerCard } from "@/components/audio/audio-player";

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const sermon = await getSermonNoteBySlug(slug).catch(() => null);
  if (!sermon) return { title: "Message not found" };
  return publicPageMetadata({
    title: sermon.title,
    description: sermon.summary ?? undefined,
    path: `/sermons/${slug}`,
    type: "article",
  });
}

export default async function SermonDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const sermon = await getSermonNoteBySlug(slug);
  if (!sermon) notFound();

  /* The stored URL is administrator input; it is framed only if it passed the allow-list. */
  const embed = resolveVideoEmbed(sermon.videoUrl);
  const watchLink = embed ? null : safeExternalUrl(sermon.videoUrl);

  const linkedAudio = await getAudioForSermonSlug(slug).catch(() => []);
  const related = (await getSermons())
    .filter((item) => item.id !== sermon.id)
    .slice(0, 3);

  /*
   * These notes are AI-assisted summaries of the service, supplied by the church
   * and published. Rather than drop the raw string into the masthead, the page
   * labels it and lays it out as readable sections, exactly as the library card
   * does. `noteParts` only splits on blank lines — not a word of the supplied text
   * is changed.
   */
  const isSummaryNote = !sermon.preacher && Boolean(sermon.summary);
  const { lead, blocks } = noteParts(sermon.summary);

  return (
    <>
      <Breadcrumbs
        trail={[
          { name: "Sermons & Message Notes", path: "/sermons" },
          { name: sermon.title, path: `/sermons/${slug}` },
        ]}
      />
      <PageHero
        eyebrow={sermon.series ?? "Message"}
        title={sermon.title}
        intro={
          isSummaryNote
            ? "A written summary of the service, published by the church. Not a verbatim transcript."
            : sermon.summary ?? undefined
        }
      />
        <div className="container-page grid gap-10 py-14 lg:grid-cols-[1.6fr_1fr]">
        <article>
          {/*
            A draft marker appears only for a note that is still unpublished and is
            reachable in a review build. Supplied, published notes carry no badge:
            their publication is authorised and there is nothing to flag.
          */}
          {isSummaryNote && (
            <div className="mb-6 flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-2 rounded-full border border-rule bg-subtle px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-accent)]">
                <span aria-hidden className="h-1 w-1 rounded-full bg-[color:var(--t-accent)]" />
                Sermon summary
              </span>
            </div>
          )}

            {embed ? (
              <div className="aspect-video overflow-hidden rounded-[16px] bg-band">
                <iframe
                  src={embed.embedUrl}
                  title={sermon.title}
                  loading="lazy"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="h-full w-full"
                />
              </div>
            ) : watchLink ? (
              <div className="rounded-[16px] border border-rule bg-surface p-5">
                <p className="text-[13px] leading-relaxed text-muted">
                  This recording is hosted on the church&apos;s own channel rather than embedded
                  here.
                </p>
                <a
                  href={watchLink}
                  className="btn btn-primary btn-sm mt-3 inline-flex"
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Watch the recording
                </a>
              </div>
            ) : sermon.audioUrl ? (
              <div className="rounded-[16px] border border-rule bg-surface p-5">
                <audio controls preload="metadata" src={sermon.audioUrl} className="w-full" />
              </div>
            ) : (
              /* A message whose recording has not been finished yet shows the
                 notes as the substance of the page, with one calm line rather
                 than an internal status label. Nothing is claimed to be
                 playable. */
              <div className="rounded-[16px] border border-rule bg-subtle px-5 py-6">
                <p className="text-[14px] font-semibold text-fg">The recording is on its way</p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                  The written notes for this message are below. Check back soon for the audio,
                  or join us in person at our next gathering.
                </p>
                <Link
                  href="/services"
                  className="mt-4 inline-flex text-[13px] font-semibold text-[color:var(--t-accent)] underline decoration-[color:var(--t-accent)]/30 underline-offset-4"
                >
                  See our service times
                </Link>
              </div>
            )}

            {linkedAudio.length > 0 && (
              <section className="mt-8" data-testid="sermon-linked-audio">
                <h2 className="font-display text-[1.35rem] leading-tight text-fg">Listen to this message</h2>
                <div className="mt-4 space-y-4">
                  {linkedAudio.map((recording) => (
                    <AudioPlayerCard key={recording.id} recording={recording} />
                  ))}
                </div>
              </section>
            )}

            {isSummaryNote && (
              <section className="mt-8">
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                  The summary
                </h2>
                <div className="prose-sacred mt-3">
                  <p className="text-[15px] leading-relaxed text-fg-soft">{lead}</p>
                  {blocks.map((block, index) => (
                    <p key={index} className="mt-4 text-[14px] leading-relaxed text-fg-soft">
                      {block}
                    </p>
                  ))}
                </div>
                <p className="mt-6 border-t border-rule pt-4 text-[12px] leading-relaxed text-muted">
                  This is a written summary of the service, not a verbatim transcript. No speaker or
                  Bible reference has been added to it, and no recording has been supplied.
                </p>
              </section>
            )}

          <dl className="mt-6 grid grid-cols-2 gap-4 border-y border-rule py-4 text-[12.5px]">
            <div>
              <dt className="text-muted">Preacher</dt>
              <dd className="font-medium text-fg">{sermon.preacher ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-muted">Date</dt>
              <dd className="font-medium text-fg">
                {sermon.preachedOn ? formatInTimezone(sermon.preachedOn) : "—"}
              </dd>
            </div>
          </dl>

          {sermon.scriptureRefs.length > 0 && (
            <section className="mt-6">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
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
            <h2 className="font-display text-lg text-fg">Keep growing</h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
              Pair this message with the teaching and assessment that unpack it.
            </p>
            <Link href="/academy" className="btn btn-primary btn-sm mt-3 inline-flex">
              Open the Academy
            </Link>
          </div>

          {related.length > 0 && (
            <div className="card p-5">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                More messages
              </h2>
              <ul className="mt-3 space-y-3">
                {related.map((item) => (
                  <li key={item.id}>
                    <Link href={`/sermons/${item.slug}`} className="group block">
                      <p className="text-[13px] font-medium text-fg group-hover:text-gold-deep">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-muted">
                        {item.preacher}
                        {item.preachedOn && ` · ${formatInTimezone(item.preachedOn)}`}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

        </aside>
      </div>
    </>
  );
}
