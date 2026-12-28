import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { VisitForm } from "@/components/forms/visit-form";
import { ChurchLocation } from "@/components/site/church-location";
import { getBranches } from "@/lib/content";
import { CHURCH, WEEKLY_SERVICES } from "@/lib/church";
import { WhatsAppButton } from "@/components/site/whatsapp-button";

export const metadata: Metadata = publicPageMetadata({
  title: "Plan Your Visit",
  description:
    "Let us know you are coming to Overcomers Embassy Church International and our welcome team will look after you.",
  path: "/visit",
});

export const dynamic = "force-dynamic";

export default async function VisitPage() {
  const branches = await getBranches();
  const startedAt = Date.now();
  const gatheringNames = Array.from(new Set([
    ...WEEKLY_SERVICES.map((service) => service.name),
    ...branches.flatMap((branch) =>
      branch.services
        .filter((service) => service.startTime && service.endTime)
        .map((service) => service.label),
    ),
  ]));

  return (
    <>
      <Breadcrumbs trail={[{ name: "Plan Your Visit", path: "/visit" }]} />

      <PageHero
        eyebrow="New here?"
        title="You are expected."
        intro="Tell us a little about your visit and a member of our welcome team will meet you, show you where to sit, and answer every question. There is no pressure and no spotlight."
      />

      <div className="container-page grid gap-10 py-16 lg:grid-cols-[1.1fr_1fr]">
        <div className="card p-6 sm:p-8">
          <h2 className="font-display text-xl text-fg">Plan your visit</h2>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
            Takes less than a minute. We only ask for what we genuinely need.
          </p>
          <div className="mt-6">
            <VisitForm
              branches={branches.map((branch) => ({ value: branch.id, label: branch.name }))}
              gatherings={gatheringNames.map((name) => ({ value: name, label: name }))}
              startedAt={startedAt}
            />
          </div>
        </div>

        <aside className="space-y-5">
          {/* Where to come — the first thing a visitor needs, so it leads. */}
          <ChurchLocation />

          <div className="rounded-2xl border border-rule bg-surface p-6">
            <h2 className="font-display text-lg text-fg">What happens when you arrive</h2>
            <ol className="mt-4 space-y-4">
              {[
                ["A warm welcome", "Someone from the welcome team greets you at the entrance by name if you have told us you are coming."],
                ["Worship together", "We sing, pray and give room for the presence of God."],
                ["The Word", "A clear, practical message from Scripture — usually with notes you can take away."],
                ["Prayer and care", "The pastoral team is available at the close. You will never be put on the spot."],
              ].map(([title, body], index) => (
                <li key={title} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-subtle text-[11px] font-bold text-gold-deep">
                    {index + 1}
                  </span>
                  <div>
                    <p className="text-[13.5px] font-semibold text-fg">{title}</p>
                    <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="rounded-2xl border border-rule bg-subtle p-6">
            <h2 className="font-display text-lg text-fg">Questions before you come?</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
              The <Link href="/contact" className="link-underline text-gold-deep">contact page</Link>{" "}
              reaches the church office directly. If it is urgent, call{" "}
              <a href={`tel:${CHURCH.contact.phoneDial}`} className="link-underline text-gold-deep">
                {CHURCH.contact.phone}
              </a>
              .
            </p>
            <WhatsAppButton className="mt-4 w-full" size="sm" label="Ask on WhatsApp" />
          </div>

        </aside>
      </div>
    </>
  );
}
