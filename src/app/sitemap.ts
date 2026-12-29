import type { MetadataRoute } from "next";

import { getEvents, getSermons, getTeachings } from "@/lib/content";
import { mergeProgrammes } from "@/lib/programmes";
import { siteUrl } from "@/lib/env";

/**
 * XML sitemap for the public site.
 *
 * Every URL is built from `siteUrl()`, which resolves
 * `NEXT_PUBLIC_SITE_URL` → Vercel's production URL → localhost. The domain is
 * therefore never hard-coded and never invented here; see `src/lib/env.ts`.
 *
 * Only genuinely public, indexable pages are listed:
 *
 *   • the fixed marketing pages below
 *   • the Head Pastor's biography page — listed because the page itself is public
 *     and carries only approved wording; it declares its own noindex while the
 *     wording is still awaiting approval
 *   • the Live page (a public page with no personal data)
 *   • the published FAQ and published testimonies
 *   • published sermons (`is_published = true`)
 *   • published events (`is_published = true`)
 *   • academy teachings
 *
 * Deliberately excluded — these must not be crawled:
 *
 *   • /portal, /admin, /account and everything under them (auth-gated; also
 *     covered by an `X-Robots-Tag: noindex` header from middleware)
 *   • /leaderboard — information page for member-only rankings
 *   • /prayer — a submission form, nothing to index
 *   • /academy/attempt/* and /academy/result/* — per-user pages
 *
 * An unpublished or failed database read yields an empty list rather than an
 * exception, so a transient database problem can never take the sitemap — and
 * therefore crawl health — down with it.
 */
/*
 * Resolved per request, deliberately.
 *
 * With ISR the sitemap is prerendered during `next build`. If the build machine
 * cannot reach the database — which is normal in a CI container that builds
 * before the database exists — the published sermon, programme and teaching URLs
 * are silently baked out and the file lists only the static routes. Making it
 * dynamic guarantees the sitemap reflects what is published *now*.
 *
 * The cost is one set of indexed queries per crawl, on a file crawlers fetch
 * rarely. A CDN in front of it can cache the response.
 */
export const dynamic = "force-dynamic";

type Entry = MetadataRoute.Sitemap[number];

/** Public static routes, with the priority and change cadence each deserves. */
const STATIC_ROUTES: ReadonlyArray<{
  path: string;
  priority: number;
  changeFrequency: Entry["changeFrequency"];
}> = [
  { path: "/", priority: 1.0, changeFrequency: "weekly" },
  { path: "/about", priority: 0.8, changeFrequency: "monthly" },
  { path: "/about/pastor", priority: 0.8, changeFrequency: "monthly" },
  { path: "/services", priority: 0.9, changeFrequency: "monthly" },
  { path: "/events", priority: 0.9, changeFrequency: "weekly" },
  { path: "/sermons", priority: 0.9, changeFrequency: "weekly" },
  { path: "/audio", priority: 0.8, changeFrequency: "weekly" },
  { path: "/live", priority: 0.9, changeFrequency: "weekly" },
  { path: "/faq", priority: 0.6, changeFrequency: "monthly" },
  { path: "/testimonies", priority: 0.5, changeFrequency: "monthly" },
  { path: "/academy", priority: 0.8, changeFrequency: "monthly" },
  { path: "/ministries", priority: 0.7, changeFrequency: "monthly" },
  { path: "/branches", priority: 0.7, changeFrequency: "monthly" },
  { path: "/visit", priority: 0.7, changeFrequency: "monthly" },
  { path: "/giving", priority: 0.6, changeFrequency: "monthly" },
  { path: "/contact", priority: 0.6, changeFrequency: "monthly" },
  { path: "/help", priority: 0.6, changeFrequency: "monthly" },
  { path: "/legal/privacy", priority: 0.3, changeFrequency: "yearly" },
  { path: "/legal/terms", priority: 0.3, changeFrequency: "yearly" },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const url = (path: string) => `${base}${path === "/" ? "" : path}`;
  const now = new Date();

  const entries: MetadataRoute.Sitemap = STATIC_ROUTES.map((route) => ({
    url: url(route.path),
    lastModified: now,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));

  /** Never let one collection failure empty the whole sitemap. */
  const safely = async <T,>(load: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await load();
    } catch {
      return [];
    }
  };

  const [sermons, events, teachings] = await Promise.all([
    safely(() => getSermons()),
    safely(() => getEvents()),
    safely(() => getTeachings()),
  ]);

  for (const sermon of sermons) {
    if (!sermon.slug) continue;
    entries.push({
      url: url(`/sermons/${sermon.slug}`),
      lastModified: sermon.preachedOn ? new Date(sermon.preachedOn) : now,
      changeFrequency: "yearly",
      priority: 0.6,
    });
  }

  /*
   * Programme pages come from the same read model the pages render, so the
   * sitemap cannot advertise a draft, an unverified record or a duplicate of a
   * programme the church already confirmed.
   */
  for (const programme of mergeProgrammes({ events })) {
    if (!programme.slug) continue;
    entries.push({
      url: url(programme.href),
      lastModified: programme.startsAt ? new Date(programme.startsAt) : now,
      changeFrequency: "monthly",
      priority: 0.6,
    });
  }

  for (const teaching of teachings) {
    if (!teaching.slug) continue;
    entries.push({
      url: url(`/academy/${teaching.slug}`),
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.5,
    });
  }

  return entries;
}
