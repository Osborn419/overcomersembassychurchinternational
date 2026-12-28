import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { ChurchLocation } from "@/components/site/church-location";
import { Badge, ButtonLink, PendingBadge } from "@/components/ui";
import { getBranches } from "@/lib/content";
import { CHURCH, dayName, formatServiceRange } from "@/lib/church";

export const metadata: Metadata = publicPageMetadata({
  title: "Our Location",
  description:
    "The current location of Overcomers Embassy Church International in Sakumono, Ghana, and the church's vision for future branches.",
  path: "/branches",
});

export const revalidate = 300;

/**
 * The church currently operates from ONE location, in Sakumono. This page states
 * that plainly and shows the verified location and map, then sets out the global
 * vision. Additional branches are listed only once the church has officially
 * established and published them, so the page grows with the church rather than
 * implying a network that does not exist yet.
 */
export default async function LocationPage() {
  const branches = await getBranches();
  // The headquarters entry is the current location, already shown above; any
  // other published branch is a genuinely established additional location.
  const additional = branches.filter((branch) => !branch.isHeadquarters);

  return (
    <>
      <Breadcrumbs trail={[{ name: "Our Location", path: "/branches" }]} />

      <PageHero
        eyebrow="Find us"
        title="Our Current Location"
        intro="Overcomers Embassy Church International meets at one confirmed location in Sakumono, in the Tema Metropolitan Assembly area of Greater Accra, Ghana. The verified location and map are below."
      />

      <div className="container-page py-16">
        <section aria-labelledby="current-location">
          <h2 id="current-location" className="font-display text-2xl text-fg">
            Our current location
          </h2>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-muted">
            This is the church&rsquo;s only established location today. The Plus Code below is the
            precise locator the church supplied; open it in any map app to find the compound.
          </p>
          <div className="mt-6">
            <ChurchLocation />
          </div>
        </section>

        <section aria-labelledby="global-vision" className="mt-14">
          <h2 id="global-vision" className="font-display text-2xl text-fg">
            Our Global Vision
          </h2>
          <p className="mt-3 max-w-3xl text-[14px] leading-relaxed text-fg-soft">
            {CHURCH.name} is currently established in Ghana, with a vision to establish branches
            across Ghana and around the world in the future. As the church grows, new locations will
            be announced when they are officially established.
          </p>
        </section>

        {additional.length > 0 && (
          <section aria-labelledby="additional-locations" className="mt-14">
            <h2 id="additional-locations" className="font-display text-2xl text-fg">
              Additional locations
            </h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">
              These locations have been officially established and published by the church.
            </p>
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              {additional.map((branch) => (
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
                        ? ([[ "Phone", branch.phone ]] as [string, string][])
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
        )}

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
