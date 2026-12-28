/**
 * Generates the social-sharing (Open Graph) image from the church's OFFICIAL mark.
 *
 * Run: npm run icons
 *
 * The standalone square-safe app/favicon/PWA symbol is generated separately by
 * `scripts/generate-oeci-symbol.mjs` (REQ-4). This script is intentionally
 * scoped to the landscape social-sharing artwork only, so the two identities
 * stay separate: the square standalone symbol (tabs, search, app icons) and the
 * landscape OG card (social previews).
 *
 * Source of truth: `public/brand/oeci-mark.template.svg` — a faithful trace of
 * the church's own artwork (two facing crescents forming an offset "O"). The
 * geometry inside that file is never edited by this script.
 *
 * One substitution happens at render time:
 *   __FILL__ — `currentColor` resolves to black in rasterising tools, so the
 *              colour is set explicitly to white for the dark OG ground.
 *
 * The mark's proportions are never altered: it is contained, never stretched.
 */
import sharp from "sharp";
import { readFile, writeFile, mkdir } from "node:fs/promises";

const INK = { r: 7, g: 11, b: 22, alpha: 1 };

const template = await readFile("public/brand/oeci-mark.template.svg", "utf8");

if (!template.includes("__FILL__")) {
  throw new Error(
    "public/brand/oeci-mark.template.svg is missing the __FILL__ placeholder. " +
      "Refusing to generate the OG image from an unexpected source file.",
  );
}

await mkdir("public/icons", { recursive: true });

function markSvg(fill) {
  return Buffer.from(template.replaceAll("__FILL__", fill));
}

/* ---- Open Graph / social sharing (1200 x 630) ----
   Church identity, no distortion: the mark is contained, never stretched.
   This is the landscape social-sharing artwork — kept separate from the
   standalone square symbol used for tabs, search and app icons. */
const ogWidth = 1200;
const ogHeight = 630;
const ogMarkSize = 260;
const ogMark = await sharp(markSvg("#FFFFFF"), { density: 600 })
  .resize({ height: ogMarkSize, width: ogMarkSize, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .toBuffer();

const ogSvg = Buffer.from(`
<svg width="${ogWidth}" height="${ogHeight}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0B1428"/>
      <stop offset="100%" stop-color="#070B16"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.82" cy="0.12" r="0.62">
      <stop offset="0%" stop-color="#C8A45C" stop-opacity="0.20"/>
      <stop offset="100%" stop-color="#C8A45C" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${ogWidth}" height="${ogHeight}" fill="url(#bg)"/>
  <rect width="${ogWidth}" height="${ogHeight}" fill="url(#glow)"/>
  <rect x="96" y="238" width="34" height="1" fill="#C8A45C"/>
  <text x="96" y="300" font-family="Georgia, 'Times New Roman', serif" font-size="58" fill="#FFFFFF">Overcomers Embassy</text>
  <text x="96" y="368" font-family="Georgia, 'Times New Roman', serif" font-size="58" fill="#FFFFFF">Church International</text>
  <text x="99" y="438" font-family="Helvetica, Arial, sans-serif" font-size="21" letter-spacing="8" fill="#C8A45C">WE ARE ON TOP</text>
  <text x="99" y="524" font-family="Helvetica, Arial, sans-serif" font-size="19" fill="#8D99AB">Sakumono, Greater Accra, Ghana</text>
</svg>`);

await sharp({
  create: { width: ogWidth, height: ogHeight, channels: 3, background: INK },
})
  .composite([
    { input: ogSvg, top: 0, left: 0 },
    { input: ogMark, top: Math.round((ogHeight - ogMarkSize) / 2), left: 838 },
  ])
  .jpeg({ quality: 90, mozjpeg: true })
  .toFile("public/og-image.jpg");

console.log("Social-sharing (OG) image generated.");
