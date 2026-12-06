import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { CHURCH } from "@/lib/church";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[1fr_1.05fr]">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden bg-ink p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div aria-hidden className="absolute inset-0">
          <div className="absolute inset-0 bg-[radial-gradient(120%_120%_at_20%_0%,#16233d_0%,#0b1428_55%,#070b16_100%)]" />
          <div className="grain absolute inset-0" />
          <div className="absolute -bottom-24 -right-16 h-80 w-80 rounded-full bg-gold/10 blur-3xl" />
        </div>
        <Link href="/" className="relative inline-flex items-center gap-3">
          <LogoMark size={40} className="text-white" />
          <span>
            <span className="block font-display text-[15px] text-white">Overcomers Embassy</span>
            <span className="mt-0.5 block text-[9px] uppercase tracking-[0.28em] text-white/50">
              Church International
            </span>
          </span>
        </Link>

        <div className="relative max-w-sm">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.32em] text-gold-soft">
            {CHURCH.motto}
          </p>
          <h1 className="mt-5 font-display text-[2.1rem] leading-[1.15] text-white">
            One account for the whole Embassy.
          </h1>
          <p className="mt-4 text-[14px] leading-relaxed text-white/60">
            Teachings and assessments, your progress, announcements, event registration and private
            prayer requests — all in one secure place.
          </p>
          <ul className="mt-8 space-y-3">
            {[
              "Server-marked quizzes — scores you can trust",
              "Monthly recognition with approved winners",
              "Prayer requests that stay confidential",
            ].map((line) => (
              <li key={line} className="flex items-start gap-2.5 text-[13px] text-white/65">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#C8A45C" strokeWidth="2.2" className="mt-0.5 shrink-0">
                  <path d="M4 12.5 9 17.5 20 6.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {line}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-[11px] text-white/55">
          &copy; {new Date().getFullYear()} {CHURCH.name}
        </p>
      </aside>

      {/* Form panel */}
      <main id="main" className="flex flex-col bg-canvas">
        <div className="flex items-center justify-between border-b border-rule px-5 py-4 lg:hidden">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <LogoMark size={30} className="text-fg" />
            <span className="font-display text-[14px] text-fg">Overcomers Embassy</span>
          </Link>
          <Link href="/" className="text-[12px] font-medium text-muted hover:text-fg">
            Back to site
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
          <div className="w-full max-w-md">{children}</div>
        </div>
      </main>
    </div>
  );
}
