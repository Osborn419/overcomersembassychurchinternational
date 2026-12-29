/**
 * Public-page metadata tests.
 *
 * The rule the helper exists to enforce: every indexable page declares an
 * absolute canonical URL derived from `siteUrl()` — never a hard-coded domain —
 * and mirrors its title, description and artwork into Open Graph and Twitter,
 * so a shared link previews the page itself and not the site default. It also
 * pins the honesty rule: the helper adds metadata only, and a description that
 * was not supplied is omitted everywhere rather than filled with boilerplate.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { CHURCH } from "./church";
import { absoluteUrl, publicPageMetadata, SOCIAL_IMAGE } from "./site-metadata";

/**
 * Every indexable public page and the file that declares its metadata.
 *
 * This list is the contract: a page added here and left without a canonical
 * URL fails the test below, and a page removed from the site must be removed
 * here too. Pages that intentionally declare their own metadata (the Head
 * Pastor's biography, which is dynamic, and the detail routes, which build it
 * from the record) are listed as "own".
 */
const INDEXABLE_PUBLIC_PAGES: ReadonlyArray<{ path: string; file: string }> = [
  { path: "/", file: "../app/(site)/page.tsx" },
  { path: "/about", file: "../app/(site)/about/page.tsx" },
  { path: "/services", file: "../app/(site)/services/page.tsx" },
  { path: "/ministries", file: "../app/(site)/ministries/page.tsx" },
  { path: "/branches", file: "../app/(site)/branches/page.tsx" },
  { path: "/events", file: "../app/(site)/events/page.tsx" },
  { path: "/sermons", file: "../app/(site)/sermons/page.tsx" },
  { path: "/academy", file: "../app/(site)/academy/page.tsx" },
  { path: "/visit", file: "../app/(site)/visit/page.tsx" },
  { path: "/giving", file: "../app/(site)/giving/page.tsx" },
  { path: "/contact", file: "../app/(site)/contact/page.tsx" },
  { path: "/faq", file: "../app/(site)/faq/page.tsx" },
  { path: "/help", file: "../app/(site)/help/page.tsx" },
  { path: "/live", file: "../app/(site)/live/page.tsx" },
  { path: "/testimonies", file: "../app/(site)/testimonies/page.tsx" },
  { path: "/legal/privacy", file: "../app/(site)/legal/privacy/page.tsx" },
  { path: "/legal/terms", file: "../app/(site)/legal/terms/page.tsx" },
];

test("every indexable public page declares a canonical URL", async () => {
  for (const page of INDEXABLE_PUBLIC_PAGES) {
    const source = await readFile(new URL(page.file, import.meta.url), "utf8");
    const declaresCanonical =
      source.includes("publicPageMetadata(") || source.includes("alternates: { canonical:");
    assert.ok(
      declaresCanonical,
      `${page.path} must declare a canonical URL (via publicPageMetadata or alternates)`,
    );
  }
});

test("the dynamic detail routes build canonical metadata from the record", async () => {
  for (const file of [
    "../app/(site)/events/[slug]/page.tsx",
    "../app/(site)/sermons/[slug]/page.tsx",
    "../app/(site)/academy/[slug]/page.tsx",
  ]) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.ok(
      source.includes("publicPageMetadata("),
      `${file} must build its metadata through publicPageMetadata`,
    );
    assert.ok(
      source.includes("path: `/"),
      `${file} must derive its canonical path from the slug`,
    );
  }
});

test("the private areas are never indexed by page metadata", async () => {
  // Sign-in and registration are forms, not content; the prayer form and the
  // leaderboard are additionally disallowed in robots.txt. This pins the meta.
  const register = await readFile(new URL("../app/(auth)/register/page.tsx", import.meta.url), "utf8");
  assert.ok(register.includes("robots: { index: false, follow: false }"));
  const login = await readFile(new URL("../app/(auth)/login/page.tsx", import.meta.url), "utf8");
  assert.ok(login.includes("robots: { index: false, follow: false }"));
  const prayer = await readFile(new URL("../app/(site)/prayer/page.tsx", import.meta.url), "utf8");
  assert.ok(prayer.includes("index: false"));
  const leaderboard = await readFile(new URL("../app/(site)/leaderboard/page.tsx", import.meta.url), "utf8");
  assert.ok(leaderboard.includes("index: false"));
});

const TEST_ORIGIN = "https://www.example.org";

/**
 * `siteUrl()` reads the environment on every call, so a test can point it at a
 * fixed origin and restore it afterwards. Nothing else in the module caches it.
 */
function withSiteUrl<T>(value: string, run: () => T): T {
  const previous = process.env.NEXT_PUBLIC_SITE_URL;
  process.env.NEXT_PUBLIC_SITE_URL = value;
  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = previous;
  }
}

test("absoluteUrl joins paths onto the configured origin", () => {
  withSiteUrl(TEST_ORIGIN, () => {
    assert.equal(absoluteUrl("/about"), `${TEST_ORIGIN}/about`);
    assert.equal(absoluteUrl("/"), `${TEST_ORIGIN}/`);
    assert.equal(absoluteUrl("/events/watchnight-service"), `${TEST_ORIGIN}/events/watchnight-service`);
  });
});

test("a trailing slash on the configured origin is normalised away", () => {
  withSiteUrl(`${TEST_ORIGIN}/`, () => {
    assert.equal(absoluteUrl("/about"), `${TEST_ORIGIN}/about`);
  });
});

test("page metadata carries an absolute canonical, description and social mirrors", () => {
  withSiteUrl(TEST_ORIGIN, () => {
    const metadata = publicPageMetadata({
      title: "About the Church",
      description: "Who the church is.",
      path: "/about",
    });

    assert.equal(metadata.alternates?.canonical, `${TEST_ORIGIN}/about`);
    assert.equal(metadata.description, "Who the church is.");
    assert.equal(metadata.title, "About the Church");

    const og = metadata.openGraph!;
    assert.equal(og.url, `${TEST_ORIGIN}/about`);
    assert.equal(og.title, "About the Church");
    assert.equal(og.description, "Who the church is.");
    assert.equal(og.siteName, CHURCH.name);
    assert.equal((og as Record<string, unknown>).type, "website");
    assert.equal((og as Record<string, unknown>).locale, "en_GH");
    assert.deepEqual(og.images, [
      { url: SOCIAL_IMAGE.url, width: 1200, height: 630, alt: `${CHURCH.name} — ${CHURCH.motto}` },
    ]);

    const twitter = metadata.twitter! as Record<string, unknown>;
    assert.equal(twitter.card, "summary_large_image");
    assert.equal(twitter.title, "About the Church");
    assert.equal(twitter.description, "Who the church is.");
    assert.deepEqual(twitter.images, [SOCIAL_IMAGE.url]);
  });
});

test("the canonical URL is never a hard-coded domain", () => {
  // A different origin must change every absolute URL the helper emits —
  // pinning this keeps a rename or a custom domain a one-value change.
  withSiteUrl("https://overcomers.example", () => {
    const metadata = publicPageMetadata({ title: "Giving", description: "d", path: "/giving" });
    assert.equal(metadata.alternates?.canonical, "https://overcomers.example/giving");
    assert.equal(metadata.openGraph!.url, "https://overcomers.example/giving");
  });
});

test("titleAbsolute suppresses the site-name suffix for the home page", () => {
  const metadata = publicPageMetadata({
    title: `${CHURCH.name} — ${CHURCH.motto}`,
    description: "Home.",
    path: "/",
    titleAbsolute: true,
  });
  assert.deepEqual(metadata.title, { absolute: `${CHURCH.name} — ${CHURCH.motto}` });
});

test("an absent description is omitted, not invented", () => {
  const metadata = publicPageMetadata({ title: "A teaching", path: "/academy/a-teaching" });
  assert.equal(metadata.description, undefined);
  assert.equal("description" in metadata.openGraph!, false);
  assert.equal("description" in metadata.twitter!, false);
});

test("a page with its own artwork overrides the shared image", () => {
  const metadata = publicPageMetadata({
    title: "Programme",
    description: "A programme.",
    path: "/events/programme",
    image: "/brand/oeci-mark.svg",
    imageAlt: "The programme poster",
  });
  assert.deepEqual(metadata.openGraph!.images, [
    { url: "/brand/oeci-mark.svg", width: 1200, height: 630, alt: "The programme poster" },
  ]);
  assert.deepEqual(metadata.twitter!.images, ["/brand/oeci-mark.svg"]);
});

test("a noindex page passes robots through untouched", () => {
  const metadata = publicPageMetadata({
    title: "Prayer Request",
    path: "/prayer",
    robots: { index: false, follow: true },
  });
  assert.deepEqual(metadata.robots, { index: false, follow: true });
});

test("an article page declares its Open Graph type", () => {
  const metadata = publicPageMetadata({
    title: "A message",
    path: "/sermons/a-message",
    type: "article",
  });
  assert.equal((metadata.openGraph as Record<string, unknown>).type, "article");
});
