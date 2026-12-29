import type { Metadata } from "next";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { PastorVisual } from "@/components/brand/pastor-visual";
import { groupForPage } from "@/lib/pastor/state";
import { loadPublicBiography } from "@/lib/pastor/public-page";
import { previewContentMode } from "@/lib/preview-mode";
import { CHURCH } from "@/lib/church";
import { siteUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

/** A leadership profile; biographical text is added only from published sections. */
export async function generateMetadata(): Promise<Metadata> {
  const { sections: published } = await loadPublicBiography({ preview: previewContentMode() });
  const hasContent = published.length > 0;
  const description = hasContent
    ? `The biography of ${CHURCH.headPastor.name}, ${CHURCH.headPastor.title} of ${CHURCH.name}.`
    : `${CHURCH.headPastor.name}, ${CHURCH.headPastor.title} of ${CHURCH.name}.`;
  return {
    title: `${CHURCH.headPastor.name} — ${CHURCH.headPastor.title}`,
    description,
    alternates: { canonical: "/about/pastor" },
    // A page with no approved wording should not be indexed as a biography.
    robots: hasContent ? undefined : { index: false, follow: true },
    openGraph: {
      title: `${CHURCH.headPastor.name} — ${CHURCH.headPastor.title}`,
      description,
      url: `${siteUrl()}/about/pastor`,
      siteName: CHURCH.name,
      type: "profile",
      locale: "en_GH",
      images: [
        {
          url: "/og-image.jpg",
          width: 1200,
          height: 630,
          alt: `${CHURCH.headPastor.name} — ${CHURCH.headPastor.title}`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: `${CHURCH.headPastor.name} — ${CHURCH.headPastor.title}`,
      description,
      images: ["/og-image.jpg"],
    },
  };
}

export default async function PastorBiographyPage() {
  const { sections } = await loadPublicBiography({ preview: previewContentMode() });
  const { chapters, statements } = groupForPage(sections);

  const personJsonLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: CHURCH.headPastor.name,
    jobTitle: CHURCH.headPastor.title,
    url: `${siteUrl()}/about/pastor`,
    worksFor: {
      "@type": "Church",
      name: CHURCH.name,
      url: siteUrl(),
    },
    ...(chapters.length > 0
      ? { description: chapters[0].body.split("\n")[0].slice(0, 300) }
      : {}),
  };

  return (
    <>
      <Breadcrumbs trail={[{ name: "About", path: "/about" }, { name: CHURCH.headPastor.name, path: "/about/pastor" }]} />

      <PageHero
        eyebrow="Leadership"
        title={CHURCH.headPastor.name}
        intro={`${CHURCH.headPastor.title} of ${CHURCH.name}.`}
        aside={
          <div className="hidden justify-self-center sm:block">
            <div className="w-40">
              <PastorVisual slot="profile" aspect="aspect-[3/4]" size="sm" />
            </div>
          </div>
        }
      />

      <div className={`container-page grid gap-10 py-16 ${sections.length ? "lg:grid-cols-[1fr_330px]" : "max-w-4xl"}`}>
        {sections.length > 0 && (
          <article className="space-y-10">
            {chapters.map((section) => (
              <section key={section.id} id={section.key} className="scroll-mt-32">
                <h2 className="font-display text-xl text-fg sm:text-2xl">{section.heading}</h2>
                {section.kind === "testimony" ? (
                  <blockquote className="mt-3 border-l-2 border-[color:var(--t-accent)] pl-4">
                    <div className="space-y-3">
                      {section.body.split("\n\n").map((paragraph, index) => (
                        <p key={index} className="text-[14.5px] leading-relaxed text-fg-soft">
                          {paragraph}
                        </p>
                      ))}
                    </div>
                  </blockquote>
                ) : (
                  <div className="mt-3 space-y-3">
                    {section.body.split("\n\n").map((paragraph, index) => (
                      <p key={index} className="text-[14.5px] leading-relaxed text-fg-soft">
                        {paragraph}
                      </p>
                    ))}
                  </div>
                )}
              </section>
            ))}

          {statements.length > 0 && (
            <section className="grid gap-4 sm:grid-cols-2">
              {statements.map((section) => (
                <div key={section.id} id={section.key} className="rounded-2xl border border-rule bg-surface p-5">
                  <p className="eyebrow text-[color:var(--t-accent)]">{section.heading}</p>
                  <p className="mt-2 text-[13.5px] leading-relaxed text-fg-soft">{section.body.split("\n\n")[0]}</p>
                  {section.body.split("\n\n").length > 1 && (
                    <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                      {section.body.split("\n\n").slice(1).join(" ")}
                    </p>
                  )}
                </div>
              ))}
            </section>
          )}

          </article>
        )}

        <aside className={sections.length ? "space-y-4" : "grid gap-4 sm:grid-cols-2"}>
          <div className="rounded-2xl border border-rule bg-surface p-5">
            <p className="eyebrow">At a glance</p>
            <dl className="mt-3 space-y-2.5 text-[12.5px]">
              {[
                ["Name", CHURCH.headPastor.name],
                ["Office", CHURCH.headPastor.title],
                ["Church", CHURCH.name],
                ["Motto", CHURCH.motto],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">{label}</dt>
                  <dd className="mt-0.5 text-fg">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="rounded-2xl border border-rule bg-surface p-5">
            <p className="eyebrow">Where he leads</p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
              {CHURCH.name} meets at Sakumono, in the Tema Metropolitan Assembly of the Greater Accra
              Region, Ghana.
            </p>
            <div className="mt-3 flex flex-col gap-2 text-[12.5px] font-semibold">
              <Link href="/about" className="text-accent">
                About the church →
              </Link>
              <Link href="/services" className="text-accent">
                Service times →
              </Link>
              <Link href="/contact" className="text-accent">
                Contact the office →
              </Link>
            </div>
          </div>
          {sections.length > 0 && (
            <div className="rounded-2xl border border-rule bg-surface p-5">
              <p className="eyebrow">Sections</p>
              <ul className="mt-2 space-y-1.5 text-[12px]">
                {sections.map((section) => (
                  <li key={section.id}>
                    <a href={`#${section.key}`} className="text-muted hover:text-fg">
                      {section.heading}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      <script
        type="application/ld+json"
        // Built from church constants and published text only.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(personJsonLd) }}
      />
    </>
  );
}
