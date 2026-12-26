/**
 * The public biography page on a deployment with no database.
 *
 * The failure this guards against reached a real Vercel Preview as a 500 on
 * `/about/pastor`: the page asked the published-sections query, the driver refused
 * ("Preview deployments are read-only: no database is connected"), and a public
 * page died. Three things must now hold, and each has a test here:
 *
 *   1. In database-free Preview mode the query is never reached, nothing is thrown,
 *      and the page gets an empty list so it can render its honest panel.
 *   2. That empty list is genuinely empty — `DRAFT_SECTIONS` is never substituted,
 *      because unapproved wording about a living person must not be served from a
 *      path that skipped approval.
 *   3. Anywhere with a database, the published-sections read happens and any error
 *      it raises is left alone. A production failure must stay a failure.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { loadPublicBiography } from "./public-page";
import { previewContentMode } from "../preview-mode";
import { DRAFT_SECTIONS } from "./source";
import type { Section } from "./store";

const ROOT = process.cwd();
const PAGE = join(ROOT, "src/app/(site)/about/pastor/page.tsx");

const published: Section = {
  id: "s1",
  key: "who-he-is",
  kind: "chapter",
  heading: "Who he is",
  body: "Prophet Robert Darko Frimpong is the founder of Overcomers Embassy Church International.",
  sortOrder: 1,
  state: "published",
  factRefs: ["BF-01"],
  approvedAt: "2026-12-01T10:00:00Z",
  publishedAt: "2026-12-01T10:05:00Z",
  approvalNote: null,
  approvedBy: "owner",
  revision: 3,
  updatedAt: "2026-12-01T10:05:00Z",
};

const PREVIEW_ENV = { VERCEL_ENV: "preview" } as const;
const PRODUCTION_ENV = { VERCEL_ENV: "production", DATABASE_URL: "postgres://prod/db" } as const;

test("database-free Preview never reaches the database", async () => {
  let calls = 0;
  const result = await loadPublicBiography({
    preview: true,
    list: async () => {
      calls += 1;
      throw new Error("should not be called");
    },
  });
  assert.equal(calls, 0, "the published-sections query was reached in preview mode");
  assert.equal(result.preview, true);
  assert.deepEqual(result.sections, []);
});

test("the preview decision comes from previewContentMode, not a local guess", async () => {
  let calls = 0;
  const list = async () => {
    calls += 1;
    return [published];
  };

  const preview = await loadPublicBiography({ env: PREVIEW_ENV, list });
  assert.equal(preview.preview, true);
  assert.equal(calls, 0);
  assert.equal(previewContentMode(PREVIEW_ENV), true, "the module and the test agree on the condition");

  const production = await loadPublicBiography({ env: PRODUCTION_ENV, list });
  assert.equal(production.preview, false);
  assert.equal(calls, 1, "a deployment with a database must read the published sections");
  assert.deepEqual(production.sections, [published]);
});

test("a preview given a database uses it rather than the empty state", async () => {
  let calls = 0;
  const result = await loadPublicBiography({
    env: { VERCEL_ENV: "preview", DATABASE_URL: "postgres://preview/db" },
    list: async () => {
      calls += 1;
      return [published];
    },
  });
  assert.equal(result.preview, false);
  assert.equal(calls, 1);
  assert.equal(result.sections.length, 1);
});

test("preview mode never falls back to the drafted wording", async () => {
  const { sections } = await loadPublicBiography({ preview: true });
  assert.ok(DRAFT_SECTIONS.length > 0, "the drafts exist — the point is that they are not served");
  for (const draft of DRAFT_SECTIONS) {
    assert.ok(
      !sections.some((section) => section.body === draft.body),
      `draft wording for "${draft.key}" reached the public page`,
    );
  }
  assert.equal(sections.length, 0, "preview mode must return no sections at all");
});

test("a production database failure is not suppressed", async () => {
  const failure = new Error("Preview deployments are read-only: no database is connected.");
  await assert.rejects(
    loadPublicBiography({ preview: false, list: async () => Promise.reject(failure) }),
    /read-only: no database is connected/,
  );
});

test("the page itself asks previewContentMode in both entry points and imports no drafts", () => {
  const source = readFileSync(PAGE, "utf8");
  // Strip block comments and line comments so the prose above the code cannot
  // satisfy or break these checks.
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*"))
    .join("\n");

  assert.ok(code.includes("@/lib/preview-mode"), "the page must import previewContentMode");
  assert.ok(code.includes("previewContentMode()"), "the page must call previewContentMode()");

  const metadataStart = code.indexOf("export async function generateMetadata");
  const componentStart = code.indexOf("export default async function");
  assert.ok(metadataStart >= 0 && componentStart > metadataStart, "both entry points must exist");
  const metadata = code.slice(metadataStart, componentStart);
  const component = code.slice(componentStart);

  for (const [name, part] of [["generateMetadata", metadata], ["PastorBiographyPage", component]]) {
    assert.ok(part.includes("previewContentMode()"), `${name} does not check preview mode`);
    assert.ok(part.includes("loadPublicBiography("), `${name} does not read through loadPublicBiography`);
  }

  assert.ok(!code.includes("@/lib/pastor/source"), "the page must not import the draft source");
  assert.ok(!code.includes("DRAFT_SECTIONS"), "the page must never reference DRAFT_SECTIONS");
  assert.ok(!code.includes("listPublishedSections"), "the page must not call the query directly any more");
  assert.ok(!code.includes(".catch("), "errors from the read must not be swallowed");
});

test("the preview panel explains the deployment without inventing biography", () => {
  const source = readFileSync(PAGE, "utf8");
  assert.ok(source.includes("Read-only preview"), "the preview state has no label of its own");
  assert.ok(
    source.includes("read-only preview of the site with no database"),
    "no explanation of the preview deployment",
  );
  assert.ok(source.includes("Nothing unapproved is shown in its place"));
});
