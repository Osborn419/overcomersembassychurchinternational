import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { Badge } from "@/components/ui";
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
            <div className="rounded-2xl border border-dashed border-rule bg-surface p-8">
              <Badge tone="neutral">Nothing published yet</Badge>
              <p className="mt-3 max-w-xl text-[13px] leading-relaxed text-muted">
                The church has not published a testimony on this page yet. When one is shared with
                consent and approved by the pastoral team, it will appear here.
              </p>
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

        <aside>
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
