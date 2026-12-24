import Link from "next/link";
import { getEvents, type EventRecord } from "@/lib/content";
import { programmeDateLong } from "@/lib/confirmed-programmes";
import { groupProgrammesByDate, mergeProgrammes } from "@/lib/programmes";

/**
 * The homepage programme band uses one continuous schedule, just like /events.
 * Every activity is nested under its church date rather than presented as a
 * separate featured card or a separate programme tile.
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
  const groups = groupProgrammesByDate(list);

  return (
    <section data-testid="home-programme-band" className="border-y border-rule bg-surface py-16 sm:py-20">
      <div className="container-page">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <p className="eyebrow flex items-center gap-3 text-[color:var(--t-accent)]">
              <span className="h-px w-8 bg-[color:var(--t-accent)]/60" />
              One church programme
            </p>
            <h2 className="mt-4 font-display text-[1.9rem] leading-[1.1] text-fg sm:text-[2.4rem]">
              Every date, together.
            </h2>
            <p className="mt-3 text-[14.5px] leading-relaxed text-muted">
              All confirmed activities appear in one chronological schedule, grouped by date.
            </p>
          </div>
          <Link
            href="/events"
            className="shrink-0 text-[13px] font-semibold text-[color:var(--t-accent)] underline decoration-[color:var(--t-accent)]/30 underline-offset-4 transition-colors hover:decoration-[color:var(--t-accent)]"
          >
            View full programme
          </Link>
        </div>

        <div className="mt-9 overflow-hidden rounded-[22px] border border-rule bg-canvas">
          {groups.map((group) => (
            <section key={group.date} data-testid="home-programme-date-group" data-programme-date={group.date} className="border-b border-rule last:border-b-0">
              <div className="flex flex-wrap items-center justify-between gap-3 bg-subtle px-6 py-4 sm:px-8">
                <h3 className="font-display text-lg leading-tight text-fg">{programmeDateLong(group.date)}</h3>
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--t-accent)]">
                  {group.programmes.length} {group.programmes.length === 1 ? "activity" : "activities"}
                </span>
              </div>
              <ul className="divide-y divide-rule">
                {group.programmes.map((programme) => (
                  <li key={programme.slug} data-testid="home-programme-list-item" data-programme-slug={programme.slug} data-programme-source={programme.source}>
                    <Link href={programme.href} className="group flex flex-col gap-2 px-6 py-5 transition-colors hover:bg-subtle/70 sm:flex-row sm:items-center sm:justify-between sm:px-8">
                      <div className="min-w-0">
                        <h4 className="font-display text-[1.05rem] leading-snug text-fg">{programme.title}</h4>
                        <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{programme.note}</p>
                        <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                          {programme.timeNote}{programme.venue ? ` Â· ${programme.venue}` : ""}
                        </p>
                      </div>
                      <span className="shrink-0 text-[12px] font-semibold text-[color:var(--t-accent)]">Details â†’</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}