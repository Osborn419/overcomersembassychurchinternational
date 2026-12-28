import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";

/**
 * REQ-4 acceptance tests: the standalone OECI square-safe logo symbol.
 *
 * These verify the actual generated assets and their wiring, so the symbol is
 * proven to be a standalone square design (not a rectangular picture of the
 * logo), transparent, safe-area fitted, and consistently referenced by the
 * favicon, browser metadata and PWA manifest.
 */

const ICONS = resolve(process.cwd(), "public/icons");
const ROOT = resolve(process.cwd());

/** Count ink pixels and report the bounding box + safe-area overflow. */
async function analyze(file: string) {
  const { data, info } = await sharp(resolve(ICONS, file))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  let ink = 0;
  let minx = w;
  let miny = h;
  let maxx = 0;
  let maxy = 0;
  let transparent = 0;
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const safeR = w * 0.4; // maskable safe circle = 80% diameter
  let outsideSafe = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = data[(y * w + x) * 4 + 3];
      if (a > 10) {
        ink++;
        if (x < minx) minx = x;
        if (x > maxx) maxx = x;
        if (y < miny) miny = y;
        if (y > maxy) maxy = y;
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy > safeR * safeR) outsideSafe++;
      } else {
        transparent++;
      }
    }
  }
  return {
    width: w,
    height: h,
    ink,
    transparent,
    total: w * h,
    bboxW: maxx - minx + 1,
    bboxH: maxy - miny + 1,
    outsideSafe,
  };
}

test("REQ-4: oeci-symbol.svg exists, is square and transparent", () => {
  const svg = readFileSync(resolve(ICONS, "oeci-symbol.svg"), "utf8");
  assert.match(svg, /viewBox="0 0 512 512"/, "symbol must be a square canvas");
  assert.match(svg, /<svg/, "must be an SVG");
  // No opaque background rect — the symbol must be transparent, not a tile.
  assert.doesNotMatch(svg, /<rect[^>]*fill=/, "symbol must not paint a background rect");
  assert.match(svg, /#C8A45C/, "symbol must use the brand gold token");
  assert.match(svg, /fill-rule="evenodd"/, "must preserve the official mark fill rule");
});

test("REQ-4: symbol is derived from the official crescent-O mark geometry", () => {
  // The symbol must carry the official mark path (the offset crescent-O), not
  // an invented logo. Compare the path data to the official mark.
  const symbol = readFileSync(resolve(ICONS, "oeci-symbol.svg"), "utf8");
  const official = readFileSync(resolve(ICONS, "logo-mark.svg"), "utf8");
  const symbolPath = symbol.match(/d="([^"]+)"/)?.[1] ?? "";
  const officialPath = official.match(/d="([^"]+)"/)?.[1] ?? "";
  assert.ok(symbolPath.length > 0, "symbol must contain a path");
  assert.equal(symbolPath, officialPath, "symbol path must be the official mark path verbatim");
});

test("REQ-4: PNG icons are square, transparent and safe-area fitted", async () => {
  for (const file of ["icon-192.png", "icon-512.png", "maskable-512.png", "favicon-32.png", "apple-touch-icon.png"]) {
    const a = await analyze(file);
    assert.equal(a.width, a.height, `${file} must be square`);
    // Transparent surrounding space: a large fraction of pixels must be transparent.
    assert.ok(a.transparent / a.total > 0.5, `${file} must have transparent surrounding space`);
    // Maskable safe area: no ink may fall outside the 80% safe circle.
    assert.equal(a.outsideSafe, 0, `${file} must have zero ink outside the maskable safe circle`);
    // The ink must occupy a sensible central area (not a full-bleed rectangle).
    assert.ok(a.bboxW < a.width, `${file} ink must not fill the full width`);
    assert.ok(a.bboxH < a.height, `${file} ink must not fill the full height`);
  }
});

test("REQ-4: favicon and metadata reference the standalone symbol", () => {
  const layout = readFileSync(resolve(ROOT, "src/app/layout.tsx"), "utf8");
  assert.match(layout, /\/icons\/favicon-32\.png/, "layout must reference the favicon");
  assert.match(layout, /\/icons\/icon-192\.png/, "layout must reference the 192 icon");
  assert.match(layout, /\/icons\/icon-512\.png/, "layout must reference the 512 icon");
  assert.match(layout, /\/icons\/oeci-symbol\.svg/, "layout must reference the standalone symbol SVG");
  assert.match(layout, /\/icons\/apple-touch-icon\.png/, "layout must reference the Apple touch icon");
});

test("REQ-4: PWA manifest references the standalone symbol consistently", () => {
  const manifest = JSON.parse(readFileSync(resolve(ROOT, "public/manifest.webmanifest"), "utf8"));
  const srcs = manifest.icons.map((i: { src: string }) => i.src);
  assert.ok(srcs.includes("/icons/icon-192.png"), "manifest must list icon-192");
  assert.ok(srcs.includes("/icons/icon-512.png"), "manifest must list icon-512");
  assert.ok(
    srcs.some((s: string) => s.endsWith("maskable-512.png")),
    "manifest must list a maskable icon",
  );
  assert.ok(
    srcs.includes("/icons/oeci-symbol.svg"),
    "manifest must list the standalone symbol SVG",
  );
  // The old rectangular logo-mark.svg must NOT be the manifest's square icon.
  assert.ok(
    !srcs.includes("/icons/logo-mark.svg"),
    "manifest must not reference the old rectangular logo-mark.svg as a square icon",
  );
});

test("REQ-4: symbol is kept separate from the full logo lockup and OG artwork", () => {
  // The standalone symbol is a distinct asset from the lockup component and the
  // landscape social artwork.
  assert.ok(existsSync(resolve(ICONS, "oeci-symbol.svg")), "standalone symbol asset exists");
  assert.ok(existsSync(resolve(ROOT, "public/og-image.jpg")), "OG social artwork exists separately");
  // The lockup still uses the inline mark (mark + wordmark), not the symbol file.
  const logo = readFileSync(resolve(ROOT, "src/components/brand/logo.tsx"), "utf8");
  assert.match(logo, /LogoLockup/, "lockup component still exists");
  assert.doesNotMatch(logo, /oeci-symbol\.svg/, "lockup must not depend on the standalone symbol asset");
});

test("REQ-4: symbol is recognisable at small sizes (favicon has visible ink)", async () => {
  // At 32px the mark must still render a visible, non-trivial ink footprint so
  // it is recognisable as a logo in a browser tab.
  const a = await analyze("favicon-32.png");
  assert.ok(a.ink > 40, `favicon must have visible ink at 32px (got ${a.ink})`);
  assert.ok(a.bboxH > 12, `favicon mark must be tall enough to read (got ${a.bboxH})`);
});
