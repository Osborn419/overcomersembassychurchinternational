/**
 * Programme countdown arithmetic — pure, timezone-safe, and honest.
 *
 * The church's timezone is Africa/Accra (UTC+0, no daylight saving), and all
 * programme times arrive as absolute instants (`starts_at`/`ends_at`
 * timestamptz, or the confirmed overlay's ISO instants). The countdown is
 * therefore simple instant arithmetic: it never guesses a missing start
 * time, never treats a date-only programme as midnight, and lands on the
 * correct second regardless of the viewer's own timezone.
 *
 * States:
 *   upcoming   — now < startsAt
 *   live       — startsAt <= now < endsAt (or no end supplied yet)
 *   completed  — endsAt supplied and now >= endsAt
 *   unscheduled— no valid start instant; callers must not render a countdown
 */

export type CountdownState = "upcoming" | "live" | "completed" | "unscheduled";

export type CountdownParts = {
  state: CountdownState;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  /** Milliseconds until the programme starts (upcoming only; else 0). */
  msUntilStart: number;
  /** Milliseconds until the programme ends (live only; else 0). */
  msUntilEnd: number;
};

function parseInstant(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function split(ms: number): { days: number; hours: number; minutes: number; seconds: number } {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(totalSeconds / 86_400),
    hours: Math.floor((totalSeconds % 86_400) / 3_600),
    minutes: Math.floor((totalSeconds % 3_600) / 60),
    seconds: totalSeconds % 60,
  };
}

/**
 * Countdown parts for a programme at `now`.
 *
 * An end before the start is treated as unscheduled data, not a countdown:
 * the administrator form rejects it, and this guard keeps a corrupt row from
 * rendering nonsense anywhere it might be read.
 */
export function computeCountdown(input: {
  startsAt: string | null | undefined;
  endsAt?: string | null | undefined;
  now?: Date | number;
}): CountdownParts {
  const empty: CountdownParts = {
    state: "unscheduled", days: 0, hours: 0, minutes: 0, seconds: 0, msUntilStart: 0, msUntilEnd: 0,
  };
  const start = parseInstant(input.startsAt);
  if (start === null) return empty;
  const end = parseInstant(input.endsAt);
  if (end !== null && end <= start) return empty;

  const nowMs = input.now instanceof Date ? input.now.getTime() : (input.now ?? Date.now());

  if (nowMs >= start) {
    if (end !== null && nowMs >= end) {
      return { ...empty, state: "completed" };
    }
    const msUntilEnd = end !== null ? end - nowMs : 0;
    return { state: "live", ...split(msUntilEnd), msUntilStart: 0, msUntilEnd };
  }

  const msUntilStart = start - nowMs;
  return { state: "upcoming", ...split(msUntilStart), msUntilStart, msUntilEnd: 0 };
}

/** True only for a valid start instant — the single gate for rendering. */
export function hasValidStart(startsAt: string | null | undefined): boolean {
  return parseInstant(startsAt) !== null;
}

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** A screen-reader sentence for the countdown's current state. */
export function countdownLabel(input: {
  title: string;
  startsAt: string | null | undefined;
  endsAt?: string | null | undefined;
  now?: Date | number;
}): string {
  const parts = computeCountdown(input);
  const when = (value: number, unit: string) =>
    `${value} ${unit}${value === 1 ? "" : "s"}`;
  switch (parts.state) {
    case "upcoming":
      return `${input.title} begins in ${when(parts.days, "day")}, ${when(parts.hours, "hour")}, ${when(parts.minutes, "minute")} and ${when(parts.seconds, "second")}.`;
    case "live":
      return `${input.title} is happening now.`;
    case "completed":
      return `${input.title} has ended.`;
    default:
      return `${input.title} — time to be confirmed.`;
  }
}
