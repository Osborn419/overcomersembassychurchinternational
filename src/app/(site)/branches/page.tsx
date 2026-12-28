import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { PageHero } from "@/components/site/page-hero";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { ChurchLocation } from "@/components/site/church-location";
import { ButtonLink } from "@/components/ui";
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
 * The confirmed headquarters is independent of the optional branch directory,
 * including when there are no branch rows (or no database in a preview).
 */
export default async function LocationPage() {
  const branches = await getBranches().catch(() => []);
  // The headquarters entry is the current location, already shown above; any
  // other published branch is a genuinely established additional location.
  const additional = branches.filter((branch) => !branch.isHeadquarters);

  return (
    <>
      <Breadcrumbs trail={[{ name: "Our Location", path: "/branches" }]} />

      <PageHero
        eyebrow="Find us"
        title="Our Current Location"
        intro="Overcomers Embassy Church International meets at its headquarters in Sakumono, in the Tema Metropolitan Assembly area of Greater Accra, Ghana."
      />

      <div className="container-page py-16">
        <section aria-labelledby="current-location">
          <h2 id="current-location" className="font-display text-2xl text-fg">
            Sakumono headquarters
          </h2>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-muted">
            {additional.length === 0 && "This is the church’s current location. "}
            Use the Plus Code below for directions to the church.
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
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-[12.5px]">
                    {[
                      ["Address", branch.addressLine],
                      ["City", branch.city],
                      ["Region", branch.region],
                      ["Country", branch.country],
                      ["Phone", branch.phone],
                    ].filter(([, value]) => value?.trim()).map(([label, value]) => (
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
                            {dayName(service.dayOfWeek) ? ` · ${dayName(service.dayOfWeek)}` : ""}
                            {service.startTime ? ` — ${formatServiceRange(service.startTime, service.endTime)}` : ""}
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
