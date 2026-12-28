/**
 * Single registry of church photography paths.
 *
 * Every page references assets through this file, never with a hard-coded path.
 *
 * **The church has confirmed it holds permission to publish every photograph it
 * supplied**, so genuine portraits of the Head Pastor and photographs of the
 * congregation are published — see `docs/ASSETS.md`. Photographs of people sit
 * behind the environment gate in `src/middleware.ts` so that an accidental deploy
 * without the gate open serves nothing, rather than relying on every call site to
 * remember.
 *
 * No stock photograph and no generated person is used anywhere to stand in for this
 * church. Where a frame is still waiting on material, it says so.
 */

/**
 * The standalone OECI symbol — the church's mark alone, with no wordmark, no
 * tile and no background. Transparent, so it sits on any surface; drawn in the
 * icon-safe gold so a browser tab is legible in either theme.
 *
 * This is the file for site identity only (favicon, PWA, structured data). The
 * full lock-up with the church's name is `/brand/oeci-logo.svg`; the landscape
 * social artwork is `/og-image.jpg`. They are not interchangeable.
 *
 * Prefer `<LogoMark />` from `@/components/brand/logo`, which inlines the mark so
 * it can inherit `currentColor`. This path is for the few places that need a URL
 * (the service worker precache, metadata).
 */
export const OFFICIAL_MARK = "/brand/oeci-symbol.svg";

/** Full church lock-up (symbol + wordmark), for print, email and partner use. */
export const OFFICIAL_LOCKUP = "/brand/oeci-logo.svg";

/** Square raster logo for search-engine structured data. */
export const ORGANISATION_LOGO = "/icons/oeci-logo-512.png";
