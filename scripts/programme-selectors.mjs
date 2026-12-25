/**
 * The selector for the homepage spotlight, in one place.
 *
 * The component's test id was renamed from `next-programme` to
 * `home-featured-programme` when the approved programme cards shipped, and three
 * browser scripts kept querying the old name — the mobile layout workflow then
 * reported "the homepage band has no next-programme spotlight" against a band that
 * was rendering perfectly well. `src/lib/site/programme-selectors.test.ts` now fails
 * if this file and `src/components/site/programme-strip.tsx` ever drift apart again.
 */
export const SPOTLIGHT_SELECTOR = '[data-testid="home-featured-programme"]';
export const BAND_SELECTOR = '[data-testid="home-programme-band"]';
export const SPOTLIGHT_CARD_SELECTOR = '[data-testid="home-programme-card"]';
