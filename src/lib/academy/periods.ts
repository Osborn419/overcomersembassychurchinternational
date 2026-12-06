/**
 * Monthly reporting periods in a configurable timezone (Africa/Accra initially).
 * A period is identified by `YYYY-MM`; boundaries respect the church's timezone
 * so a Ghana month never drifts because of a UTC server.
 */

export const DEFAULT_PERIOD_TIMEZONE = "Africa/Accra";

export function periodKey(date: Date, timeZone = DEFAULT_PERIOD_TIMEZONE): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "1970";
  const month = parts.find((part) => part.type === "month")?.value ?? "01";
  return `${year}-${month}`;
}

/** Reject anything that is not a strict YYYY-MM key. */
export function isValidPeriod(period: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(period);
}

export function periodBounds(
  period: string,
  timeZone = DEFAULT_PERIOD_TIMEZONE,
): { start: Date; end: Date } {
  if (!isValidPeriod(period)) throw new Error(`Invalid period: ${period}`);
  const [yearRaw, monthRaw] = period.split("-").map(Number);
  const start = zonedTimeToUtc(yearRaw, monthRaw, 1, timeZone);
  const nextYear = monthRaw === 12 ? yearRaw + 1 : yearRaw;
  const nextMonth = monthRaw === 12 ? 1 : monthRaw + 1;
  const end = zonedTimeToUtc(nextYear, nextMonth, 1, timeZone);
  return { start, end };
}

/** Convert a wall-clock time in `timeZone` to a UTC Date. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  timeZone: string,
  hour = 0,
  minute = 0,
): Date {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const offset = timezoneOffsetMs(new Date(utcGuess), timeZone);
  return new Date(utcGuess - offset);
}

function timezoneOffsetMs(date: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = dtf.formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour") === 24 ? 0 : get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - date.getTime();
}

export function periodLabel(period: string): string {
  if (!isValidPeriod(period)) return period;
  const [year, month] = period.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function previousPeriod(period: string): string {
  const [year, month] = period.split("-").map(Number);
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, "0")}`;
}

export function nextPeriod(period: string): string {
  const [year, month] = period.split("-").map(Number);
  return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`;
}

export function recentPeriods(count: number, from = new Date()): string[] {
  const periods: string[] = [];
  let cursor = periodKey(from);
  for (let i = 0; i < count; i += 1) {
    periods.push(cursor);
    cursor = previousPeriod(cursor);
  }
  return periods;
}

export function formatInTimezone(
  date: Date | string,
  timeZone = DEFAULT_PERIOD_TIMEZONE,
  options: Intl.DateTimeFormatOptions = {},
): string {
  const value = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    ...options,
  }).format(value);
}
