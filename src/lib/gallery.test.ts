/**
 * Photograph gating tests.
 *
 * Regression tests for a launch-blocking bug: on a preview deployment the
 * pictures did not display. The cause was not a missing file, a wrong path or a
 * broken build — every asset was committed and every referenced filename matched
 * exactly. The cause was that TWO gates disagreed:
 *
 *   • `src/middleware.ts` refuses every `/images/people/` request (direct or via
 *     `/_next/image`) with 404 unless the build is authorised.
 *   • `src/lib/gallery.ts` handed `src` strings to the components unconditionally.
 *
 * So the renderer emitted `<img src="/images/people/…">` for URLs the edge was
 * refusing, and every frame rendered as a broken image.
 *
 * These tests pin the invariant that matters: no component may emit an image URL
 * the edge would refuse. They also pin that the gate is not weakened — an
 * unauthorised build still exposes no photograph URL at all.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/** Load `src/lib/gallery.ts` with a chosen environment, as a fresh module. */
async function loadGallery(env: Record<string, string | undefined>) {
  const saved: Record<string, string | undefined> = {};
  for (const key of ["OECI_PUBLIC_PHOTOGRAPHS", "OECI_PREVIEW_PHOTOGRAPHS"]) {
    saved[key] = process.env[key];
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
  try {
    // A cache-busting query forces a fresh module so the load-time constant is
    // evaluated against the environment we just set.
    return await import(`./gallery.ts?gating=${Math.random()}`);
  } finally {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

const UNAUTHORISED = { OECI_PUBLIC_PHOTOGRAPHS: undefined, OECI_PREVIEW_PHOTOGRAPHS: undefined };
const PUBLIC = { OECI_PUBLIC_PHOTOGRAPHS: "1", OECI_PREVIEW_PHOTOGRAPHS: undefined };
const PREVIEW = { OECI_PUBLIC_PHOTOGRAPHS: undefined, OECI_PREVIEW_PHOTOGRAPHS: "1" };

/* ------------------------------------------- the reported bug, in isolation */

test("an unauthorised build exposes no photograph URLs to components", async () => {
  const gallery = await loadGallery(UNAUTHORISED);

  assert.equal(gallery.GALLERY_RENDERABLE, false);
  assert.deepEqual(gallery.CHURCH_LIFE_SLOTS, [], "no slots means no <img> and no broken frames");

  // Nothing anywhere in the exported data may carry a /images/people/ path into
  // the rendered page, because the edge would answer 404 for each one.
  const serialised = JSON.stringify(gallery.CHURCH_LIFE_SLOTS);
  assert.ok(!serialised.includes("/images/people/"));
});

test("the render gate matches the edge gate exactly", async () => {
  /*
   * Both read the same two variables at module load. If one is ever changed
   * without the other, this fails — which is precisely the defect that shipped.
   */
  const middleware = readFileSync("src/middleware.ts", "utf8");
  const gallery = readFileSync("src/lib/gallery.ts", "utf8");

  assert.match(
    middleware,
    /OECI_PREVIEW_PHOTOGRAPHS === "1" \|\| process\.env\.OECI_PUBLIC_PHOTOGRAPHS === "1"/,
    "the edge gate must read both photograph variables",
  );
  assert.match(
    gallery,
    /OECI_PREVIEW_PHOTOGRAPHS === "1" \|\| process\.env\.OECI_PUBLIC_PHOTOGRAPHS === "1"/,
    "the render gate must read the same two variables",
  );
});

/* -------------------------------------------------- authorised builds render */

test("the public release renders every congregation photograph", async () => {
  const gallery = await loadGallery(PUBLIC);

  assert.equal(gallery.GALLERY_RENDERABLE, true);
  assert.ok(gallery.CHURCH_LIFE_SLOTS.length > 0);
  for (const slot of gallery.CHURCH_LIFE_SLOTS) {
    assert.match(slot.src, /^\/images\/people\/.+\.(webp|jpg|png)$/);
  }
});

test("a preview build renders photographs too", async () => {
  const gallery = await loadGallery(PREVIEW);
  assert.equal(gallery.GALLERY_RENDERABLE, true);
  assert.ok(gallery.CHURCH_LIFE_SLOTS.length > 0);
});

test("the Christmas artwork stays out of the church-life grid", async () => {
  // Unchanged behaviour: it belongs to the Christmas programme, not the grid.
  const gallery = await loadGallery(PUBLIC);
  assert.ok(
    !gallery.CHURCH_LIFE_SLOTS.some((slot: { id: string }) => slot.id === "christmas"),
    "the christmas slot is excluded from the church-life grid",
  );
});

/* ------------------------------------ every referenced file exists on disk */

test("every photograph referenced by components exists with exact casing", async () => {
  /*
   * Case matters: the Linux build environment and Vercel are case-sensitive, so a
   * capitalisation mismatch would 404 even though it works on Windows. This was
   * ruled out as the cause of the reported bug, and is pinned so it stays ruled
   * out.
   */
  const { readdirSync } = await import("node:fs");
  const onDisk = new Set(readdirSync("public/images/people"));
  const gallery = await loadGallery(PUBLIC);

  const referenced = new Set<string>();
  for (const slot of gallery.GALLERY_SLOTS) {
    if (slot.src) referenced.add(slot.src.replace("/images/people/", ""));
  }

  assert.ok(referenced.size > 0, "there must be referenced photographs");
  for (const file of referenced) {
    assert.ok(onDisk.has(file), `${file} must exist with this exact casing`);
  }
});

test("no photograph on disk is left unreferenced by gallery or portraits", async () => {
  /*
   * Two modules reference these files: the gallery slots and the portrait set.
   * Checking only the gallery would flag `head-pastor-fourth.webp`, which is
   * rendered through `PORTRAITS.welcome` rather than a gallery cell.
   */
  const { readdirSync, readFileSync } = await import("node:fs");
  const onDisk = readdirSync("public/images/people");

  const referenced = new Set<string>();
  for (const file of ["src/lib/gallery.ts", "src/lib/portraits.ts"]) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/\/images\/people\/([A-Za-z0-9._-]+)/g)) {
      referenced.add(match[1]);
    }
  }

  for (const file of onDisk) {
    assert.ok(referenced.has(file), `${file} is on disk but never referenced`);
  }
});

/* -------------------------------- the gate is not weakened by the fix */

test("the gate still protects the files themselves", () => {
  /*
   * The fix stops the renderer emitting URLs the edge refuses. It must not be
   * read as permission to serve the files: the edge still returns 404 for direct
   * requests unless the build is authorised.
   */
  const middleware = readFileSync("src/middleware.ts", "utf8");

  assert.match(middleware, /if \(!PHOTOGRAPHS_AUTHORISED && isPhotographRequest\(request\)\)/);
  assert.match(middleware, /status: 404/, "the answer stays 404 so existence is not disclosed");
  assert.match(middleware, /no-store/, "a refusal must not be cached as if it were the file");
});
