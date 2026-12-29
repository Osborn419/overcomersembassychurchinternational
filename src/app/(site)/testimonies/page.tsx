import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { ButtonLink } from "@/components/ui";
import { TestimonyForm } from "@/components/site/testimony-form";
import { listPublicTestimonies } from "@/lib/ops/testimonies";
import { CHURCH } from "@/lib/church";
import { formatInTimezone } from "@/lib/academy/periods";

export const metadata: Metadata = publicPageMetadata({
  title: "Testimonies",
  description: `Testimonies shared with the consent of their authors at ${CHURCH.name}.`,
  path: "/testimonies",
});

export const dynamic = "force-dynamic";

/**
 * Public testimonies. The query itself filters on `status = 'published' AND
 * consent_public = true`, so a mis-set row elsewhere still cannot surface here.
 */
export default async function TestimoniesPage() {
  const testimonies = await listPublicTestimonies(30);

  return (
    <>
      <Breadcrumbs trail={[{ name: "Testimonies", path: "/testimonies" }]} />

      <PageHero
        eyebrow="Testimonies"
        title="What God has done."
        intro="Stories shared by members of the church, published only with their consent and after pastoral review. A testimony sent privately is never shown here."
      />

      <div className="container-page grid gap-10 py-16 lg:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          {testimonies.length === 0 ? (
            <div className="rounded-2xl border border-rule bg-surface p-8 text-center sm:p-12">
              <span
                aria-hidden
                className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[color:var(--t-accent)]/35 bg-[color-mix(in_oklab,var(--color-gold)_10%,var(--t-surface))] text-[color:var(--t-accent)]"
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M12 20s-7-4.35-7-9a4 4 0 0 1 7-2.65A4 4 0 0 1 19 11c0 4.65-7 9-7 9Z" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <h2 className="mt-5 font-display text-xl text-fg sm:text-2xl">Your story could carry someone else</h2>
              <p className="mx-auto mt-3 max-w-md text-[13.5px] leading-relaxed text-muted">
                Testimonies are shared here with the member&rsquo;s consent, after the pastoral team
                has read them. If God has done something in your life, tell us — it may be exactly
                what another person needs to read today.
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <ButtonLink href="#share" variant="primary" size="sm">
                  Share your testimony
                </ButtonLink>
                <ButtonLink href="/prayer" variant="outline" size="sm">
                  Ask for prayer
                </ButtonLink>
              </div>
            </div>
          ) : (
            testimonies.map((testimony) => (
              <article key={testimony.id} className="rounded-2xl border border-rule bg-surface p-6">
                <p className="whitespace-pre-line text-[13.5px] leading-relaxed text-fg">{testimony.body}</p>
                <p className="mt-4 text-[11.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  {testimony.authorName}
                  {testimony.publishedAt ? ` · ${formatInTimezone(testimony.publishedAt).slice(0, 10)}` : ""}
                </p>
              </article>
            ))
          )}
        </div>

        <aside id="share" className="scroll-mt-28">
          <div className="rounded-2xl border border-rule bg-surface p-5">
            <h2 className="text-[13px] font-semibold text-fg">Share yours</h2>
            <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
              The pastoral team reads every testimony first. Nothing is published without your consent.
            </p>
            <div className="mt-4">
              <TestimonyForm />
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
