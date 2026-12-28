#!/usr/bin/env node
/**
 * Generate the standalone OECI site-icon set from the church's original trace.
 *
 * Run: npm run brand
 *
 * The full in-site mark is restored from main in `src/components/brand/logo.tsx`
 * and `public/brand/oeci-mark.svg`. PR #38's standalone square symbol is derived
 * from the same original path in `public/icons/logo-mark.svg`; its geometry is
 * never reconstructed or edited. The full lockup (`oeci-logo.svg/.png`) and the
 * landscape OG artwork are separate checked-in assets and are deliberately not
 * rewritten by this icon generator.
 *
 * Outputs are transparent, square-safe icons for favicons, PWA, Apple touch and
 * structured-data use. The source path is read verbatim from the official mark.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const ICONS = "public/icons";
const BRAND = "public/brand";
const SIZE = 512;
const GOLD = "#C8A45C";
const MARK_W = 47;
const MARK_H = 97;

const markSvg = await readFile(`${ICONS}/logo-mark.svg`, "utf8");
const pathMatch = markSvg.match(/d="([^"]+)"/);
if (!pathMatch) {
  throw new Error("Could not read the official traced path from public/icons/logo-mark.svg");
}
const MARK_PATH = pathMatch[1];

// PR #38's square-safe derivation: fit the original 47:97 mark inside the
// maskable safe area, centred on a transparent 512×512 canvas.
const SAFE_DIAMETER = SIZE * 0.76;
const markScale = SAFE_DIAMETER / MARK_H;
const markWpx = MARK_W * markScale;
const markHpx = MARK_H * markScale;
const tx = (SIZE - markWpx) / 2;
const ty = (SIZE - markHpx) / 2;
const symbolSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}" role="img" aria-label="Overcomers Embassy Church International symbol"><path fill="${GOLD}" fill-rule="evenodd" d="${MARK_PATH}" transform="translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${markScale.toFixed(6)})"/></svg>`;
const monoSymbolSvg = symbolSvg.replace(`fill="${GOLD}"`, 'fill="currentColor"');

await mkdir(ICONS, { recursive: true });
await mkdir(BRAND, { recursive: true });

// Standalone vector assets. The full-mark source files are inputs, not outputs.
await writeFile(`${ICONS}/oeci-symbol.svg`, symbolSvg, "utf8");
await writeFile(`${BRAND}/oeci-symbol.svg`, symbolSvg, "utf8");
await writeFile(`${BRAND}/oeci-symbol-mono.svg`, monoSymbolSvg, "utf8");

async function rasterBuffer(size, density = 300) {
  return sharp(Buffer.from(symbolSvg), { density })
    .resize(size, size, {
      fit: "contain",
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
}

async function raster(size, file, density = 300) {
  const png = await rasterBuffer(size, density);
  await writeFile(`${ICONS}/${file}`, png);
  return png;
}

// These settings match PR #38's original traced icon generator.
await raster(192, "icon-192.png");
await raster(512, "icon-512.png");
await raster(512, "maskable-512.png");
const favicon32 = await raster(32, "favicon-32.png", 600);
await raster(180, "apple-touch-icon.png", 600);

// Additional favicon/site-identity sizes retained by the PR #22 integration.
await raster(48, "favicon-48.png", 600);
await raster(96, "favicon-96.png", 600);
await raster(512, "oeci-logo-512.png");

/** Pack PNG payloads into a real ICO without adding a dependency. */
function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const directory = Buffer.alloc(entries.length * 16);
  let offset = 6 + directory.length;
  entries.forEach(({ size, png }, index) => {
    const at = index * 16;
    directory.writeUInt8(size >= 256 ? 0 : size, at);
    directory.writeUInt8(size >= 256 ? 0 : size, at + 1);
    directory.writeUInt16LE(1, at + 4);
    directory.writeUInt16LE(32, at + 6);
    directory.writeUInt32LE(png.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([header, directory, ...entries.map((entry) => entry.png)]);
}

const favicon16 = await rasterBuffer(16, 600);
const favicon48 = await readFile(`${ICONS}/favicon-48.png`);
await writeFile(
  "public/favicon.ico",
  buildIco([
    { size: 16, png: favicon16 },
    { size: 32, png: favicon32 },
    { size: 48, png: favicon48 },
  ]),
);

console.log("Wrote the PR #38 traced standalone symbol and site-icon set.");
console.log("Preserved the full lockup, OG artwork, and full-mark source files.");
