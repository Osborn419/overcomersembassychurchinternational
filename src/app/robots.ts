import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/env";

/**
 * robots.txt for the public site.
 *
 * The origin comes from `siteUrl()` — never a hard-coded or invented domain.
 *
 * Everything is crawlable except the areas that must never appear in a search
 * index:
 *
 *   /portal, /admin, /account  — authenticated member and staff data
 *   /api                        — JSON endpoints and the dev session route
 *   /leaderboard                — participation records about named members
 *   /prayer                     — a submission form, nothing to index
 *   /academy/attempt, /result   — per-user pages
 *
 * These are also blocked by an `X-Robots-Tag: noindex` header in middleware and
 * by the sign-in redirect, so a crawler that ignores robots.txt still cannot
 * index the content. robots.txt is a request; the header is the enforcement.
 */
export const revalidate = 3600;

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/portal",
          "/admin",
          "/account",
          "/api/",
          "/leaderboard",
          "/prayer",
          "/academy/attempt",
          "/academy/result",
        ],
      },
    ],
    sitemap: `${siteUrl()}/sitemap.xml`,
    host: siteUrl(),
  };
}
