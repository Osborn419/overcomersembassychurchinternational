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
 * The church's official mark — a transparent vector trace of the supplied
 * artwork. White on dark grounds, near-black on light; never distorted.
 *
 * Prefer `<LogoMark />` from `@/components/brand/logo`, which inlines the mark so
 * it can inherit `currentColor`. This path is for the few places that need a URL
 * (the service worker precache, metadata).
 */
export const OFFICIAL_MARK = "/brand/oeci-mark.svg";
