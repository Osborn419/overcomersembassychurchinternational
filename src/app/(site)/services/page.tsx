import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { AwaitingConfirmation, ButtonLink, EmptyState, PendingBadge } from "@/components/ui";
import { getBranches } from "@/lib/content";
import { dayName, formatServiceRange, PENDING_VERIFICATION, WEEKLY_SERVICES } from "@/lib/church";

export const metadata: Metadata = publicPageMetadata({
  title: "Services & Schedules",
  description:
    "Service times and weekly gatherings at Overcomers Embassy Church International.",
  path: "/services",
});

export const revalidate = 300;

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
      <Breadcrumbs trail={[{ name: "Services & Schedules", path: "/services" }]} />

      <PageHero
        eyebrow="Gather with us"
        title="Services & weekly gatherings."
        intro="We meet to worship, pray and study the Word. The times below are the church's confirmed weekly gatherings."
      />

      <div className="container-page py-16">
        <section aria-labelledby="weekly-gatherings" className="rounded-2xl border border-rule bg-surface p-6 sm:p-8">
          <p className="eyebrow">Confirmed schedule</p>
          <h2 id="weekly-gatherings" className="mt-2 font-display text-2xl text-fg">
            Our weekly gatherings
          </h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {WEEKLY_SERVICES.map((service) => (
              <div key={service.key} className="rounded-xl border border-rule bg-subtle p-5">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-muted">
                  {dayName(service.dayOfWeek)}
                </p>
                <h3 className="mt-1 font-display text-lg text-fg">{service.name}</h3>
                <p className="mt-2 font-display text-2xl text-gold-deep">
                  {formatServiceRange(service.start, service.end)}
                </p>
                <p className="mt-1 text-[12px] text-muted">
                  {service.timezone.replace("_", " ")} — the church's own time
                </p>
                <p className="mt-3 text-[12.5px] leading-relaxed text-muted">{service.note}</p>
              </div>
            ))}
          </div>
        </section>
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
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-muted">
                      {branch.name}
                    </p>
                    <h2 className="mt-1 font-display text-xl text-fg">{service.label}</h2>
                  </div>
                  <PendingBadge label="Time pending" />
                </div>
                <dl className="mt-5 grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                      Day
                    </dt>
                    <dd className="mt-0.5 text-[13px] text-muted">
                      {service.dayOfWeek != null ? dayName(service.dayOfWeek) : "Not supplied"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                      Time
                    </dt>
                    <dd className="mt-0.5 text-[13px] text-muted">
                      {formatServiceRange(service.startTime, service.endTime) ?? "Not supplied"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                      Timezone
                    </dt>
                    <dd className="mt-0.5 text-[13px] text-muted">{service.timezone}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                      Location
                    </dt>
                    <dd className="mt-0.5 text-[13px] text-muted">Not supplied</dd>
                  </div>
                </dl>
                {service.description && (
                  <p className="mt-4 border-t border-rule pt-4 text-[12.5px] leading-relaxed text-muted">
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
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-muted">
                  {branch.name}
                </p>
                <h2 className="mt-1 font-display text-xl text-fg">{service.label}</h2>
                <p className="mt-3 font-display text-2xl text-gold-deep">
                  {service.dayOfWeek != null ? `${dayName(service.dayOfWeek)}, ` : ""}
                  {formatServiceRange(service.startTime, service.endTime)}
                </p>
                <p className="mt-1 text-[12px] text-muted">{branch.city ?? ""}{branch.city ? ", " : ""}{service.timezone}</p>
              </article>
            ))}
          </div>
        )}

        {rows.length === 0 && (
          <p className="mt-8 text-[13px] leading-relaxed text-muted">
            Branch-level times have not been supplied yet, so only the headquarters schedule above
            is published.{" "}
            <Link href="/visit" className="link-underline text-gold-deep">
              Plan your visit
            </Link>
            .
          </p>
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
            <div key={item.title} className="rounded-xl border border-rule bg-surface p-5">
              <h3 className="text-[15px] font-semibold text-fg">{item.title}</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{item.body}</p>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
