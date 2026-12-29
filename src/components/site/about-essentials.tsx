/**
 * What the church has confirmed about itself — and nothing more.
 *
 * This replaces a placeholder ("This page is being prepared by the content team")
 * that was still showing in production because no About text had ever been loaded
 * into the database. Every line below comes from a value the church supplied: its
 * name and motto, its Head Pastor, its two weekly services, its Plus Code and area,
 * and its telephone, WhatsApp and email. This fallback does not fill in a history,
 * biography, or statement of faith.
 *
 * It is a server component: the church's identity should be readable without
 * JavaScript and indexable by a search engine.
 */
import Link from "next/link";
import { CHURCH, dayName, formatServiceRange, WEEKLY_SERVICES } from "@/lib/church";
import { SUNDAY_VENUE } from "@/lib/confirmed-programmes";
import { WhatsAppButton } from "@/components/site/whatsapp-button";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-3.5 sm:grid-cols-[150px_1fr] sm:gap-6">
      <dt className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-muted">{label}</dt>
      <dd className="text-[14px] leading-relaxed text-fg-soft">{children}</dd>
    </div>
  );
}

export function AboutEssentials() {
  return (
    <div className="space-y-6">
      <p className="text-[15px] leading-relaxed text-fg-soft">
        {CHURCH.name} is a church in {SUNDAY_VENUE.name}, {SUNDAY_VENUE.region}.{" "}
        {CHURCH.headPastor.name} is its {CHURCH.headPastor.title}.
      </p>

      <dl className="divide-y divide-[color:var(--t-rule)] border-y border-rule">
        <Row label="Church">{CHURCH.name}</Row>
        <Row label="Motto">
          <span className="font-display text-[15px] text-fg">{CHURCH.motto}</span>
        </Row>
        <Row label="Head Pastor">{CHURCH.headPastor.name}</Row>
        <Row label="Where we meet">
          {SUNDAY_VENUE.name}, {SUNDAY_VENUE.region} — Plus Code{" "}
          <span className="whitespace-nowrap">{SUNDAY_VENUE.fullPlusCode}</span>.
        </Row>
        <Row label="Services">
          <ul className="space-y-1">
            {WEEKLY_SERVICES.map((service) => (
              <li key={service.key}>
                {dayName(service.dayOfWeek)} — {service.name}:{" "}
                {formatServiceRange(service.start, service.end)} ({service.timezone})
              </li>
            ))}
          </ul>
        </Row>
        <Row label="Telephone">
          <a href={`tel:${CHURCH.contact.phoneDial}`} className="underline underline-offset-2">
            {CHURCH.contact.phone}
          </a>
          <span className="text-muted"> — the same line answers WhatsApp</span>
        </Row>
        <Row label="Email">
          <a href={`mailto:${CHURCH.contact.email}`} className="break-all underline underline-offset-2">
            {CHURCH.contact.email}
          </a>
        </Row>
      </dl>

      <div className="flex flex-wrap items-center gap-3">
        <WhatsAppButton size="sm" label="WhatsApp the church office" showNumber={false} />
        <Link href="/visit" className="text-[13px] font-semibold text-[color:var(--t-accent)] underline underline-offset-4">
          Plan a visit
        </Link>
        <Link href="/contact" className="text-[13px] font-semibold text-[color:var(--t-accent)] underline underline-offset-4">
          Contact the church
        </Link>
      </div>

    </div>
  );
}
