import { CongregationPhoto } from "@/components/site/gallery-grid";
import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { ButtonLink } from "@/components/ui";
import { getMinistries } from "@/lib/content";

export const metadata: Metadata = publicPageMetadata({
  title: "Ministries & Departments",
  description:
    "Find out how to serve at Overcomers Embassy Church International.",
  path: "/ministries",
});

export const revalidate = 300;

export default async function MinistriesPage() {
  const ministries = await getMinistries();

  return (
    <>
      <Breadcrumbs trail={[{ name: "Ministries & Departments", path: "/ministries" }]} />

      <PageHero
        eyebrow="Serve"
        title="Ministries & departments."
        intro="Speak with the church office about serving at Overcomers Embassy Church International."
      />

      <div className="container-page py-16">
        {ministries.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {ministries.map((ministry) => (
              <article key={ministry.id} className="card card-hover p-6">
                <h2 className="font-display text-lg text-fg">{ministry.name}</h2>
                {ministry.summary && (
                  <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{ministry.summary}</p>
                )}
                {ministry.body && (
                  <p className="mt-3 whitespace-pre-line text-[13px] leading-relaxed text-fg-soft">{ministry.body}</p>
                )}
                {(ministry.leaderName || ministry.contactEmail) && (
                  <dl className="mt-4 space-y-2 text-[12.5px]">
                  {ministry.leaderName && (
                    <div>
                      <dt className="text-muted">Leader</dt>
                      <dd className="text-fg">{ministry.leaderName}</dd>
                    </div>
                  )}
                  {ministry.contactEmail && (
                    <div>
                      <dt className="text-muted">Contact</dt>
                      <dd className="text-fg">{ministry.contactEmail}</dd>
                    </div>
                  )}
                  </dl>
                )}
              </article>
            ))}
          </div>
        )}

        {/* Ministry happens among people, so the page shows the people. */}
        <div className="mt-14">
          <CongregationPhoto
            slotId="congregation"
            aspect="aspect-[16/9]"
            sizes="(max-width: 1024px) 100vw, 900px"
          />
        </div>

        <section className="mt-10 rounded-2xl border border-rule bg-surface p-7">
          <h2 className="font-display text-xl text-fg">Ready to serve?</h2>
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
            Contact the church office to ask where you can help or to speak to the pastoral team.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <ButtonLink href="/register" variant="ink" size="sm">
              Become a member
            </ButtonLink>
            <ButtonLink href="/contact" variant="outline" size="sm">
              Ask a question
            </ButtonLink>
          </div>
        </section>
      </div>
    </>
  );
}
