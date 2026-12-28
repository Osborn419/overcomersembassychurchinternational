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
 * The original full in-site mark, restored from `main`. Prefer `<LogoMark />`
 * from `@/components/brand/logo`, which inlines the same traced geometry and
 * inherits `currentColor`. This URL is for metadata and the service worker.
 */
export const OFFICIAL_MARK = "/brand/oeci-mark.svg";

/** Full church lock-up (symbol + wordmark), for print, email and partner use. */
export const OFFICIAL_LOCKUP = "/brand/oeci-logo.svg";

/**
 * PR #38's traced standalone square icon for search-engine structured data.
 * It is separate from the full lock-up and from `/og-image.jpg`.
 */
export const ORGANISATION_LOGO = "/icons/icon-512.png";
