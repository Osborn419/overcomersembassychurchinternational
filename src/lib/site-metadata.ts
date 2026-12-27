/**
 * Public-page metadata, in one place.
 *
 * Every indexable page needs the same four things to be found and shared
 * correctly: a descriptive title, a description, a canonical URL, and social
 * preview metadata. Before this module each page did it by hand, so most had a
 * title and a description but no canonical URL and no per-page Open Graph
 * object — a shared link therefore previewed the site's default artwork and
 * description rather than the page it linked to, and a page reachable at more
 * than one path had no declared canonical.
 *
 * The origin is always `siteUrl()`: no page may hard-code a domain. The helper
 * only ever adds metadata; it never invents content.
 */
import type { Metadata } from "next";

import { CHURCH } from "@/lib/church";
import { siteUrl } from "@/lib/env";

/** The site's social artwork. Generated once, referenced everywhere. */
export const SOCIAL_IMAGE = {
  url: "/og-image.jpg",
  width: 1200,
  height: 630,
  alt: `${CHURCH.name} — ${CHURCH.motto}`,
} as const;

/** An absolute URL for a path, from `siteUrl()` — never a hard-coded origin. */
export function absoluteUrl(path: string): string {
  const base = siteUrl();
  if (path === "/") return `${base}/`;
  return `${base}${path}`;
}

export type PublicPageMetadata = {
  /** The page's own title. Without `titleAbsolute` the root template appends the church's short name. */
  title: string;
  /** Set to keep an exactly-worded title (the home page) without the suffix. */
  titleAbsolute?: boolean;
  /** One or two sentences, written for a search result and a shared link. */
  description?: string;
  /** The canonical path, e.g. `/about`. */
  path: string;
  /** Open Graph type. `article` for dated content, `profile` for a person. */
  type?: "website" | "article" | "profile";
  /** Overrides the shared social artwork when a page has its own image. */
  image?: string;
  /** Overrides the image's alt text with it. */
  imageAlt?: string;
  /** Pass `robots` only when the page must not be indexed. */
  robots?: Metadata["robots"];
};

/**
 * Metadata for one public page.
 *
 * `alternates.canonical` is absolute so the value is unambiguous in the rendered
 * HTML and in tests; `openGraph` and `twitter` carry the same title, description
 * and artwork so a shared link previews the page itself.
 */
export function publicPageMetadata(options: PublicPageMetadata): Metadata {
  const url = absoluteUrl(options.path);
  const image = options.image ?? SOCIAL_IMAGE.url;
  const imageAlt = options.imageAlt ?? SOCIAL_IMAGE.alt;
  const title = options.titleAbsolute ? { absolute: options.title } : options.title;

  return {
    title,
    ...(options.description ? { description: options.description } : {}),
    alternates: { canonical: url },
    openGraph: {
      type: options.type ?? "website",
      siteName: CHURCH.name,
      title: options.title,
      ...(options.description ? { description: options.description } : {}),
      url,
      locale: "en_GH",
      images: [
        {
          url: image,
          width: SOCIAL_IMAGE.width,
          height: SOCIAL_IMAGE.height,
          alt: imageAlt,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: options.title,
      ...(options.description ? { description: options.description } : {}),
      images: [image],
    },
    ...(options.robots ? { robots: options.robots } : {}),
  };
}
