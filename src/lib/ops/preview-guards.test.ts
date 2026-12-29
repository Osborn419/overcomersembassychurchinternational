/**
 * Public pages on a preview deployment with no database.
 *
 * `/about/pastor` was the page that failed loudly (a 500 with a digest on a real
 * Vercel Preview), but the same shape of bug sat behind three more public pages
 * added in the same release: the FAQ, the Live section and the testimony wall each
 * asked their store for rows, and the store asked the driver, and the driver refused
 * because a preview has no database.
 *
 * The fix belongs in the readers, not in each page: a preview has nothing to read,
 * so the honest answer is "nothing yet" — an empty list or no current stream — and
 * the pages render their own empty states. What must never happen is a fallback to
 * invented content: no draft FAQ answer, no manufactured "LIVE NOW", no fabricated
 * testimony.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { listPublishedFaqs } from "./faq";
import { currentStream, listStreams, recentRecordings, upcomingStreams } from "./live";
import { listPublicTestimonies } from "./testimonies";
import { previewContentMode } from "../preview-mode";

const ROOT = process.cwd();

/** Run a reader with the process in database-free preview mode, then restore it. */
async function inPreview<T>(run: () => Promise<T>): Promise<T> {
  const before = {
    VERCEL_ENV: process.env.VERCEL_ENV,
    DATABASE_URL: process.env.DATABASE_URL,
    POSTGRES_URL: process.env.POSTGRES_URL,
  };
  process.env.VERCEL_ENV = "preview";
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  try {
    assert.equal(previewContentMode(), true, "the test must actually be in preview mode");
    return await run();
  } finally {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("the FAQ page has nothing to show on a preview, and says so", async () => {
  const faqs = await inPreview(() => listPublishedFaqs());
  assert.deepEqual(faqs, []);
});

test("the Live section reports no stream on a preview rather than failing", async () => {
  const now = new Date("2026-12-03T09:00:00Z");
  assert.equal(await inPreview(() => currentStream(now)), null);
  assert.deepEqual(await inPreview(() => upcomingStreams(4, now)), []);
  assert.deepEqual(await inPreview(() => recentRecordings(4, now)), []);
  assert.deepEqual(await inPreview(() => listStreams()), []);
});

test("the testimony wall shows nothing on a preview — nothing is invented", async () => {
  const testimonies = await inPreview(() => listPublicTestimonies());
  assert.deepEqual(testimonies, []);
});

test("each reader checks preview mode before it builds a query", () => {
  const cases: Array<[string, string]> = [
    ["src/lib/ops/faq.ts", "export async function listPublishedFaqs"],
    ["src/lib/ops/live.ts", "export async function currentStream"],
    ["src/lib/ops/live.ts", "export async function upcomingStreams"],
    ["src/lib/ops/live.ts", "export async function recentRecordings"],
    ["src/lib/ops/live.ts", "export async function listStreams"],
    ["src/lib/ops/testimonies.ts", "export async function listPublicTestimonies"],
  ];
  for (const [path, marker] of cases) {
    const source = readFileSync(join(ROOT, path), "utf8");
    const start = source.indexOf(marker);
    assert.ok(start >= 0, `${path} no longer declares ${marker}`);
    const body = source.slice(start, source.indexOf("\n}\n", start));
    assert.ok(body.includes("previewContentMode()"), `${marker} does not check preview mode`);
  }
});

test("the guards are preview-only; nothing catches production database errors", () => {
  for (const path of ["src/lib/ops/faq.ts", "src/lib/ops/live.ts", "src/lib/ops/testimonies.ts"]) {
    const source = readFileSync(join(ROOT, path), "utf8");
    assert.ok(!/catch\s*\(/.test(source), `${path} swallows a database error`);
  }
});
