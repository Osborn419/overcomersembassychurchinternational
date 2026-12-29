import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { EmptyState } from "@/components/ui";
import { groupByCategory, listPublishedFaqs } from "@/lib/ops/faq";
import { CHURCH } from "@/lib/church";

export const metadata: Metadata = publicPageMetadata({
  title: "Frequently asked questions",
  description: `Answers about visiting, service times, giving and membership at ${CHURCH.name}.`,
  path: "/faq",
});

export const dynamic = "force-dynamic";

/**
 * The public FAQ.
 *
 * Every answer here was written and published by an administrator. The page holds
 * no generated text and no personal data, and the FAQ structured data is built
 * from the same published rows so search engines cannot surface a draft.
 */
export default async function FaqPage() {
  const faqs = await listPublishedFaqs();
  const groups = groupByCategory(faqs);

  const structuredData = faqs.length
    ? {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: faqs.map((faq) => ({
          "@type": "Question",
          name: faq.question,
          acceptedAnswer: { "@type": "Answer", text: faq.answer },
        })),
      }
    : null;

  return (
    <>
      <Breadcrumbs trail={[{ name: "Frequently asked questions", path: "/faq" }]} />

      <PageHero
        eyebrow="Questions"
        title="Answers, kept simple."
        intro="The questions visitors ask most, answered by the church office. If your question is not here, the contact form reaches the office directly."
      />

      <div className="container-page grid gap-10 py-16 lg:grid-cols-[1fr_340px]">
        <div className="space-y-10">
          {groups.length === 0 ? (
            <EmptyState
              title="Ask us anything"
              body="Our most-asked questions are published here as the church office answers them. If you need an answer now, the contact form reaches the office directly and someone will reply."
            />
          ) : (
            groups.map((group) => (
              <section key={group.category}>
                <h2 className="font-display text-xl text-fg">{group.label}</h2>
                <dl className="mt-4 divide-y divide-line border-y border-line">
                  {group.items.map((faq) => (
                    <div key={faq.id} className="py-4">
                      <dt className="text-[13.5px] font-semibold text-fg">{faq.question}</dt>
                      <dd className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed text-muted">
                        {faq.answer}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))
          )}
        </div>

        <aside className="space-y-4">
          <div className="rounded-2xl border border-rule bg-surface p-5">
            <h2 className="text-[13px] font-semibold text-fg">Still unsure?</h2>
            <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
              Send the office a message and a person will reply.
            </p>
            <div className="mt-3 flex flex-col gap-2 text-[12.5px] font-semibold">
              <Link href="/contact" className="text-accent">
                Contact the church →
              </Link>
              <a href={`mailto:${CHURCH.contact.email}`} className="text-accent">
                {CHURCH.contact.email}
              </a>
              <a href={`https://wa.me/${CHURCH.contact.whatsappDial}`} className="text-accent">
                WhatsApp {CHURCH.contact.whatsapp}
              </a>
            </div>
          </div>
        </aside>
      </div>

      {structuredData && (
        <script
          type="application/ld+json"
          // JSON.stringify of plain strings; no user input reaches this object.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
      )}
    </>
  );
}
