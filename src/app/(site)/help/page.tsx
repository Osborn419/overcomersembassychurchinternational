import type { Metadata } from "next";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { ButtonLink, Notice } from "@/components/ui";
import { CHURCH, GIVING_ACCOUNTS, GIVING_SAFETY, WEEKLY_SERVICES, formatServiceRange } from "@/lib/church";
import { HELP_AREAS, type HelpTutorial } from "@/lib/help";

export const metadata: Metadata = {
  title: "Help & Tutorials",
  description:
    "Step-by-step guides for visitors, members and authorised administrators of the Overcomers Embassy Church International website.",
  alternates: { canonical: "/help" },
};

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

        <section aria-labelledby="assistant" className="mt-16 rounded-2xl border border-rule bg-surface p-6 sm:p-8">
          <p className="eyebrow text-[color:var(--t-accent)]">Automated assistant</p>
          <h2 id="assistant" className="mt-2 font-display text-xl text-fg">
            No assistant is available — talk to a person
          </h2>
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">
            This site does not run an AI assistant. If one is added later it will be limited to the
            information already published on these pages — the service times, the location, the two
            giving accounts and the guides above — and it will say plainly when it cannot answer
            rather than guess. Until then, the church office is the channel: it can answer questions
            about doctrine, pastoral matters and giving that no automated answer should attempt.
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
          </div>
        </section>
      </div>
    </>
  );
}
