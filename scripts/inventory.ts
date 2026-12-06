/**
 * Read-only content inventory for the OECI review build.
 *
 * Opens a COPY of the demo database (never the live one), lists every row that
 * could be published, and reports the publication state of each. It performs no
 * writes. Run: PGLITE_DATA_DIR=/tmp/inv-db node scripts/inventory.ts
 */
import { PGlite } from "@electric-sql/pglite";

const dir = process.env.PGLITE_DATA_DIR;
if (!dir) throw new Error("PGLITE_DATA_DIR is required");

const db = new PGlite(dir);

async function count(sql: string, params: unknown[] = []) {
  const r = await db.query<{ n: number }>(sql, params);
  return Number(r.rows[0]?.n ?? 0);
}

async function rows<T>(sql: string) {
  const r = await db.query<T>(sql);
  return r.rows;
}

async function main() {
  console.log("\n=== SERMONS ===");
  const sermons = await rows<{
    slug: string; title: string; preached_on: string | null; is_published: boolean;
    preacher: string | null; media_status: string;
    len: number; scripture: string[] | null;
  }>(`
    SELECT slug, title, preached_on, is_published, preacher, media_status,
           COALESCE(length(summary), 0) AS len, scripture_refs AS scripture
      FROM sermons ORDER BY preached_on DESC NULLS LAST`);
  for (const s of sermons) {
    console.log(
      `  [${s.is_published ? "PUBLISHED " : "unpublished"}] ${s.preached_on ?? "----"} ` +
      `"${s.title}"  summary:${s.len}ch preacher:${s.preacher ?? "none"} ` +
      `media:${s.media_status} scripture:${(s.scripture ?? []).join("|") || "none"}`,
    );
  }
  console.log(`  total: ${sermons.length}, published: ${sermons.filter((s) => s.is_published).length}`);

  console.log("\n=== EVENTS ===");
  const events = await rows<{
    slug: string; title: string; starts_at: string | null; is_published: boolean;
    content_status: string; category: string | null;
  }>(`
    SELECT slug, title, starts_at, is_published, content_status, category
      FROM events ORDER BY starts_at ASC NULLS LAST`);
  for (const e of events) {
    console.log(
      `  [${e.is_published ? "PUBLISHED " : "unpublished"}] ${e.starts_at ?? "----------"} ` +
      `"${e.title}" status:${e.content_status} cat:${e.category ?? "-"}`,
    );
  }

  console.log("\n=== ANNOUNCEMENTS ===");
  const ann = await rows<{
    title: string; is_published: boolean; category: string | null; publish_at: string | null;
  }>(`SELECT title, is_published, category, publish_at FROM announcements ORDER BY publish_at DESC NULLS LAST`);
  for (const a of ann) {
    console.log(`  [${a.is_published ? "PUBLISHED " : "unpublished"}] ${a.publish_at ?? "----------"} "${a.title}" cat:${a.category ?? "-"}`);
  }

  console.log("\n=== TEACHINGS (Academy) ===");
  const teach = await rows<{
    slug: string; title: string; is_published: boolean; content_status: string | null; level: string | null;
  }>(`SELECT slug, title, is_published, content_status, level FROM teachings ORDER BY title`);
  for (const t of teach) {
    console.log(`  [${t.is_published ? "PUBLISHED " : "unpublished"}] level:${t.level ?? "-"} status:${t.content_status ?? "-"} "${t.title}"`);
  }

  console.log("\n=== QUIZZES ===");
  console.log("  quizzes:", await count("SELECT count(*) AS n FROM quizzes"),
    " published:", await count("SELECT count(*) AS n FROM quizzes WHERE is_published = true"));

  console.log("\n=== PAGES / BRANCHES / MEDIA ===");
  console.log("  pages:", await count("SELECT count(*) AS n FROM pages"),
    " published:", await count("SELECT count(*) AS n FROM pages WHERE is_published = true"));
  const pages = await rows<{ slug: string; title: string; is_published: boolean; content_status: string | null }>(
    "SELECT slug, title, is_published, content_status FROM pages ORDER BY slug");
  for (const p of pages) console.log(`    [${p.is_published ? "PUBLISHED " : "unpublished"}] ${p.slug} status:${p.content_status ?? "-"}`);
  const pageBodies = await rows<{ slug: string; len: number; body: string }>(
    "SELECT slug, COALESCE(length(body::text),0) AS len, body::text AS body FROM pages ORDER BY slug");
  for (const b of pageBodies) console.log(`    ${b.slug} body ${b.len}ch :: ${b.body.slice(0,90).replace(/\n/g," ")}`);
  console.log("  branches:", await count("SELECT count(*) AS n FROM branches"));
  console.log("  media links:", await count("SELECT count(*) AS n FROM media_links").catch(() => 0));

  await db.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
