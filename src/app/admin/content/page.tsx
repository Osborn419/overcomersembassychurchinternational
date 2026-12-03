import { requireAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { parseJsonValue, readRows } from "@/lib/db/normalise";
import { Badge, Notice } from "@/components/ui";
import { PageForm } from "@/components/admin/content-forms";
import { formatInTimezone } from "@/lib/academy/periods";
import type { Block } from "@/lib/blocks";

export const metadata = { title: "Website content" };
export const dynamic = "force-dynamic";

function blocksToText(blocks: unknown): string {
  const parsed = parseJsonValue(blocks);
  const list: Block[] = Array.isArray(parsed) ? (parsed as Block[]) : [];
  return list
    .map((block) => {
      switch (block.type) {
        case "h2":
          return `## ${block.text}`;
        case "h3":
          return `### ${block.text}`;
        case "quote":
          return `> ${block.text}`;
        case "note":
          return `!note ${block.text}`;
        case "ul":
          return block.items.map((item) => `- ${item}`).join("\n");
        default:
          return "text" in block ? block.text : "";
      }
    })
    .join("\n\n");
}

export default async function ContentAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ slug?: string }>;
}) {
  await requireAdmin("content.manage");
  const params = await searchParams;

  const pages = readRows<{
    slug: string;
    title: string;
    excerpt: string | null;
    body: unknown;
    content_status: string;
    is_published: boolean;
    updated_at: string;
  }>(
    await q(
      `SELECT slug, title, excerpt, body, content_status, is_published, updated_at
         FROM pages
        ORDER BY CASE slug
                   WHEN 'home' THEN 0 WHEN 'about' THEN 1 WHEN 'vision' THEN 2
                   WHEN 'pastor' THEN 3 WHEN 'ministries' THEN 4 WHEN 'services' THEN 5
                   WHEN 'visit' THEN 6 WHEN 'contact' THEN 7 WHEN 'giving' THEN 8
                   WHEN 'privacy' THEN 90 WHEN 'terms' THEN 91 ELSE 50
                 END ASC, title ASC`,
    ),
  );

  const selected = pages.find((page) => page.slug === params.slug) ?? pages[0];

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-ink">Website content</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-stone">
          Edit the words on the public pages. Anything marked as a working draft is visibly labelled on
          the website so no unconfirmed statement is presented as church doctrine.
        </p>
      </header>

      <Notice tone="info" title="Accuracy matters">
        Only mark a page verified when the Head Pastor or an authorised leader has confirmed the
        wording. Never publish guessed addresses, schedules or beliefs.
      </Notice>

      <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
        <nav className="card h-fit overflow-hidden">
          <p className="border-b border-line px-4 py-3 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-stone/70">
            Pages ({pages.length})
          </p>
          <ul className="divide-y divide-line">
            {pages.map((page) => (
              <li key={page.slug}>
                <a
                  href={`/admin/content?slug=${page.slug}`}
                  className={`block px-4 py-2.5 text-[12.5px] hover:bg-mist ${
                    selected?.slug === page.slug ? "bg-mist font-semibold text-ink" : "text-ink/80"
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate">{page.title}</span>
                    <Badge tone={page.content_status === "verified" ? "success" : "pending"}>
                      {page.content_status === "verified" ? "✓" : "draft"}
                    </Badge>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {selected ? (
          <section className="card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div>
                <h2 className="text-[13px] font-semibold text-ink">{selected.title}</h2>
                <p className="text-[11px] text-stone">
                  /{selected.slug} · updated {formatInTimezone(selected.updated_at)}
                </p>
              </div>
              <a
                href={`/${selected.slug === "home" ? "" : selected.slug}`}
                target="_blank"
                rel="noreferrer"
                className="text-[11.5px] font-semibold text-gold-deep hover:underline"
              >
                View live page ↗
              </a>
            </div>
            <PageForm
              key={selected.slug}
              page={{
                slug: selected.slug,
                title: selected.title,
                excerpt: selected.excerpt,
                body: blocksToText(selected.body),
                contentStatus: selected.content_status,
              }}
            />
          </section>
        ) : (
          <section className="card p-8 text-center text-[12.5px] text-stone">No pages found.</section>
        )}
      </div>
    </div>
  );
}
