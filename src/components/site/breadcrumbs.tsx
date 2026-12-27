/**
 * Breadcrumbs: one visible trail, one structured-data block.
 *
 * A visitor landing on an interior page from search needs to see where they are
 * in the site without scrolling to the footer; a search engine wants the same
 * answer as BreadcrumbList JSON-LD. Rendering both from one component means the
 * visible trail and the machine trail can never disagree.
 *
 * The trail each page passes is developer-authored — real sections the page
 * genuinely belongs to — never derived from the URL, so a deep link cannot
 * fabricate intermediate sections that do not exist.
 */
import Link from "next/link";

import { breadcrumbJsonLd } from "@/lib/structured-data";
import { JsonLd } from "./json-ld";

export type Crumb = { name: string; path: string };

export function Breadcrumbs({ trail }: { trail: readonly Crumb[] }) {
  const items: Crumb[] = [{ name: "Home", path: "/" }, ...trail];

  return (
    <>
      <nav aria-label="Breadcrumb" className="container-page pt-5">
        <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-muted">
          {items.map((item, index) => {
            const isLast = index === items.length - 1;
            return (
              <li key={item.path} className="flex items-center gap-1.5">
                {index > 0 && (
                  <span aria-hidden className="select-none text-muted/60">
                    /
                  </span>
                )}
                {isLast ? (
                  <span aria-current="page" className="font-medium text-fg-soft">
                    {item.name}
                  </span>
                ) : (
                  <Link
                    href={item.path}
                    className="underline-offset-4 transition-colors hover:text-fg hover:underline"
                  >
                    {item.name}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <JsonLd data={breadcrumbJsonLd(items)} />
    </>
  );
}
