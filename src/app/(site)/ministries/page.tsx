import type { Metadata } from "next";
import { PageHero } from "@/components/site/page-hero";
import { AwaitingConfirmation, ButtonLink, EmptyState } from "@/components/ui";
import { getMinistries } from "@/lib/content";
import { PENDING_VERIFICATION } from "@/lib/church";

export const metadata: Metadata = {
  title: "Ministries & Departments",
  description:
    "The ministries and departments of Overcomers Embassy Church International, published once confirmed by the church.",
};

export const revalidate = 300;

export default async function MinistriesPage() {
  const ministries = await getMinistries();

  return (
    <>
      <PageHero
        eyebrow="Serve"
        title="Ministries & departments."
        intro="Every member has a place to serve. The church's official ministries, their leaders and contact persons will be listed here once confirmed by leadership."
      />

      <div className="container-page py-16">
        {ministries.length === 0 ? (
          <EmptyState
            title="The ministry list is with the church for confirmation"
            body="We do not invent ministries, leaders or contact details. Ask any member of the pastoral team how you can begin serving today — and this page will be published as soon as the official list is approved."
            action={<ButtonLink href="/contact" variant="outline">Contact the pastoral team</ButtonLink>}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {ministries.map((ministry) => (
              <article key={ministry.id} className="card card-hover p-6">
                <h2 className="font-display text-lg text-ink">{ministry.name}</h2>
                {ministry.summary && (
                  <p className="mt-2 text-[13.5px] leading-relaxed text-stone">{ministry.summary}</p>
                )}
                <dl className="mt-4 space-y-2 text-[12.5px]">
                  {ministry.leaderName && (
                    <div>
                      <dt className="text-stone/60">Leader</dt>
                      <dd className="text-ink">{ministry.leaderName}</dd>
                    </div>
                  )}
                  {ministry.contactEmail && (
                    <div>
                      <dt className="text-stone/60">Contact</dt>
                      <dd className="text-ink">{ministry.contactEmail}</dd>
                    </div>
                  )}
                </dl>
              </article>
            ))}
          </div>
        )}

        <div className="mt-10">
          <AwaitingConfirmation
            subject={PENDING_VERIFICATION.ministries.subject}
            needs={PENDING_VERIFICATION.ministries.needs}
          />
        </div>

        <section className="mt-14 rounded-2xl border border-line bg-white p-7">
          <h2 className="font-display text-xl text-ink">Ready to serve?</h2>
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-stone">
            Members can indicate their interest in serving through the portal. Administrative
            access to each ministry area is granted by the Head Pastor and recorded in the church's
            activity log.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <ButtonLink href="/register" variant="ink" size="sm">
              Become a member
            </ButtonLink>
            <ButtonLink href="/contact" variant="outline" size="sm">
              Ask a question
            </ButtonLink>
          </div>
        </section>
      </div>
    </>
  );
}
