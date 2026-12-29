import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { ButtonLink } from "@/components/ui";

export const metadata: Metadata = publicPageMetadata({
  title: "Monthly Learning Recognition",
  description: "How Overcomers Embassy Church International recognises learning through the Teaching Academy.",
  path: "/leaderboard",
  robots: { index: false, follow: true },
});

// No leaderboard, cycle announcement or score is read on the public route.
// Portal display preference and an approved cycle do not establish consent to
// publish a person's results on the open web.
export default function PublicLeaderboardPage() {
  return (
    <>
      <Breadcrumbs trail={[{ name: "Monthly Recognition", path: "/leaderboard" }]} />
      <PageHero
        eyebrow="Recognition"
        title="Monthly learning recognition."
        intro="We celebrate participation in the Teaching Academy, not anyone’s spiritual standing."
      />
      <div className="container-page max-w-3xl py-16">
        <section className="card p-6">
          <h2 className="font-display text-lg text-fg">Member rankings are in the portal</h2>
          <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
            Member names and scores are not shown on this public page. Sign in to view the
            monthly ranking and your own learning progress.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <ButtonLink href="/portal/leaderboard">Open member rankings</ButtonLink>
            <ButtonLink href="/academy" variant="outline">Explore the Academy</ButtonLink>
          </div>
        </section>
      </div>
    </>
  );
}
