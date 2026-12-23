import Link from "next/link";
import { PROGRAMME_TIMEZONE } from "@/lib/confirmed-programmes";
import type { Programme } from "@/lib/programmes";

/**
 * A month grid of the programmes the church has published or confirmed.
 *
 * It draws only what the merged programme list contains — there is no separate
 * calendar database — so a programme published in the admin appears on its day,
 * and one the church unpublishes leaves an empty cell again.
 *
 * Months are shown for the programmes that exist, capped at three, so the page
 * never renders a long run of empty grids. Dates are civil dates in the church's
 * timezone, which is why the grid is built from the `YYYY-MM-DD` strings rather
 * than from local `Date` arithmetic.
 */

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Monday-first day headings, matching the grid below. */
const WEEKDAY_INITIALS = ["M", "T", "W", "T", "F", "S", "S"];

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/** Monday = 0 … Sunday = 6, for the first day of the month. */
function firstWeekdayOffset(year: number, monthIndex: number): number {
  const jsDay = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  return (jsDay + 6) % 7;
}

export type ProgrammeCalendarProps = {
  programmes: readonly Programme[];
  /** Civil date to start from; months before it are not shown. */
  from: string;
  /** How many months to render at most. */
  maxMonths?: number;
};

export function ProgrammeCalendar({ programmes, from, maxMonths = 3 }: ProgrammeCalendarProps) {
  if (programmes.length === 0) return null;

  const byDate = new Map<string, Programme[]>();
  for (const programme of programmes) {
    const existing = byDate.get(programme.date) ?? [];
    existing.push(programme);
    byDate.set(programme.date, existing);
  }

  const months = [...new Set(programmes.map((programme) => programme.date.slice(0, 7)))]
    .filter((month) => `${month}-31` >= from)
    .slice(0, maxMonths);

  if (months.length === 0) return null;

  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3" data-testid="programme-calendar">
      {months.map((month) => {
        const [yearText, monthText] = month.split("-");
        const year = Number(yearText);
        const monthIndex = Number(monthText) - 1;
        const totalDays = daysInMonth(year, monthIndex);
        const offset = firstWeekdayOffset(year, monthIndex);
        const cells: (number | null)[] = [
          ...Array.from({ length: offset }, () => null),
          ...Array.from({ length: totalDays }, (_, index) => index + 1),
        ];

        return (
          <div key={month} className="rounded-[18px] border border-rule bg-surface p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[color:var(--t-accent)]">
              {MONTH_NAMES[monthIndex]} {year}
            </p>
            <div className="mt-4 grid grid-cols-7 gap-1 text-center">
              {WEEKDAY_INITIALS.map((initial, index) => (
                <span
                  key={`${initial}-${index}`}
                  aria-hidden
                  className="pb-1 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-muted"
                >
                  {initial}
                </span>
              ))}
              {cells.map((day, index) => {
                if (day === null) return <span key={`blank-${index}`} aria-hidden />;
                const iso = `${month}-${String(day).padStart(2, "0")}`;
                const entries = byDate.get(iso) ?? [];
                const isPast = iso < from;
                if (entries.length === 0) {
                  return (
                    <span
                      key={iso}
                      className={`flex aspect-square items-center justify-center rounded-md text-[12px] ${
                        isPast ? "text-muted/40" : "text-fg-soft"
                      }`}
                    >
                      {day}
                    </span>
                  );
                }
                const first = entries[0];
                return (
                  <Link
                    key={iso}
                    href={first.href}
                    data-testid="calendar-programme-day"
                    title={`${first.title} — ${first.timeNote}`}
                    className="flex aspect-square flex-col items-center justify-center rounded-md border border-[color:var(--t-accent)]/45 bg-[color:var(--t-accent)]/12 text-[12px] font-semibold text-fg transition-colors hover:border-[color:var(--t-accent)]"
                  >
                    {day}
                    <span className="sr-only">
                      {entries.map((entry) => entry.title).join(", ")} — {first.timeNote}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        );
      })}
      <p className="text-[11.5px] leading-relaxed text-muted sm:col-span-2 lg:col-span-3">
        Marked days are programmes the church has published or confirmed. Times are shown on each
        programme page and are always {PROGRAMME_TIMEZONE.replace("_", " ")} time.
      </p>
    </div>
  );
}
