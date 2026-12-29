/** Stable slugs of the starter lessons seeded for demonstration, not approved doctrine. */
const SAMPLE_TEACHINGS = new Set([
  "foundations-of-faith",
  "overcoming-by-the-word",
  "character-before-platform",
  "leadership-in-the-embassy",
  "prayer-that-avails",
  "stewardship-of-time",
]);

// The seeded rows also say “verified”, so publication status or a series name
// cannot distinguish them from genuinely church-published lessons.
export function isSampleTeaching(slug: string): boolean {
  return SAMPLE_TEACHINGS.has(slug);
}
