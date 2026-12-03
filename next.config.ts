import type { NextConfig } from "next";

/**
 * Security headers applied to every response.
 * A strict Content-Security-Policy is intentionally issued from middleware
 * (per-request nonce for our own inline bootstrap script) — see src/middleware.ts.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Frame protection is enforced by CSP `frame-ancestors` in middleware
  // (allows the preview host, blocks everyone else).
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(self), payment=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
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
