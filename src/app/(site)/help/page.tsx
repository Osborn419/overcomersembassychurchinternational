import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { ButtonLink, Notice } from "@/components/ui";
import { WhatsAppButton } from "@/components/site/whatsapp-button";
import { CHURCH, GIVING_ACCOUNTS, GIVING_SAFETY, WEEKLY_SERVICES, formatServiceRange } from "@/lib/church";
import {
  HELP_AREAS,
  SITE_TOUR_VIDEO,
  formatVideoDuration,
  type HelpTutorial,
} from "@/lib/help";

export const metadata: Metadata = publicPageMetadata({
  title: "Help & Tutorials",
  description:
    "Step-by-step guides for visitors, members and authorised administrators of the Overcomers Embassy Church International website.",
  path: "/help",
});

export const revalidate = 3600;

/** The three audiences, in the order they should be offered to a reader. */
const AREA_CARDS = [
  {
    audience: "visitors",
    label: "Visitors",
    blurb: "Anything you can do without an account: service times, directions, programmes, sermons and giving.",
  },
  {
    audience: "members",
    label: "Members",
    blurb: "Registering, signing in, the portal, teachings, quizzes, results and announcements.",
  },
  {
    audience: "administrators",
    label: "Administrators",
    blurb: "For authorised staff: the dashboard, events, media, sermons, members and announcements.",
  },
] as const;

function VideoSlot({ tutorial }: { tutorial: HelpTutorial }) {
  if (tutorial.video.status === "recorded") {
    return null; // rendered only once a recording has passed validation elsewhere
  }

  return (
    <div className="mt-5 rounded-xl border border-dashed border-rule bg-subtle/60 p-4">
      <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-muted">
        Tutorial video
      </p>
      <p className="mt-1.5 text-[13px] leading-relaxed text-fg-soft">
        Planned: <span className="text-fg">{tutorial.video.plannedTitle}</span>
      </p>
      <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{tutorial.video.reason}</p>
    </div>
  );
}

function ScreenshotSlot({ tutorial }: { tutorial: HelpTutorial }) {
  if (!tutorial.screenshot) return null;
  return (
    <p className="mt-4 text-[12px] leading-relaxed text-muted">
      <span className="font-semibold text-fg-soft">Screenshot to follow:</span>{" "}
      {tutorial.screenshot.subject}. It will be added when the church supplies the image; no
      placeholder picture stands in for it.
    </p>
  );
}

function Tutorial({ tutorial, index }: { tutorial: HelpTutorial; index: number }) {
  return (
    <article
      id={tutorial.id}
      className="card scroll-mt-24 p-6 sm:p-7"
      aria-labelledby={`${tutorial.id}-title`}
    >
      <div className="flex items-start gap-3">
        <span aria-hidden className="mt-0.5 font-display text-lg text-[color:var(--t-accent)]">
          {String(index + 1).padStart(2, "0")}
        </span>
        <div>
          <h3 id={`${tutorial.id}-title`} className="font-display text-lg leading-snug text-fg">
            {tutorial.title}
          </h3>
          <p className="mt-1 text-[13.5px] leading-relaxed text-muted">{tutorial.summary}</p>
        </div>
      </div>

      <ol className="mt-5 space-y-3">
        {tutorial.steps.map((step, stepIndex) => (
          <li key={stepIndex} className="flex gap-3 text-[13.5px] leading-relaxed text-fg-soft">
            <span
              aria-hidden
              className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-rule bg-subtle text-[11px] font-semibold text-muted"
            >
              {stepIndex + 1}
            </span>
            <span>
              {step.text}
              {step.href && (
                <>
                  {" "}
                  <Link href={step.href} className="link-underline text-[color:var(--t-accent)]">
                    Open it
                  </Link>
                </>
              )}
            </span>
          </li>
        ))}
      </ol>

      <ScreenshotSlot tutorial={tutorial} />
      <VideoSlot tutorial={tutorial} />

      <p className="mt-5 border-t border-rule pt-4 text-[12.5px] leading-relaxed text-muted">
        <span className="font-semibold text-fg-soft">If this does not work:</span> {tutorial.ifStuck}
      </p>
    </article>
  );
}

export default function HelpPage() {
  return (
    <>
      <Breadcrumbs trail={[{ name: "Help & Tutorials", path: "/help" }]} />

      <PageHero
        eyebrow="Help & Tutorials"
        title="Learn your way around."
        intro="Short, written guides for everything this website does — for visitors, for members and for the administrators the church has authorised. Every tutorial works without a video."
      />

      <div className="container-page py-14">
        <nav aria-label="Choose your guide" className="grid gap-4 sm:grid-cols-3">
          {AREA_CARDS.map((card) => (
            <a
              key={card.audience}
              href={`#${card.audience}`}
              className="card group p-5 transition-colors hover:border-[color:var(--t-accent)]/50"
            >
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-accent)]">
                {card.label}
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-muted">{card.blurb}</p>
              <span className="mt-3 inline-block text-[12.5px] font-semibold text-fg group-hover:text-[color:var(--t-accent)]">
                Jump to the {card.label.toLowerCase()}&apos; guide
              </span>
            </a>
          ))}
        </nav>

        <div className="mt-10 grid gap-4 rounded-2xl border border-rule bg-subtle p-5 sm:grid-cols-2">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-accent)]">
              Weekly gatherings
            </p>
            <ul className="mt-2 space-y-1.5 text-[13px] text-fg-soft">
              {WEEKLY_SERVICES.map((service) => (
                <li key={service.key}>
                  <span className="font-semibold text-fg">{service.name}</span>{" "}
                  <span className="text-muted">
                    {formatServiceRange(service.start, service.end)} ({service.timezone.replace("_", " ")})
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-accent)]">
              Need a person?
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-muted">
              Email{" "}
              <a className="link-underline text-fg" href={`mailto:${CHURCH.contact.email}`}>
                {CHURCH.contact.email}
              </a>{" "}
              or call{" "}
              <a className="link-underline text-fg" href={`tel:${CHURCH.contact.phoneDial}`}>
                {CHURCH.contact.phone}
              </a>
              . The Help Centre explains the website; the church office answers everything else.
            </p>
          </div>
        </div>

        {/* ------------------------------------------- official video tutorial */}
        <section id="video-tutorial" aria-labelledby="video-tutorial-title" className="mt-14 scroll-mt-20">
          <div className="rounded-[22px] border border-rule bg-surface p-5 sm:p-7">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow text-[color:var(--t-accent)]">Official Website Video Tutorial</p>
                <h2 id="video-tutorial-title" className="mt-2 font-display text-2xl text-fg">
                  Watch the tour of this website
                </h2>
                <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
                  {SITE_TOUR_VIDEO.summary}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-[11.5px] text-muted">
                <span className="chip">{formatVideoDuration(SITE_TOUR_VIDEO.durationSeconds)}</span>
                <span className="chip">1080p · 16:9</span>
                <span className="chip">{SITE_TOUR_VIDEO.language}</span>
                <span className="chip">English captions</span>
              </div>
            </div>

            <div className="mt-5 overflow-hidden rounded-[16px] border border-rule bg-black">
              {/*
                A real file in this repository, with a real poster and real
                captions. If the file is ever missing, the tests fail — the page
                never ships a player with nothing behind it.
              */}
              <video
                controls
                preload="metadata"
                playsInline
                poster={SITE_TOUR_VIDEO.poster}
                width={SITE_TOUR_VIDEO.width}
                height={SITE_TOUR_VIDEO.height}
                className="block h-auto w-full"
                aria-label="Video tutorial: how to use the Overcomers Embassy Church International website, with English narration and captions."
              >
                <source src={SITE_TOUR_VIDEO.src} type="video/mp4" />
                <track
                  kind="captions"
                  src={SITE_TOUR_VIDEO.captions}
                  srcLang="en"
                  label="English"
                  default
                />
                Your browser cannot play this video.{" "}
                <a href={SITE_TOUR_VIDEO.src}>Download it instead</a>.
              </video>
            </div>

            <div className="mt-4 grid gap-5 sm:grid-cols-[1.1fr_1fr]">
              <div>
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-muted">
                  Chapters
                </p>
                <ol className="mt-2 grid gap-1 sm:grid-cols-2">
                  {SITE_TOUR_VIDEO.chapters.map((chapter) => (
                    <li key={chapter.n}>
                      <a
                        href={`${SITE_TOUR_VIDEO.src}#t=${chapter.start}`}
                        className="link-underline text-[12.5px] text-fg-soft"
                      >
                        {chapter.n}. {chapter.title}
                      </a>
                    </li>
                  ))}
                </ol>
              </div>
              <div className="text-[12px] leading-relaxed text-muted">
                <p>
                  Recorded {SITE_TOUR_VIDEO.recordedOn} from the site itself — every screen in the
                  video is a real page, and where a feature is not available the narration says so.
                </p>
                <p className="mt-2">
                  <a href={SITE_TOUR_VIDEO.src} download className="link-underline text-fg-soft">
                    Download the video (MP4)
                  </a>{" "}
                  ·{" "}
                  <a href={SITE_TOUR_VIDEO.captionsSrt} download className="link-underline text-fg-soft">
                    Captions (SRT)
                  </a>
                </p>
              </div>
            </div>
          </div>
        </section>

        {HELP_AREAS.map((area) => (
          <section key={area.audience} id={area.audience} className="mt-16 scroll-mt-20">
            <div className="max-w-2xl">
              <p className="eyebrow">{area.whoFor}</p>
              <h2 className="mt-2 font-display text-2xl text-fg sm:text-3xl">{area.title}</h2>
            </div>

            {area.boundary && (
              <div className="mt-5">
                <Notice tone="warning" title="What this guide deliberately leaves out">
                  {area.boundary}
                </Notice>
              </div>
            )}

            {area.audience === "visitors" && (
              <div className="mt-6 rounded-2xl border border-rule bg-surface p-5">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-accent)]">
                  The two approved giving accounts
                </p>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {GIVING_ACCOUNTS.map((account) => (
                    <li key={account.number} className="rounded-xl border border-rule bg-subtle p-3">
                      <p className="text-[12px] text-muted">{account.network}</p>
                      <p className="font-display text-lg text-fg">{account.number}</p>
                      <p className="text-[12px] text-fg-soft">{account.registeredName}</p>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[12.5px] leading-relaxed text-muted">{GIVING_SAFETY.headline}: {GIVING_SAFETY.body}</p>
              </div>
            )}

            <div className="mt-6 grid gap-5 lg:grid-cols-2">
              {area.tutorials.map((tutorial, index) => (
                <Tutorial key={tutorial.id} tutorial={tutorial} index={index} />
              ))}
            </div>
          </section>
        ))}

        <section id="assistant" aria-labelledby="assistant-heading" className="mt-16 rounded-2xl border border-rule bg-surface p-6 sm:p-8">
          <p className="eyebrow text-[color:var(--t-accent)]">Automated assistant</p>
          <h2 id="assistant-heading" className="mt-2 font-display text-xl text-fg">
            The OECI AI Church Assistant
          </h2>
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
            The gold button in the bottom-right corner of every public page opens the OECI AI Church Assistant.
            It answers questions about the church&rsquo;s service times, the location, confirmed programmes, the two
            giving accounts, the Teaching Academy, member sign-in and these guides — and it answers only from what
            the church has published on this site. It links to the page that carries the detail.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-rule bg-subtle p-4">
              <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[color:var(--t-accent)]">It will</p>
              <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-muted">
                <li>Quote the published service times, Plus Code and giving accounts exactly.</li>
                <li>Say when the church has not supplied something — a written biography, a branch address — instead of guessing.</li>
                <li>Point you to the church office whenever a person should answer.</li>
              </ul>
            </div>
            <div className="rounded-xl border border-rule bg-subtle p-4">
              <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[color:var(--t-accent)]">It will not</p>
              <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-muted">
                <li>Ask for a password, a mobile-money PIN, a one-time code or a card number.</li>
                <li>Show member records, prayer requests, administrator details or database information.</li>
                <li>Take a payment, register anyone, or claim an action it did not perform.</li>
              </ul>
            </div>
          </div>
          <p className="mt-4 max-w-2xl text-[12.5px] leading-relaxed text-muted">
            The assistant is a helper, never the authority. If it cannot answer, or its service is unavailable, it
            says so and hands you the church office rather than inventing a reply. The step-by-step guide is above
            under <a href="#use-the-assistant" className="link-underline">How to use the OECI AI Church Assistant</a>.
          </p>
        </section>

        <section className="mt-16 rounded-2xl border border-rule bg-subtle p-6 sm:p-8">
          <h2 className="font-display text-xl text-fg">Still stuck?</h2>
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
            If a guide does not solve it, contact the church office rather than guessing — especially
            with account access or giving. Never send a password, a mobile-money PIN or a one-time
            code to anyone, including someone who says they are from the church.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <ButtonLink href="/contact" variant="ink" size="sm">
              Contact the church office
            </ButtonLink>
            <ButtonLink href={`tel:${CHURCH.contact.phoneDial}`} variant="outline" size="sm">
              Call {CHURCH.contact.phone}
            </ButtonLink>
            <WhatsAppButton size="sm" label="Message on WhatsApp" showNumber={false} />
          </div>
        </section>
      </div>
    </>
  );
}
