import Link from "next/link";
import {
  programmeDateLong,
  programmeDateParts,
  upcomingProgrammes,
} from "@/lib/confirmed-programmes";

/**
 * The confirmed programme band on the homepage.
 *
 * Only dates the church has actually fixed appear here. A card carries the date
 * and nothing invented around it — no theme, no guest minister, no schedule.
 * When there is nothing confirmed the whole band disappears rather than showing
 * a hollow placeholder.
 */
export function ProgrammeStrip() {
  // Show every confirmed upcoming date. Capping at three silently dropped the
  // church's own next programme off the homepage while it still existed on the
  // events page, which made the site look inconsistent with itself.
  const upcoming = upcomingProgrammes();
  if (upcoming.length === 0) return null;

  return (
    <section className="border-y border-rule bg-surface py-20 sm:py-24">
      <div className="container-page">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <p className="eyebrow flex items-center gap-3 text-[color:var(--t-accent)]">
              <span className="h-px w-8 bg-[color:var(--t-accent)]/60" />
              In the diary
            </p>
            <h2 className="mt-4 font-display text-[1.9rem] leading-[1.1] text-fg sm:text-[2.4rem]">
              Dates the church has confirmed.
            </h2>
            <p className="mt-3 text-[14.5px] leading-relaxed text-muted">
              A short list, kept honest: only programmes with a fixed date, and only the details
              that have actually been given.
            </p>
          </div>
          <Link
            href="/events"
            className="shrink-0 text-[13px] font-semibold text-[color:var(--t-accent)] underline decoration-[color:var(--t-accent)]/30 underline-offset-4 transition-colors hover:decoration-[color:var(--t-accent)]"
          >
            All programmes
          </Link>
        </div>

        <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {upcoming.map((programme) => {
            const parts = programmeDateParts(programme.date);
            return (
              <li key={programme.slug}>
                <Link
                  href={`/events/${programme.slug}`}
                  className="group flex h-full flex-col rounded-[18px] border border-rule bg-canvas p-6 transition-colors hover:border-[color:var(--t-accent)]/50"
                >
                  <div className="flex items-baseline gap-3">
                    <span className="font-display text-[2.6rem] leading-none text-fg">
                      {parts.day}
                    </span>
                    <span className="flex flex-col">
                      <span className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-[color:var(--t-accent)]">
                        {parts.month}
                      </span>
                      <span className="text-[10.5px] uppercase tracking-[0.14em] text-muted">
                        {parts.weekday}
                      </span>
                    </span>
                  </div>
                  <h3 className="mt-5 font-display text-[1.15rem] leading-snug text-fg">
                    {programme.title}
                  </h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-muted">{programme.note}</p>
                  {programme.venue && (
                    <p className="mt-2 text-[11.5px] leading-relaxed text-muted">{programme.venue}</p>
                  )}
                  <span className="mt-auto flex items-center gap-1.5 pt-6 text-[12px] font-semibold text-[color:var(--t-accent)]">
                    Details
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="transition-transform group-hover:translate-x-0.5">
                      <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                  <span className="sr-only">{programmeDateLong(programme.date)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
