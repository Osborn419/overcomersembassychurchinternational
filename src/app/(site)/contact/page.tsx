import type { Metadata } from "next";
import { PageHero } from "@/components/site/page-hero";
import { ContactForm } from "@/components/forms/contact-form";
import { AwaitingConfirmation, ButtonLink } from "@/components/ui";
import { CHURCH, PENDING_VERIFICATION } from "@/lib/church";

export const metadata: Metadata = {
  title: "Contact",
  description:
    "Reach the church office of Overcomers Embassy Church International — for enquiries, visits and pastoral care.",
};

export const dynamic = "force-dynamic";

export default function ContactPage() {
  return (
    <>
      <PageHero
        eyebrow="Get in touch"
        title="We would love to hear from you."
        intro="Send a message to the church office using the form below. It reaches the church office only — never a public wall."
      />

      <div className="container-page grid gap-10 py-16 lg:grid-cols-[1fr_360px]">
        <div className="card p-6 sm:p-8">
          <h2 className="font-display text-xl text-ink">Send a message</h2>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-stone">
            For prayer requests, please use the dedicated{" "}
            <a href="/prayer" className="link-underline text-gold-deep">
              prayer request
            </a>{" "}
            form so it reaches the pastoral team privately.
          </p>
          <div className="mt-6">
            <ContactForm />
          </div>
        </div>

        <aside className="space-y-5">
          <div className="card p-6">
            <h2 className="font-display text-lg text-ink">Church office</h2>
            <ul className="mt-4 space-y-4 text-[13px]">
              {[
                ["Head Pastor", CHURCH.headPastor.name],
                ["Email", CHURCH.contact.email || null],
                ["Phone", CHURCH.contact.phone || null],
                ["WhatsApp", CHURCH.contact.whatsapp || null],
                ["Postal address", CHURCH.contact.postalAddress || null],
              ].map(([label, value]) => (
                <li key={label as string}>
                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-stone/60">
                    {label}
                  </p>
                  <p className={`mt-0.5 ${value ? "text-ink" : "text-stone/50"}`}>
                    {value ?? "Awaiting confirmation"}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          <AwaitingConfirmation
            subject={PENDING_VERIFICATION.contact.subject}
            needs={PENDING_VERIFICATION.contact.needs}
          />

          <div className="rounded-2xl border border-line bg-white p-6">
            <h2 className="font-display text-lg text-ink">Prayer</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-stone">
              Prayer requests are read by the pastoral team only. Nothing is published without
              explicit consent.
            </p>
            <ButtonLink href="/prayer" variant="ink" size="sm" className="mt-4 w-full">
              Submit a prayer request
            </ButtonLink>
          </div>

          <div className="rounded-2xl border border-line bg-white p-6">
            <h2 className="font-display text-lg text-ink">Media enquiries</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-stone">
              For interviews, press or use of church media, please state &ldquo;Media&rdquo; in the
              subject line so the message is routed to the Media Administrator.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
