import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { BranchMap } from "@/components/site/branch-map";
import { AwaitingConfirmation, Badge, ButtonLink, PendingBadge } from "@/components/ui";
import { getBranches } from "@/lib/content";
import { dayName, formatServiceRange, PENDING_VERIFICATION } from "@/lib/church";


export const metadata: Metadata = publicPageMetadata({
  title: "Branches & Locations",
  description:
    "Find an Overcomers Embassy Church International branch. Addresses and GPS coordinates are published only when verified by the church.",
  path: "/branches",
});

export const revalidate = 300;

export default async function BranchesPage() {
  const branches = await getBranches();
  const located = branches.filter((branch) => branch.latitude != null && branch.longitude != null);
  const unlocated = branches.filter((branch) => branch.latitude == null || branch.longitude == null);

  return (
    <>
      <Breadcrumbs trail={[{ name: "Branches & Locations", path: "/branches" }]} />

      <PageHero
        eyebrow="Find us"
        title="Branches across Ghana and the nations."
        intro="The Embassy is one church in many places. The Sakumono headquarters location is confirmed and opens in Google Maps; further branch addresses are published as the church verifies each one."
      />

      <div className="container-page py-16">
        <section aria-labelledby="map-heading">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 id="map-heading" className="font-display text-2xl text-fg">
                Map
              </h2>
              <p className="mt-1.5 text-[13.5px] text-muted">
                {located.length > 0
                  ? `${located.length} verified location${located.length === 1 ? "" : "s"} on the map`
                  : "Further branches are added as the church verifies each address"}
              </p>
            </div>
            <Badge tone="neutral">{located.length} of {branches.length} located</Badge>
          </div>

          <div className="mt-6">
            <BranchMap
              points={located.map((branch) => ({
                id: branch.id,
                name: branch.name,
                city: branch.city,
                latitude: branch.latitude as number,
                longitude: branch.longitude as number,
              }))}
            />
          </div>
        </section>

        {unlocated.length > 0 && (
          <div className="mt-8">
            <AwaitingConfirmation
              subject={PENDING_VERIFICATION.branches.subject}
              needs={PENDING_VERIFICATION.branches.needs}
            />
          </div>
        )}

        <section aria-labelledby="list-heading" className="mt-14">
          <h2 id="list-heading" className="font-display text-2xl text-fg">
            All branches
          </h2>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {branches.map((branch) => (
              <article key={branch.id} className="card p-6">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-lg text-fg">{branch.name}</h3>
                  {branch.isHeadquarters && <Badge tone="ink">Headquarters</Badge>}
                  {branch.contentStatus !== "verified" && <PendingBadge label="Details pending" />}
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-[12.5px]">
                  {[
                    ["Address", branch.addressLine ?? "Not supplied"],
                    ["City", branch.city ?? "Not supplied"],
                    ["Region", branch.region ?? "Not supplied"],
                    ["Country", branch.country],
                    ...(branch.phone
                      ? ([["Phone", branch.phone]] as [string, string][])
                      : []),
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                        {label}
                      </dt>
                      <dd className="mt-0.5 text-fg-soft">{value}</dd>
                    </div>
                  ))}
                </dl>
                {branch.services.length > 0 && (
                  <div className="mt-4 border-t border-rule pt-4">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                      Services
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {branch.services.map((service) => (
                        <li key={service.id} className="text-[12.5px] text-muted">
                          {service.label}
                          {service.dayOfWeek != null ? ` · ${dayName(service.dayOfWeek)}` : ""} —{" "}
                          {formatServiceRange(service.startTime, service.endTime) ??
                            "time not supplied"}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {branch.notes && (
                  <p className="mt-4 rounded-lg bg-subtle px-3 py-2 text-[12px] leading-relaxed text-muted">
                    {branch.notes}
                  </p>
                )}
              </article>
            ))}
          </div>
        </section>

        <div className="mt-12 flex flex-wrap gap-3">
          <ButtonLink href="/visit" variant="ink">
            Plan a visit
          </ButtonLink>
          <ButtonLink href="/contact" variant="outline">
            Ask for directions
          </ButtonLink>
        </div>
      </div>
    </>
  );
}
