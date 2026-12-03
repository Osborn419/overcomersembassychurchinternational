import type { Metadata } from "next";
import { PageHero } from "@/components/site/page-hero";
import { AwaitingConfirmation, ButtonLink, EmptyState, PendingBadge } from "@/components/ui";
import { getBranches } from "@/lib/content";
import { PENDING_VERIFICATION } from "@/lib/church";

export const metadata: Metadata = {
  title: "Services & Schedules",
  description:
    "Service times and weekly gatherings at Overcomers Embassy Church International, published only once confirmed by the church.",
};

export const revalidate = 300;

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default async function ServicesPage() {
  const branches = await getBranches();
  const rows = branches.flatMap((branch) =>
    branch.services.map((service) => ({ branch, service })),
  );
  const confirmed = rows.filter(
    (row) => row.service.startTime && row.branch.contentStatus === "verified",
  );
  const pending = rows.filter((row) => !row.service.startTime || row.branch.contentStatus !== "verified");

  return (
    <>
      <PageHero
        eyebrow="Gather with us"
        title="Services & weekly gatherings."
        intro="We meet to worship, pray and study the Word. Service days and times are published here only after the church confirms them — so what you read is always what happens."
      />

      <div className="container-page py-16">
        {pending.length > 0 && (
          <div className="mb-10">
            <AwaitingConfirmation
              subject={PENDING_VERIFICATION.serviceTimes.subject}
              needs={PENDING_VERIFICATION.serviceTimes.needs}
            />
          </div>
        )}

        {confirmed.length === 0 ? (
          <div className="grid gap-5 md:grid-cols-2">
            {pending.map(({ branch, service }) => (
              <article key={service.id} className="card p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-stone/70">
                      {branch.name}
                    </p>
                    <h2 className="mt-1 font-display text-xl text-ink">{service.label}</h2>
                  </div>
                  <PendingBadge label="Time pending" />
                </div>
                <dl className="mt-5 grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone/60">
                      Day
                    </dt>
                    <dd className="mt-0.5 text-[13px] text-stone">
                      {service.dayOfWeek != null ? DAY_NAMES[service.dayOfWeek] : "Awaiting confirmation"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone/60">
                      Time
                    </dt>
                    <dd className="mt-0.5 text-[13px] text-stone">
                      {service.startTime ?? "Awaiting confirmation"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone/60">
                      Timezone
                    </dt>
                    <dd className="mt-0.5 text-[13px] text-stone">{service.timezone}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-stone/60">
                      Location
                    </dt>
                    <dd className="mt-0.5 text-[13px] text-stone">Awaiting confirmation</dd>
                  </div>
                </dl>
                {service.description && (
                  <p className="mt-4 border-t border-line pt-4 text-[12.5px] leading-relaxed text-stone">
                    {service.description}
                  </p>
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {confirmed.map(({ branch, service }) => (
              <article key={service.id} className="card p-6">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-stone/70">
                  {branch.name}
                </p>
                <h2 className="mt-1 font-display text-xl text-ink">{service.label}</h2>
                <p className="mt-3 font-display text-2xl text-gold-deep">
                  {service.dayOfWeek != null ? DAY_NAMES[service.dayOfWeek] : ""}{" "}
                  {service.startTime}
                </p>
                <p className="mt-1 text-[12px] text-stone">{service.timezone}</p>
              </article>
            ))}
          </div>
        )}

        {rows.length === 0 && (
          <EmptyState
            title="No service times published yet"
            body="The schedule will appear here as soon as the church confirms it. In the meantime, you are warmly invited to plan a visit."
            action={<ButtonLink href="/visit">Plan your visit</ButtonLink>}
          />
        )}

        <div className="mt-14 grid gap-5 md:grid-cols-3">
          {[
            {
              title: "What to expect",
              body: "A warm welcome, spirit-filled worship, a clear message from Scripture, and prayer at the close.",
            },
            {
              title: "First time visiting?",
              body: "Let us know you are coming and a member of our welcome team will meet you and help you settle in.",
            },
            {
              title: "Online & international",
              body: "Recorded messages are published in the sermon library as soon as the media team uploads them.",
            },
          ].map((item) => (
            <div key={item.title} className="rounded-xl border border-line bg-white p-5">
              <h3 className="text-[15px] font-semibold text-ink">{item.title}</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-stone">{item.body}</p>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
