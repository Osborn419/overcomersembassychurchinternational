import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { Blocks } from "@/components/content/blocks";
import { Badge, ButtonLink, SectionHeading } from "@/components/ui";
import { CongregationPhoto } from "@/components/site/gallery-grid";
import { getPage } from "@/lib/content";
import { CHURCH } from "@/lib/church";
import { PastorVisual } from "@/components/brand/pastor-visual";
import { VisionStatement } from "@/components/site/vision-statement";
import { AboutEssentials } from "@/components/site/about-essentials";

export const metadata: Metadata = publicPageMetadata({
  title: "About the Church",
  description:
    "Who Overcomers Embassy Church International is, our vision, and the office of the Head Pastor.",
  path: "/about",
});

export const revalidate = 300;

export default async function AboutPage() {
  const [about, vision, beliefs, pastor] = await Promise.all([
    getPage("about"),
    getPage("vision"),
    getPage("beliefs"),
    getPage("head-pastor"),
  ]);

  const sections = [
    { id: "about", label: "The Church" },
    { id: "vision", label: "Our Vision" },
    ...(beliefs?.body.length ? [{ id: "beliefs", label: "What We Believe" }] : []),
    { id: "head-pastor", label: "Head Pastor" },
  ];

  return (
    <>
      <Breadcrumbs trail={[{ name: "About", path: "/about" }]} />

      <PageHero
        eyebrow="About us"
        title="A house of overcomers, built on the Word."
        intro={
          <>
            {CHURCH.name} is a family of believers in {CHURCH.country} and across the nations,
            gathered around the confession that we are more than conquerors through Christ.
          </>
        }
        aside={
          <div className="rounded-2xl border border-[color:var(--t-band-rule)] bg-surface px-6 py-5 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-[color:var(--t-accent)]">
              Our motto
            </p>
            <p className="mt-2 font-display text-2xl text-band-fg">{CHURCH.motto}</p>
          </div>
        }
      />

      <nav aria-label="On this page" className="sticky top-[var(--header-h)] z-20 border-b border-rule bg-surface/90 backdrop-blur">
        <div className="container-page flex gap-1 overflow-x-auto py-3">
          {sections.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="shrink-0 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium text-muted transition-colors hover:bg-surface hover:text-fg"
            >
              {section.label}
            </a>
          ))}
        </div>
      </nav>

      <div className="container-page grid gap-12 py-16 lg:grid-cols-[1fr_300px]">
        <div className="max-w-3xl space-y-16">
          <section id="about" className="scroll-mt-[calc(var(--header-h)+var(--preview-bar-h,0px)+28px)]">
            <SectionHeading eyebrow="The Church" title={about?.body.length ? about.title : "About the Church"} />
            <div className="mt-6">
              {about?.body.length ? (
                <Blocks blocks={about.body} />
              ) : (
                <AboutEssentials />
              )}
            </div>
              {/* The congregation itself, not an illustration of it. The caption
                  sits beneath the frame and states the permission position. */}
              <CongregationPhoto
                slotId="worship"
                aspect="aspect-[16/10]"
                sizes="(max-width: 1024px) 100vw, 720px"
                className="mt-10"
              />
              {/* A second frame, paired rather than stacked: the room at worship
                  and the room at prayer. Two photographs from one service read as
                  a morning; two unrelated ones read as decoration. */}
              <CongregationPhoto
                slotId="prayer"
                aspect="aspect-[16/10]"
                sizes="(max-width: 1024px) 100vw, 720px"
                label="A Sunday gathering"
                alt="Members of Overcomers Embassy Church International standing in prayer with hands raised during a service at Sakumono."
                className="mt-6"
              />
          </section>

          <section id="vision" className="scroll-mt-[calc(var(--header-h)+var(--preview-bar-h,0px)+28px)]">
            <SectionHeading eyebrow="Direction" title="Our Vision" />
            <div className="mt-7">
              <VisionStatement />
            </div>
            {vision?.body.length ? (
              <div className="mt-10"><Blocks blocks={vision.body} /></div>
            ) : null}
          </section>

          {beliefs?.body.length ? (
            <section id="beliefs" className="scroll-mt-[calc(var(--header-h)+var(--preview-bar-h,0px)+28px)]">
              <SectionHeading eyebrow="Doctrine" title={beliefs.title} />
              <div className="mt-6"><Blocks blocks={beliefs.body} /></div>
            </section>
          ) : null}

          <section id="head-pastor" className="scroll-mt-[calc(var(--header-h)+var(--preview-bar-h,0px)+28px)]">
            <SectionHeading eyebrow="Leadership" title="The Head Pastor" />

            {/* The photograph is shown at its own portrait proportions rather
                than cropped to a banner. A 16:10 crop would take the top of a
                standing figure's head off and is the single most common way a
                good portrait is ruined in a web layout. */}
            <div className="mt-8 grid gap-8 sm:grid-cols-[0.85fr_1.15fr] sm:items-start">
                <div>
                  <PastorVisual slot="profile" aspect="aspect-[3/4]" size="md" />
                  <p className="mt-3 text-[11px] leading-relaxed text-muted">
                    {CHURCH.headPastor.name} — {CHURCH.headPastor.title}
                  </p>
                  {/* The fourth supplied portrait, shown here so the page carries the
                      man in more than one frame. Kept small and secondary: it is a
                      second look, not a competing hero. */}
                  <div className="mt-5 max-w-[190px]">
                    <PastorVisual slot="welcome" aspect="aspect-[3/4]" size="sm" compact />
                  </div>
                </div>
              <div className="min-w-0">
                {pastor?.body.length ? <Blocks blocks={pastor.body} /> : null}
                <div className="mt-5 flex flex-wrap gap-3">
                  <ButtonLink href="/about/pastor" variant="outline">
                    Meet our Head Pastor
                  </ButtonLink>
                </div>
              </div>
            </div>
          </section>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-32 lg:self-start">
          <div className="card p-5">
            <p className="eyebrow">At a glance</p>
            <dl className="mt-4 space-y-3 text-[13px]">
              {[
                ["Name", CHURCH.name],
                ["Motto", CHURCH.motto],
                ["Head Pastor", CHURCH.headPastor.name],
                ["Reporting timezone", CHURCH.defaultTimezone.replace("_", " / ")],
                ["Country", CHURCH.country],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                    {label}
                  </dt>
                  <dd className="mt-0.5 text-fg">{value}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="rounded-2xl border border-rule bg-surface p-5">
            <Badge tone="ink">Next step</Badge>
            <p className="mt-3 font-display text-lg text-fg">Come and see.</p>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
              Plan a visit and our welcome team will take care of the rest.
            </p>
            <ButtonLink href="/visit" size="sm" className="mt-4 w-full" variant="ink">
              Plan your visit
            </ButtonLink>
          </div>
        </aside>
      </div>
    </>
  );
}
