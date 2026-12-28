#!/usr/bin/env node
/**
 * Generate the standalone OECI square-safe logo symbol (REQ-4).
 *
 * Derivation: the symbol is composed from the church's ONE official mark — the
 * two facing crescents forming an offset "O" — served at `public/icons/logo-mark.svg`
 * and inlined in `src/components/brand/logo.tsx`. The geometry is never edited:
 * this script reads the official mark's path verbatim and places it, scaled and
 * centred, inside a square canvas sized to the maskable-icon safe area.
 *
 * Design decisions (so the symbol is a standalone identity, not a rectangular
 * picture of the logo):
 *   - Square canvas (512×512), transparent background — no tile, no banner.
 *   - The mark is rendered in brand gold (#C8A45C). Gold is the brand accent
 *     that reads correctly on BOTH the navy (dark) and light surfaces the icon
 *     must survive; a navy fill would vanish on dark contexts, so gold is the
 *     correct single colour for a transparent standalone symbol.
 *   - The mark is fitted inside the maskable safe circle (80% diameter,
 *     centred) so no part is clipped when a platform masks the icon.
 *   - Generous transparent margin keeps it square-safe and recognisable at
 *     small sizes without a background.
 *   - It is a NEW asset, kept separate from the full `LogoLockup` (mark +
 *     wordmark) and from the landscape social/OG artwork.
 *
 * Outputs:
 *   public/icons/oeci-symbol.svg           (vector source, square, transparent)
 *   public/icons/icon-192.png              (PWA "any")
 *   public/icons/icon-512.png              (PWA "any")
 *   public/icons/maskable-512.png          (PWA "maskable", safe-area fitted)
 *   public/icons/favicon-32.png            (browser favicon)
 *   public/icons/apple-touch-icon.png      (180×180, Apple)
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import sharp from "sharp";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const ICONS = resolve(ROOT, "public/icons");
mkdirSync(ICONS, { recursive: true });

// --- Read the official mark path verbatim (geometry is never edited). --------
const markSvg = readFileSync(resolve(ICONS, "logo-mark.svg"), "utf8");
const pathMatch = markSvg.match(/d="([^"]+)"/);
if (!pathMatch) throw new Error("Could not read the official mark path from logo-mark.svg");
const MARK_PATH = pathMatch[1];

// --- Symbol canvas ------------------------------------------------------------
const SIZE = 512; // square
const GOLD = "#C8A45C"; // brand accent gold (PROJECT-CONTEXT gold token)

// The official mark's native viewBox is 0 0 47 97 (aspect 47/97).
const MARK_W = 47;
const MARK_H = 97;

// Fit the mark inside the maskable safe circle with a clear margin. The safe
// zone is a circle of 80% of the canvas diameter, centred. We size the mark to
// 76% of the canvas (a little inside the 80% safe circle) so the crescent tips
// — the narrowest, top/bottom extent of the mark — sit comfortably inside and
// no ink is clipped when a platform masks the icon.
const SAFE_DIAMETER = SIZE * 0.76; // 389.1, inside the 80% safe circle
const markScale = SAFE_DIAMETER / MARK_H; // scale from mark units to canvas px
const markWpx = MARK_W * markScale;
const markHpx = MARK_H * markScale;

// Centre the mark in the square canvas (transparent margin on all sides).
const tx = (SIZE - markWpx) / 2;
const ty = (SIZE - markHpx) / 2;

// Build the standalone symbol SVG: square viewBox, transparent, gold mark.
const symbolSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}" role="img" aria-label="Overcomers Embassy Church International symbol"><path fill="${GOLD}" fill-rule="evenodd" d="${MARK_PATH}" transform="translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${markScale.toFixed(6)})"/></svg>`;

writeFileSync(resolve(ICONS, "oeci-symbol.svg"), symbolSvg, "utf8");
console.log("wrote oeci-symbol.svg");
console.log(`  canvas ${SIZE}×${SIZE}, mark ${markWpx.toFixed(1)}×${markHpx.toFixed(1)} px, ` +
  `translate(${tx.toFixed(1)}, ${ty.toFixed(1)}), margin ${(tx).toFixed(1)}px sides`);

// --- Rasterize the PNG icons from the symbol SVG ------------------------------
const symBuf = Buffer.from(symbolSvg);

async function raster(size, file, { density = 300 } = {}) {
  await sharp(symBuf, { density })
    .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(resolve(ICONS, file));
  console.log(`  rasterized ${file} (${size}×${size})`);
}

await raster(192, "icon-192.png");
await raster(512, "icon-512.png");
// maskable uses the same safe-fitted symbol (it is already safe-area fitted).
await raster(512, "maskable-512.png");
// favicon: render crisp at a higher density so the thin mark stays legible.
await raster(32, "favicon-32.png", { density: 600 });
await raster(180, "apple-touch-icon.png", { density: 600 });

console.log("done.");
