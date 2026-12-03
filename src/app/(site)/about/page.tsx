import type { Metadata } from "next";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Blocks } from "@/components/content/blocks";
import { AwaitingConfirmation, Badge, ButtonLink, PendingBadge, SectionHeading } from "@/components/ui";
import { getPage } from "@/lib/content";
import { CHURCH, PENDING_VERIFICATION } from "@/lib/church";

export const metadata: Metadata = {
  title: "About the Church",
  description:
    "Who Overcomers Embassy Church International is, our vision and mission, what we believe, and the office of the Head Pastor.",
};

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
    { id: "vision", label: "Vision & Mission" },
    { id: "beliefs", label: "What We Believe" },
    { id: "pastor", label: "Head Pastor" },
  ];

  return (
    <>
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
          <div className="rounded-2xl border border-white/12 bg-white/[0.04] px-6 py-5 text-center">
            <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-gold-soft">
              Our motto
            </p>
            <p className="mt-2 font-display text-2xl text-white">{CHURCH.motto}</p>
          </div>
        }
      />

      <nav aria-label="On this page" className="sticky top-[var(--header-h)] z-20 border-b border-line bg-parchment/95 backdrop-blur">
        <div className="container-page flex gap-1 overflow-x-auto py-3">
          {sections.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="shrink-0 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium text-stone transition-colors hover:bg-white hover:text-ink"
            >
              {section.label}
            </a>
          ))}
        </div>
      </nav>

      <div className="container-page grid gap-12 py-16 lg:grid-cols-[1fr_300px]">
        <div className="max-w-3xl space-y-16">
          <section id="about" className="scroll-mt-32">
            <SectionHeading eyebrow="The Church" title={about?.title ?? "About the Church"} />
            <div className="mt-6">
              {about ? (
                <Blocks blocks={about.body} />
              ) : (
                <p className="text-stone">This page is being prepared by the content team.</p>
              )}
            </div>
          </section>

          <section id="vision" className="scroll-mt-32">
            <div className="flex flex-wrap items-center gap-3">
              <SectionHeading eyebrow="Direction" title={vision?.title ?? "Vision & Mission"} />
            </div>
            {vision && vision.contentStatus === "placeholder" && (
              <div className="mt-5">
                <AwaitingConfirmation
                  subject={PENDING_VERIFICATION.beliefs.subject}
                  needs={PENDING_VERIFICATION.beliefs.needs}
                />
              </div>
            )}
            <div className="mt-6">
              {vision && <Blocks blocks={vision.body} />}
            </div>
          </section>

          <section id="beliefs" className="scroll-mt-32">
            <SectionHeading eyebrow="Doctrine" title={beliefs?.title ?? "What We Believe"} />
            <p className="mt-4 text-[14px] leading-relaxed text-stone">
              We hold the historic Christian faith. Where the church has not yet supplied its own
              statement of faith, we teach from a published, public Christian document rather than
              inventing doctrine.
            </p>
            <div className="mt-6">{beliefs && <Blocks blocks={beliefs.body} />}</div>
          </section>

          <section id="pastor" className="scroll-mt-32">
            <SectionHeading eyebrow="Leadership" title="The Head Pastor" />
            <div className="mt-6 overflow-hidden rounded-2xl border border-line bg-white">
              <div className="bg-ink px-7 py-9 text-center">
                <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-gold-soft">
                  Head Pastor &middot; Super Admin
                </p>
                <p className="mt-3 font-display text-2xl text-white">{CHURCH.headPastor.name}</p>
                <p className="mt-2 text-[11px] uppercase tracking-[0.22em] text-white/40">
                  {CHURCH.motto}
                </p>
              </div>
              <div className="p-7">
                {pastor && <Blocks blocks={pastor.body} />}
                <div className="mt-6">
                  <AwaitingConfirmation
                    subject={PENDING_VERIFICATION.pastorProfile.subject}
                    needs={PENDING_VERIFICATION.pastorProfile.needs}
                  />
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
                  <dt className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-stone/70">
                    {label}
                  </dt>
                  <dd className="mt-0.5 text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="card p-5">
            <p className="eyebrow">Awaiting confirmation</p>
            <p className="mt-2 text-[12px] leading-relaxed text-stone">
              We publish nothing we cannot verify. These items are with the church for approval:
            </p>
            <ul className="mt-3 space-y-2">
              {Object.values(PENDING_VERIFICATION)
                .slice(0, 5)
                .map((item) => (
                  <li key={item.subject} className="flex items-start gap-2 text-[12px] text-stone">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-500" />
                    {item.subject}
                  </li>
                ))}
            </ul>
          </div>

          <div className="rounded-2xl border border-line bg-white p-5">
            <Badge tone="ink">Next step</Badge>
            <p className="mt-3 font-display text-lg text-ink">Come and see.</p>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-stone">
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
