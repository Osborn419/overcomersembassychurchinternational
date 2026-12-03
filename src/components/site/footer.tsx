import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { CHURCH, NAVIGATION } from "@/lib/church";

export function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="relative overflow-hidden bg-ink text-white">
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-gold/10 blur-3xl" />
      <div className="container-page relative py-16">
        <div className="grid gap-12 lg:grid-cols-[1.3fr_2.7fr]">
          <div>
            <div className="flex items-center gap-3">
              <LogoMark size={46} tone="light" />
              <div>
                <p className="font-display text-lg leading-tight text-white">{CHURCH.name}</p>
                <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.3em] text-gold-soft">
                  {CHURCH.motto}
                </p>
              </div>
            </div>
            <p className="mt-5 max-w-sm text-sm leading-relaxed text-white/60">
              A house of overcomers in {CHURCH.country} and across the nations — teaching the
              Word, raising disciples and celebrating every victory in Christ.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <span className="chip border-white/15 bg-white/5 text-white/60">PWA ready</span>
              <span className="chip border-white/15 bg-white/5 text-white/60">
                {CHURCH.defaultTimezone.replace("_", " ")}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
            {NAVIGATION.footer.map((group) => (
              <div key={group.heading}>
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-soft">
                  {group.heading}
                </h3>
                <ul className="mt-4 space-y-2.5">
                  {group.links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="text-[13px] text-white/65 transition-colors hover:text-white"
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

        <div className="mt-14 border-t border-white/10 pt-6">
          <div className="flex flex-col gap-4 text-[12px] text-white/45 md:flex-row md:items-center md:justify-between">
            <p>
              &copy; {year} {CHURCH.name}. All rights reserved.
            </p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <Link href="/legal/privacy" className="hover:text-white/80">
                Privacy &amp; consent
              </Link>
              <Link href="/legal/terms" className="hover:text-white/80">
                Terms of use
              </Link>
              <Link href="/contact" className="hover:text-white/80">
                Contact
              </Link>
              <span className="text-white/30">
                Head Pastor: {CHURCH.headPastor.name}
              </span>
            </div>
          </div>
          <p className="mt-4 max-w-3xl text-[11px] leading-relaxed text-white/30">
            Content marked &ldquo;Awaiting confirmation&rdquo; is intentionally withheld until the
            church supplies verified information. Addresses, GPS coordinates, service times,
            biographies, beliefs, ministries, social accounts and giving details are never invented.
            The monthly leaderboard reflects learning participation only — never spiritual worth.
          </p>
        </div>
      </div>
    </footer>
  );
}
