import type { Metadata } from "next";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { PastorVisual } from "@/components/brand/pastor-visual";
import { Badge, ButtonLink } from "@/components/ui";
import { groupForPage, stateLabel } from "@/lib/pastor/state";
import { loadPublicBiography } from "@/lib/pastor/public-page";
import { previewContentMode } from "@/lib/preview-mode";
import { CHURCH } from "@/lib/church";
import { siteUrl } from "@/lib/env";
import { formatInTimezone } from "@/lib/academy/periods";

export const dynamic = "force-dynamic";

/**
 * The Head Pastor's biography.
 *
 * Only sections the Head Pastor approved *and* the church published are rendered —
 * the query filters on `state = 'published'`, so a mis-set row elsewhere cannot leak
 * draft wording about a living person. When nothing is published the page says so
 * plainly and points at the office, rather than showing a half-approved draft.
 *
 * A database-free Preview deployment never reaches that query: `previewContentMode()`
 * answers first, the page renders the same honest panel with one sentence about the
 * preview, and nothing from `DRAFT_SECTIONS` is ever served. On Production the read
 * is uncaught, so a database failure stays a failure instead of becoming a quiet
 * "no biography yet".
 */
export async function generateMetadata(): Promise<Metadata> {
  const { sections: published } = await loadPublicBiography({ preview: previewContentMode() });
  const hasContent = published.length > 0;
  const description = hasContent
    ? `The biography of ${CHURCH.headPastor.name}, ${CHURCH.headPastor.title} of ${CHURCH.name}.`
    : `The biography of ${CHURCH.headPastor.name}, ${CHURCH.headPastor.title} of ${CHURCH.name}, is under review and will be published once he has approved the wording.`;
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
  const preview = previewContentMode();
  const { sections } = await loadPublicBiography({ preview });
  const { chapters, statements } = groupForPage(sections);
  const approvedOn = sections
    .map((section) => section.approvedAt)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);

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
        intro={`Founder and ${CHURCH.headPastor.title} of ${CHURCH.name}.`}
        aside={
          <div className="hidden justify-self-center sm:block">
            <div className="w-40">
              <PastorVisual slot="profile" aspect="aspect-[3/4]" size="sm" />
            </div>
          </div>
        }
      />

      <div className="container-page grid gap-10 py-16 lg:grid-cols-[1fr_330px]">
        <article className="space-y-10">
          {sections.length === 0 ? (
            <section className="rounded-2xl border border-dashed border-rule bg-surface p-7">
              <Badge tone="pending">{preview ? "Read-only preview" : "Awaiting approval"}</Badge>
              <h2 className="mt-3 font-display text-xl text-fg">The biography is in review</h2>
              <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
                The church has prepared his biography from the details supplied to it. It will appear here
                once {CHURCH.headPastor.title} has read and approved the exact wording — not before. A
                biography of a living person is not something the church publishes on its own initiative.
              </p>
              {preview && (
                <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
                  This is a read-only preview of the site with no database attached, so the approved
                  wording cannot be read here even if it exists. Nothing unapproved is shown in its place.
                  The published biography appears on the live site once he has approved it.
                </p>
              )}
              <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
                If you would like to know more in the meantime, the church office will answer you directly.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <ButtonLink href="/contact">Contact the office</ButtonLink>
                <ButtonLink href="/about" variant="outline">
                  About the church
                </ButtonLink>
              </div>
            </section>
          ) : (
            chapters.map((section) => (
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
            ))
          )}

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

          {sections.length > 0 && (
            <p className="border-t border-rule pt-4 text-[11px] leading-relaxed text-muted">
              {approvedOn
                ? `Approved wording, last approved ${formatInTimezone(approvedOn)}. `
                : "Approved wording. "}
              Details that could not be confirmed — an unnamed institution, an unverified date, a third
              party who has not agreed to be named — are not published here.
            </p>
          )}
        </article>

        <aside className="space-y-4">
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
                    <span className="ml-1 text-[10px] text-muted">· {stateLabel(section.state).split(" — ")[0]}</span>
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
