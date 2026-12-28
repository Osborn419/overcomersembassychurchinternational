import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";

export const metadata: Metadata = publicPageMetadata({
  title: "Terms of Use",
  description: "The terms that govern use of the Overcomers Embassy Church International platform.",
  path: "/legal/terms",
});

export default function TermsPage() {
  return (
    <>
      <Breadcrumbs trail={[{ name: "Terms of Use", path: "/legal/terms" }]} />

      <PageHero
        eyebrow="Legal"
        title="Terms of use."
        intro="A few clear commitments between the church and everyone who uses this platform."
      />

      <div className="container-page max-w-3xl py-16">
        <div className="prose-sacred">
          {/*
            No editorial banner here. An earlier version opened with a notice
            calling these working platform documents and asking for legal review
            before launch; that is an internal note about the drafting process, not
            something a visitor should read. The reminder to have the terms
            reviewed lives in docs/CONTENT-CHECKLIST.md.
          */}
          <h2>Your account</h2>
          <ul>
            <li>Keep your password private. You are responsible for activity under your account.</li>
            <li>Give accurate details; you may update them at any time in your portal.</li>
            <li>One account per person. Administrators may suspend accounts that are misused.</li>
          </ul>

          <h2>Learning and recognition</h2>
          <ul>
            <li>Quiz scores are calculated by the server. Attempts are recorded and cannot be altered by the browser.</li>
            <li>Attempt limits and time limits are set per quiz by the Quiz Administrator.</li>
            <li>The monthly leaderboard in the members’ portal measures participation in learning; it is not a statement about anyone's spiritual standing.</li>
            <li>The Head Pastor reviews winners before the church issues member recognition.</li>
          </ul>

          <h2>Content</h2>
          <p>
            Teachings, sermons, logos and media belong to the church. You may share links freely, but
            please request permission before republishing or repurposing church material.
          </p>

          <h2>Acceptable use</h2>
          <ul>
            <li>Do not attempt to access data that is not yours.</li>
            <li>Do not use the platform to harass, defraud or impersonate anyone.</li>
            <li>Report security concerns to the church office promptly.</li>
          </ul>

          <h2>Changes</h2>
          <p>
            These terms may be updated as the platform develops. Material changes will be announced
            in the members' portal.
          </p>
        </div>
      </div>
    </>
  );
}
