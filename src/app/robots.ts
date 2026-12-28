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
 *   /prayer                     — a submission form, nothing to index
 *   /academy/attempt, /result   — per-user pages
 *
 * Authentication is enforced separately. Let bots fetch the informational
 * /leaderboard page so they can see its noindex directive and update old results.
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
