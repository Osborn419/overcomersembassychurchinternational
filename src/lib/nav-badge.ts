/**
 * Count badges in the portal navigation.
 *
 * Pure and framework-free so the rendering rules can be tested without a browser:
 * which counts earn a badge, how they are shortened, and what a screen reader is
 * told. The shell renders the result; the layout supplies the count.
 */

/** Beyond this the badge stops being a number and becomes an order of magnitude. */
export const MAX_BADGE_COUNT = 99;

/** Text for a badge, or `null` when nothing should be drawn. */
export function badgeText(count: number | null | undefined): string | null {
  if (typeof count !== "number" || !Number.isFinite(count)) return null;
  const whole = Math.floor(count);
  if (whole <= 0) return null;
  return whole > MAX_BADGE_COUNT ? `${MAX_BADGE_COUNT}+` : String(whole);
}

/**
 * What assistive technology hears. A bare "3" next to "Contact messages" says
 * nothing about what is being counted, so the noun is spelled out.
 */
export function badgeLabel(count: number | null | undefined, noun = "unread"): string | null {
  const text = badgeText(count);
  if (!text) return null;
  const whole = Math.floor(count as number);
  return whole > MAX_BADGE_COUNT ? `${MAX_BADGE_COUNT} or more ${noun}` : `${whole} ${noun}`;
}
