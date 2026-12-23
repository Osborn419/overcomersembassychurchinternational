import Link from "next/link";
import { getEvents, type EventRecord } from "@/lib/content";
import { programmeDateLong, programmeDateParts } from "@/lib/confirmed-programmes";
import { daysUntil, mergeProgrammes } from "@/lib/programmes";

/**
 * The programme band on the homepage.
 *
 * It reads the same merged list as /events and the AI assistant, so a
 * programme the church publishes in the admin appears here on the next
 * revalidation, and one it unpublishes disappears from all of them together.
 *
 * The first card is the spotlight: the next programme, with a plain day count
 * ("Today", "Tomorrow", "in 12 days"). Everything around it is only what the
 * church supplied — no theme, no guest minister, no invented start time. When
 * there is nothing at all, the band disappears rather than showing a hollow
 * placeholder.
 */
export async function ProgrammeStrip() {
  let events: EventRecord[] = [];
  try {
    events = await getEvents();
  } catch {
    // A build or preview without a database still renders the confirmed overlay.
    events = [];
  }

  const list = mergeProgrammes({ events });
  if (list.length === 0) return null;

  const next = list[0];
  const rest = list.slice(1);
  const parts = programmeDateParts(next.date);
  const remaining = daysUntil(next);
  const countdown =
    remaining === null
      ? null
      : remaining === 0
        ? "Today"
        : remaining === 1
          ? "Tomorrow"
          : `In ${remaining} days`;

  return (
    <section data-testid="home-programme-band" className="border-y border-rule bg-surface py-20 sm:py-24">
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
              Kept honest: only programmes with a fixed date, and only the details that have
              actually been given.
            </p>
          </div>
          <Link
            href="/events"
            className="shrink-0 text-[13px] font-semibold text-[color:var(--t-accent)] underline decoration-[color:var(--t-accent)]/30 underline-offset-4 transition-colors hover:decoration-[color:var(--t-accent)]"
          >
            All programmes
          </Link>
        </div>

        {/* ------------------------------------------------------ spotlight */}
        <Link
          href={next.href}
          data-testid="next-programme"
          className="group mt-10 grid gap-6 overflow-hidden rounded-[22px] border border-rule bg-canvas p-6 transition-colors hover:border-[color:var(--t-accent)]/50 sm:grid-cols-[auto_1fr_auto] sm:items-center sm:gap-8 sm:p-8"
        >
          <div className="flex items-baseline gap-3 sm:flex-col sm:items-start sm:gap-1">
            <span className="font-display text-[3rem] leading-none text-fg sm:text-[3.4rem]">
              {parts.day}
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[color:var(--t-accent)]">
              {parts.month} · {parts.weekday}
            </span>
          </div>

          <div className="min-w-0">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.22em] text-muted">
              Next programme
            </p>
            <h3 className="mt-2 font-display text-[1.5rem] leading-snug text-fg sm:text-[1.75rem]">
              {next.title}
            </h3>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-muted">{next.note}</p>
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
              <span>{programmeDateLong(next.date)}</span>
              <span aria-hidden className="h-1 w-1 rounded-full bg-[color:var(--t-accent)]/60" />
              <span>{next.timeNote}</span>
              {next.venue && (
                <>
                  <span aria-hidden className="h-1 w-1 rounded-full bg-[color:var(--t-accent)]/60" />
                  <span>{next.venue}</span>
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-4 sm:flex-col sm:items-end sm:gap-3">
            {countdown && (
              <span className="rounded-full border border-[color:var(--t-accent)]/30 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--t-accent)]">
                {countdown}
              </span>
            )}
            <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[color:var(--t-accent)]">
              Details
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                className="transition-transform group-hover:translate-x-0.5"
              >
                <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </div>
        </Link>

        {/* --------------------------------------------------- the rest */}
        {rest.length > 0 && (
          <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {rest.map((programme) => {
              const card = programmeDateParts(programme.date);
              return (
                <li key={programme.slug}>
                  <Link
                    href={programme.href}
                    className="group flex h-full flex-col rounded-[18px] border border-rule bg-canvas p-6 transition-colors hover:border-[color:var(--t-accent)]/50"
                  >
                    <div className="flex items-baseline gap-3">
                      <span className="font-display text-[2.2rem] leading-none text-fg">
                        {card.day}
                      </span>
                      <span className="flex flex-col">
                        <span className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-[color:var(--t-accent)]">
                          {card.month}
                        </span>
                        <span className="text-[10.5px] uppercase tracking-[0.14em] text-muted">
                          {card.weekday}
                        </span>
                      </span>
                    </div>
                    <h3 className="mt-4 font-display text-[1.1rem] leading-snug text-fg">
                      {programme.title}
                    </h3>
                    <p className="mt-2 text-[13px] leading-relaxed text-muted">{programme.note}</p>
                    <span className="mt-auto pt-5 text-[11.5px] text-muted">{programme.timeNote}</span>
                    <span className="sr-only">{programmeDateLong(programme.date)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
