import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { CHURCH } from "@/lib/church";

export const metadata: Metadata = publicPageMetadata({
  title: "Privacy & Consent",
  description:
    "How Overcomers Embassy Church International collects, uses and protects your personal information.",
  path: "/legal/privacy",
});

export default function PrivacyPage() {
  return (
    <>
      <Breadcrumbs trail={[{ name: "Privacy & Consent", path: "/legal/privacy" }]} />

      <PageHero
        eyebrow="Legal"
        title="Privacy & consent."
        intro="We collect the minimum needed to serve you, we never sell your data, and we never publish your information without your consent."
      />

      <div className="container-page max-w-3xl py-16">
        <div className="prose-sacred">
          <p className="not-prose rounded-xl border border-warn-bd bg-warn-bg px-4 py-3 text-[12.5px] leading-relaxed text-warn-fg">
            <strong>About this notice.</strong> This is a working platform document describing how
            this website handles personal information. It should receive appropriate legal review
            before the website is launched publicly.
          </p>

          <h2>What we collect</h2>
          <ul>
            <li>Account details: your name, email address, and optionally your phone number, city and country.</li>
            <li>Learning activity: teachings you open, quiz attempts, answers and scores.</li>
            <li>Participation: event registrations, prayer requests and messages you send to the church.</li>
            <li>Technical: a hashed session token and a salted hash of your IP address used only for security and abuse prevention.</li>
          </ul>

          <h2>What we never do</h2>
          <ul>
            <li>We never store card numbers, mobile-money PINs or bank credentials on this platform.</li>
            <li>We never publish your prayer requests.</li>
            <li>We never sell or rent your personal information.</li>
            <li>We never show your name on a public leaderboard unless you have turned that on.</li>
          </ul>

          <h2>Leaderboard visibility</h2>
          <p>
            The monthly leaderboard reflects participation in learning activities — it is not a
            measure of spiritual maturity or worth. By default your name is hidden: you will appear
            as &ldquo;A member of the Embassy&rdquo;. You can turn on your name (and choose a
            shorter display name) in your portal at any time, and turn it off again just as easily.
          </p>

          <h2>Prayer requests</h2>
          <p>
            Prayer requests are confidential. They are readable only by the pastoral team (or, for
            the most private setting, a senior pastoral leader). Requests are stored with the
            audience you choose. Publishing a testimony requires your explicit consent, pastoral
            review and a further approval step — it is never automatic.
          </p>

          <h2>Security</h2>
          <ul>
            <li>Passwords are hashed with a memory-hard algorithm; the church never sees them.</li>
            <li>Sessions are stored as hashed tokens in httpOnly cookies.</li>
            <li>Administrative actions are recorded in an immutable activity log.</li>
            <li>Access to member data is role-based and limited to authorised workers.</li>
          </ul>

          <h2>Your rights</h2>
          <p>
            You may ask to see, correct or delete your personal information, or withdraw consent for
            leaderboard display. Contact the church office at{" "}
            {CHURCH.contact.email || "(no email address has been supplied yet)"} and we will
            respond.
          </p>

          <h2>Retention</h2>
          <p>
            Account and learning records are kept while your account is active and for a reasonable
            period afterwards for reporting and pastoral continuity. Security logs are retained for a
            limited period and are reviewed only for security incidents.
          </p>
        </div>
      </div>
    </>
  );
}
