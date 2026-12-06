/**
 * Presentation helper for the supplied sermon notes.
 *
 * The notes arrive as one stored `summary` string. The first line is provenance
 * ("AI-generated summary of the service…") and is kept in the database but not
 * displayed on the page, which states the same provenance in its own words where
 * a reader will see it. Everything after it is the substance of the note.
 *
 * This only splits on blank lines. It never edits, reorders or truncates the
 * text — the church supplied it, and what is shown must be what was supplied.
 */
export function noteParts(summary: string | null): { lead: string; blocks: string[] } {
  if (!summary) return { lead: "", blocks: [] };
  const lines = summary.split("\n").map((line) => line.trim());
  const body = lines.filter((line) => line.length > 0 && !line.startsWith("AI-generated summary"));
  return { lead: body[0] ?? "", blocks: body.slice(1) };
}
