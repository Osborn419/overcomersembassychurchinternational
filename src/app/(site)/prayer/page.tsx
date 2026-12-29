import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { PrayerForm } from "@/components/forms/prayer-form";
import { getActor } from "@/lib/auth/session";

export const metadata: Metadata = publicPageMetadata({
  title: "Prayer Request",
  description:
    "Ask the pastoral team at Overcomers Embassy Church International to pray with you.",
  path: "/prayer",
  robots: { index: false, follow: true },
});

export const dynamic = "force-dynamic";

export default async function PrayerPage() {
  const actor = await getActor().catch(() => null);

  return (
    <>
      <Breadcrumbs trail={[{ name: "Prayer Request", path: "/prayer" }]} />
      <PageHero
        eyebrow="Pastoral care"
        title="Let us pray with you."
        intro="Nothing is too small and nothing is too heavy. You can ask the pastoral team to pray with you."
      />

      <div className="container-page grid gap-10 py-16 lg:grid-cols-[1fr_340px]">
        <div className="card p-6 sm:p-8">
          <PrayerForm signedIn={Boolean(actor)} defaultName={actor?.fullName ?? ""} />
        </div>

        <aside className="space-y-5">
          <div className="rounded-2xl border border-rule bg-surface p-6">
            <h2 className="font-display text-lg text-fg">How your request is handled</h2>
            <ul className="mt-4 space-y-3">
              {[
                ["Pastoral access", "In the staff area, requests are available to users with pastoral access. The especially private option limits that view to the protected Head Pastor account."],
                ["Your own requests", "If you submit while signed in, you can review your requests in the members’ portal."],
                ["Separate from testimonies", "Submitting a prayer request does not publish it. Sharing a separate testimony requires consent and church approval."],
                ["Questions about your information", "You can ask the church office about access, correction or deletion."],
              ].map(([title, body]) => (
                <li key={title} className="flex gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
                  <div>
                    <p className="text-[13px] font-semibold text-fg">{title}</p>
                    <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl border border-gold/30 bg-[color-mix(in oklab,var(--color-gold) 8%,var(--t-surface))] p-6">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.18em] text-gold-deep">
              Scripture
            </p>
            <p className="mt-2 font-display text-lg leading-snug text-fg">
              &ldquo;Cast all your anxiety on him because he cares for you.&rdquo;
            </p>
            <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
              1 Peter 5:7
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
