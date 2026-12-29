import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { ContactForm } from "@/components/forms/contact-form";
import { WhatsAppButton } from "@/components/site/whatsapp-button";
import { ButtonLink } from "@/components/ui";
import { CHURCH } from "@/lib/church";
import { SUNDAY_VENUE_FULL } from "@/lib/confirmed-programmes";

export const metadata: Metadata = publicPageMetadata({
  title: "Contact",
  description:
    "Reach the church office of Overcomers Embassy Church International — for enquiries, visits and pastoral care.",
  path: "/contact",
});

export const dynamic = "force-dynamic";

export default function ContactPage() {
  return (
    <>
      <Breadcrumbs trail={[{ name: "Contact", path: "/contact" }]} />

      <PageHero
        eyebrow="Get in touch"
        title="We would love to hear from you."
        intro="Use the form below for general enquiries, or contact the church office by phone, email or WhatsApp."
      />

      <div className="container-page grid gap-10 py-16 lg:grid-cols-[1fr_360px]">
        <div className="card p-6 sm:p-8">
          <h2 className="font-display text-xl text-fg">Send a message</h2>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
            For prayer, see the{" "}
            <a href="/prayer" className="link-underline text-gold-deep">
              prayer request
            </a>{" "}
            page. If you need to share sensitive details, call the church office instead of using an online form.
          </p>
          <div className="mt-6">
            <ContactForm startedAt={Date.now()} />
          </div>
        </div>

        <aside className="space-y-5">
          <div className="rounded-2xl border border-[#25D366]/45 bg-[#25D366]/[0.07] p-6">
            <div className="flex items-center gap-2">
              <span aria-hidden className="flex h-2 w-2 rounded-full bg-[#25D366]" />
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-muted">
                Fastest reply
              </p>
            </div>
            <h2 className="mt-2 font-display text-lg text-fg">WhatsApp the church office</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
              Message <span className="font-semibold text-fg">{CHURCH.contact.whatsapp}</span> on
              WhatsApp. It is the church&apos;s own line, answered by the office — not a call
              centre, and not a second number.
            </p>
            <WhatsAppButton className="mt-4 w-full" showNumber={false} label="Open WhatsApp chat" />
            <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
              Opening WhatsApp is optional. The same line answers a normal call on{" "}
              <a href={`tel:${CHURCH.contact.phoneDial}`} className="link-underline text-fg-soft">
                {CHURCH.contact.phone}
              </a>
              .
            </p>
          </div>

          <div className="card p-6">
            <h2 className="font-display text-lg text-fg">Church office</h2>
            <dl className="mt-4 space-y-4 text-[13px]">
              <div>
                <dt className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  Head Pastor
                </dt>
                <dd className="mt-0.5 text-fg">{CHURCH.headPastor.name}</dd>
              </div>
              <div>
                <dt className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  Email
                </dt>
                <dd className="mt-0.5">
                  <a className="link-underline break-all text-fg" href={`mailto:${CHURCH.contact.email}`}>
                    {CHURCH.contact.email}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  Telephone
                </dt>
                <dd className="mt-0.5">
                  <a className="link-underline text-fg" href={`tel:${CHURCH.contact.phoneDial}`}>
                    {CHURCH.contact.phone}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  WhatsApp
                </dt>
                <dd className="mt-0.5">
                  <a
                    className="link-underline text-fg"
                    href={CHURCH.contact.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {CHURCH.contact.whatsapp}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                  Location
                </dt>
                <dd className="mt-0.5 text-fg">{SUNDAY_VENUE_FULL}</dd>
              </div>
              {CHURCH.contact.postalAddress.trim() && (
                <div>
                  <dt className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
                    Postal address
                  </dt>
                  <dd className="mt-0.5 text-fg">{CHURCH.contact.postalAddress}</dd>
                </div>
              )}
            </dl>
          </div>
          <p className="text-[12.5px] leading-relaxed text-muted">
            The email, telephone and WhatsApp number above are the church&apos;s official contact
            details. Step-by-step instructions for the site, the portal and the giving page are in
            the{" "}
            <Link href="/help" className="link-underline text-gold-deep">
              Help &amp; Tutorial Centre
            </Link>
            .
          </p>

          <div className="rounded-2xl border border-rule bg-surface p-6">
            <h2 className="font-display text-lg text-fg">Prayer</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
              Send a request for prayer, or call the church office to ask to speak to the pastoral team.
            </p>
            <ButtonLink href="/prayer" variant="ink" size="sm" className="mt-4 w-full">
              Submit a prayer request
            </ButtonLink>
          </div>

          <div className="rounded-2xl border border-rule bg-surface p-6">
            <h2 className="font-display text-lg text-fg">Media enquiries</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
              For interviews, press or use of church media, please state &ldquo;Media&rdquo; in the
              subject line so the message is routed to the Media Administrator.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
