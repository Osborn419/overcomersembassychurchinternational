import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { CHURCH, NAVIGATION } from "@/lib/church";
import { WhatsAppButton } from "@/components/site/whatsapp-button";

export function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="relative overflow-hidden border-t border-rule bg-subtle text-fg">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-gold/[0.07] blur-3xl" />
      {/* The phone's assistant launcher floats over the bottom-right corner. The
          extra padding below the small breakpoint ends the footer's text above it,
          so nothing is ever read through a button. */}
      <div className="container-page relative py-16 pb-24 sm:pb-16">
        <div className="grid gap-12 lg:grid-cols-[1.3fr_2.7fr]">
          <div>
            <div className="flex items-center gap-3">
              <LogoMark size={46} className="text-fg" />
              <div>
                <p className="font-display text-lg leading-tight text-fg">{CHURCH.name}</p>
                <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.3em] text-[color:var(--t-accent)]">
                  {CHURCH.motto}
                </p>
              </div>
            </div>
            <p className="mt-5 max-w-sm text-sm leading-relaxed text-muted">
              A house of overcomers in {CHURCH.country} and across the nations — teaching the
              Word, raising disciples and celebrating every victory in Christ.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              {/* The pill is 35 px at its natural size. On a phone it takes the same
                  44 px row as the footer links; above the small breakpoint it keeps
                  the exact height it always had. */}
              <WhatsAppButton
                size="sm"
                showNumber={false}
                label="WhatsApp the office"
                className="min-h-11 sm:min-h-0"
              />
            </div>
            <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
              <a href={`tel:${CHURCH.contact.phoneDial}`} className="link-underline hover:text-fg">
                {CHURCH.contact.phone}
              </a>{" "}
              ·{" "}
              <a href={`mailto:${CHURCH.contact.email}`} className="link-underline break-all hover:text-fg">
                {CHURCH.contact.email}
              </a>
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <span className="chip">PWA ready</span>
              <span className="chip">
                {CHURCH.defaultTimezone.replace("_", " ")}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
            {NAVIGATION.footer.map((group) => (
              <div key={group.heading}>
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[color:var(--t-accent)]">
                  {group.heading}
                </h3>
                {/* On a phone each link is a full 44 px row, which is what a thumb
                    needs; the spacing comes from the row itself so the columns do
                    not drift apart. From the small breakpoint up the compact text
                    rhythm is restored exactly as it was. */}
                <ul className="mt-4 space-y-0 sm:space-y-2.5">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="flex min-h-11 w-fit items-center text-[13px] text-muted transition-colors hover:text-fg sm:min-h-0"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-14 border-t border-rule pt-6">
          <div className="flex flex-col gap-4 text-[12px] text-muted md:flex-row md:items-center md:justify-between">
            <p>
              &copy; {year} {CHURCH.name}. All rights reserved.
            </p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Link href="/legal/privacy" className="flex min-h-11 items-center hover:text-fg sm:inline sm:min-h-0">
                Privacy &amp; consent
              </Link>
              <Link href="/legal/terms" className="flex min-h-11 items-center hover:text-fg sm:inline sm:min-h-0">
                Terms of use
              </Link>
              <Link href="/contact" className="flex min-h-11 items-center hover:text-fg sm:inline sm:min-h-0">
                Contact
              </Link>
              <span className="text-muted">
                Head Pastor: {CHURCH.headPastor.name}
              </span>
            </div>
          </div>
          <p className="mt-4 max-w-3xl text-[11px] leading-relaxed text-muted">
              Everything the church has supplied is published: its location, service times, the
              December programmes, the sermon summaries, its own photographs, its email, telephone
              and WhatsApp line, and its two approved giving accounts. Where a section is empty it
              is because the information has not been supplied — the biography, statement of faith,
              ministries, social accounts and postal address are left blank rather than invented.
              The monthly leaderboard reflects learning participation only — never spiritual worth.
          </p>
        </div>
      </div>
    </footer>
  );
}
