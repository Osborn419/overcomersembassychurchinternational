/**
 * Postgres returns timestamps/dates as strings from PGlite but as Date objects
 * from node-postgres. `readRow` normalises common shapes so application code has
 * one predictable type: ISO strings for dates, numbers for numeric columns.
 */
type Row = Record<string, unknown>;

export function toIso(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") {
    // PGlite may return "2026-01-31 09:00:00+00" — make it ISO-parseable.
    const normalised = value.includes("T") ? value : value.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
    const parsed = new Date(normalised);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toISOString();
  }
  return String(value);
}

export function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return Number(value) || 0;
  return 0;
}

export function normaliseValue(key: string, value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && /(_at|_on)$/.test(key) && !/^(\d{4}-\d{2}-\d{2})$/.test(value)) {
    return toIso(value);
  }
  if (typeof value === "string" && /^(\d{4}-\d{2}-\d{2})$/.test(value)) return value;
  if (typeof value === "string" && /^(latitude|longitude|score_.*|.*_points|points)$/.test(key)) {
    if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  }
  return value;
}

/**
 * jsonb columns may arrive already parsed (driver-dependent) or as raw text.
 * Only attempt to parse values that actually look like JSON structures, so a
 * plain string such as "Africa/Accra" is never mistaken for JSON.
 */
export function parseJsonValue(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  const looksStructured =
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"));
  if (!looksStructured) return value;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return value;
  }
}

export function readRow<T>(row: Row): T {
  const output: Row = {};
  for (const [key, value] of Object.entries(row)) {
    output[key] = normaliseValue(key, value);
  }
  return output as T;
}

export function readRows<T>(rows: Row[]): T[] {
  return rows.map((row) => readRow<T>(row));
}

/** Convenience alias for a single row read. */
export function readingRow<T>(row: Row): T {
  return readRow<T>(row);
}
