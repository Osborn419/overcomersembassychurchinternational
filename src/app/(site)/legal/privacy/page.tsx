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
        intro="This notice explains what the website collects, how it is used and how to contact the church about your information."
      />

      <div className="container-page max-w-3xl py-16">
        <div className="prose-sacred">
          <h2>What we collect</h2>
          <ul>
            <li>Account details: your name, email address, and optionally your phone number, city and country.</li>
            <li>Learning activity: teachings you open, quiz attempts, answers and scores.</li>
            <li>Participation: event registrations, prayer requests and messages you send to the church.</li>
            <li>Technical: session records, device information and, where collected, a hash of your IP address for security and abuse prevention.</li>
          </ul>

          <h2>Payments and use of personal information</h2>
          <ul>
            <li>We never store card numbers, mobile-money PINs or bank credentials on this platform.</li>
            <li>We never sell or rent your personal information.</li>
          </ul>

          <h2>Leaderboard visibility</h2>
          <p>
            The monthly ranking is in the signed-in members&rsquo; portal. The public website does
            not display member names or scores. In your profile you can choose whether other signed-in
            members see your display name in the ranking. Otherwise they see an unnamed entry.
          </p>

          <h2>Prayer requests</h2>
          <p>
            The website does not display prayer requests on public pages. If you submit a request
            while signed in, you can view it in your portal. In the staff area, users with pastoral
            access can view requests addressed to the pastoral team. Requests marked &ldquo;Especially
            private&rdquo; appear only for the protected Head Pastor account in that staff area.
          </p>
          <p>
            A prayer request is not a public testimony. The separate testimony process requires
            explicit consent and church approval before publication.
          </p>

          <h2>Security</h2>
          <ul>
            <li>The website stores password hashes rather than passwords.</li>
            <li>Your session cookie is restricted to HTTP requests; the database stores a hash of the session token.</li>
            <li>The staff interface uses role-based access and records administrative actions in an activity log.</li>
          </ul>
          <p>
            These controls govern access through the website. For sensitive matters, please call{" "}
            <a href={`tel:${CHURCH.contact.phoneDial}`}>{CHURCH.contact.phone}</a> and ask to speak
            with the pastoral team rather than sharing details online.
          </p>

          <section id="ai-assistant" className="scroll-mt-24">
            <h2>AI Church Assistant</h2>
            <p>
              When the OECI AI Church Assistant is enabled and you choose to use it, the text of
              your question and a short portion of the recent conversation are sent to the AI
              provider configured by the church so it can generate a reply. The planned provider
              for OECI is Cloudflare Workers AI. The assistant uses approved public OECI information
              as context. It does not need your member profile and is not connected to private
              member, visitor, giving, attendance, prayer-request, contact-inbox or administrator
              records.
            </p>
            <p>
              The conversation is held temporarily in the page while it is open. The assistant
              does not save the conversation to your member profile or browser local storage. If
              the provider changes, this notice must be updated. The AI provider processes the
              request to provide the response; see{" "}
              <a href="https://developers.cloudflare.com/workers-ai/platform/data-usage/" target="_blank" rel="noopener noreferrer">
                Cloudflare Workers AI data usage
              </a>{" "}
              for the provider's current data-handling explanation.
            </p>
            <p>
              Do not enter names, personal phone numbers or email addresses, home or school details,
              dates of birth, payment details, passwords, PINs, one-time codes, private prayer or
              pastoral matters, health information, or anyone else's personal information. The
              assistant is automated, may make mistakes, and is not a private pastoral, counselling
              or emergency service. Younger visitors should speak with a parent, guardian or trusted
              adult about personal matters. For personal support, contact the church office directly.
            </p>
            <p>
              The assistant checks for some obvious personal details and may stop a message before
              it is sent to the AI provider. Automated checks cannot detect every kind of personal
              information, so do not rely on those checks to protect information you choose to type.
            </p>
          </section>

          <h2>Your rights</h2>
          <p>
            You may ask to see, correct or delete your personal information, or withdraw consent for
            display of your name in the member ranking. Contact the church office at{" "}
            <a href={`mailto:${CHURCH.contact.email}`}>{CHURCH.contact.email}</a>.
          </p>

          <h2>Retention</h2>
          <p>
            Account, learning and security records may be kept for administration, reporting and
            security. Contact the church office to ask how long a particular record is kept.
          </p>
        </div>
      </div>
    </>
  );
}
