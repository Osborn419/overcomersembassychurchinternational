import type { NextConfig } from "next";

/**
 * Security headers applied to every response.
 * A strict Content-Security-Policy is intentionally issued from middleware
 * (per-request nonce for our own inline bootstrap script) — see src/middleware.ts.
 */
/*
 * Transport security is a production-only concern: sending
 * `Strict-Transport-Security` from an http:// preview would pin browsers to a
 * scheme the preview does not serve. It is therefore emitted only when the build
 * is a production build on the real domain (`OECI_PUBLIC_PHOTOGRAPHS=1` marks the
 * public site; see docs/OPERATIONS.md). HSTS carries no risk of conflicting with
 * CSP — they govern different things.
 */
const isPublicProductionBuild =
  process.env.NODE_ENV === "production" && process.env.OECI_PUBLIC_PHOTOGRAPHS === "1";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  /*
   * Clickjacking is enforced by the CSP `frame-ancestors` directive in
   * middleware, which is the modern control. `X-Frame-Options` is added as well
   * for older browsers that do not implement CSP Level 2. It is deliberately
   * SAMEORIGIN rather than DENY so it agrees with `frame-ancestors 'self'`
   * instead of contradicting it: DENY would block the site from framing itself,
   * which the CSP explicitly permits, and a preview host allowed by CSP would
   * then be refused by the legacy header.
   */
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(self), payment=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  /*
   * Cross-Origin-Resource-Policy blocks other sites from embedding our
   * subresources (images, fonts) as their own. `same-origin` is correct here
   * because the application serves everything itself.
   */
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

/*
 * HSTS policy — deliberately conservative.
 *
 * `includeSubDomains` is a two-year commitment: once a browser sees it, it
 * refuses to load ANY subdomain of this domain over http for 63072000 seconds,
 * and there is no way to retract it early. If even one hostname —
 * mail., cdn., a staging record, an old cPanel subdomain — does not yet serve
 * valid TLS, that hostname becomes unreachable for those browsers and the church
 * cannot undo it by deploying a fix. The failure is invisible until users report
 * it, because the request never leaves the browser.
 *
 * HTTPS coverage for every subdomain of the church's domain is not confirmed, so
 * the first release ships the narrow policy:
 *
 *   max-age=15552000 (180 days), no includeSubDomains, no preload
 *
 * That still protects every visitor to the apex and www from protocol downgrade
 * and cookie theft, and it is fully reversible: six months after removing the
 * header, browsers forget the pin entirely.
 *
 * To widen it later, once TLS is confirmed on every subdomain, set
 * `OECI_HSTS_MAX_AGE` and `OECI_HSTS_INCLUDE_SUBDOMAINS` explicitly. `preload`
 * is intentionally not implemented — submitting to the preload list is a
 * one-way decision that should be taken deliberately, not by a deploy.
 */
const HSTS_DEFAULT_MAX_AGE = 15552000; // 180 days
const hstsMaxAge = (() => {
  const raw = Number(process.env.OECI_HSTS_MAX_AGE);
  if (Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  return HSTS_DEFAULT_MAX_AGE;
})();
const hstsIncludeSubDomains = process.env.OECI_HSTS_INCLUDE_SUBDOMAINS === "1";

if (isPublicProductionBuild) {
  securityHeaders.push({
    key: "Strict-Transport-Security",
    value: hstsIncludeSubDomains
      ? `max-age=${hstsMaxAge}; includeSubDomains`
      : `max-age=${hstsMaxAge}`,
  });
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Each preview generation builds into its own output directory so that no
  // build can ever overwrite the dist a running preview is serving from.
  //   default                      -> .next            (port 4200 fallback)
  //   THEME_CHECK_DIST=1           -> .next-themecheck (port 4400 baseline)
  //   PREMIUM_DIST=1               -> .next-premium    (port 4500 premium)
  distDir:
    process.env.FINAL_DIST === "1"
      ? ".next-final"
      : process.env.PREMIUM_DIST === "1"
        ? ".next-premium"
        : process.env.THEME_CHECK_DIST === "1"
          ? ".next-themecheck"
          : ".next",
  poweredByHeader: false,
  compress: true,
  // PGlite is WASM + worker based; keep it out of the webpack bundle.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // PGlite ships WASM + FS shims; bundling it breaks its internal path handling.

  experimental: {
    // Keep server action payloads small; uploads go through storage adapters.
    serverActions: { bodySizeLimit: "2mb" },
  },
  headers: async () => [
    { source: "/(.*)", headers: securityHeaders },
    {
      source: "/sw.js",
      headers: [
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Service-Worker-Allowed", value: "/" },
      ],
    },
    {
      source: "/manifest.webmanifest",
      headers: [{ key: "Content-Type", value: "application/manifest+json" }],
    },
  ],
  images: {
    formats: ["image/avif", "image/webp"],
  },
};

export default nextConfig;
