/**
 * Generates the PWA icon set and the social-sharing image from the church's
 * OFFICIAL mark.
 *
 * Run: npm run icons
 *
 * Source of truth: `public/brand/oeci-mark.template.svg` — a faithful trace of the
 * church's own artwork (two facing crescents forming an offset "O"), with its
 * asymmetric original margins trimmed so the mark is centred and renders at full
 * size. The geometry inside that file is never edited by this script.
 *
 * Two substitutions happen at render time, and only these:
 *   __FILL__ — `currentColor` resolves to black in rasterising tools, which would
 *              be invisible on the dark icon ground. The colour is therefore set
 *              explicitly per target.
 *   background — white marks on the brand ink ground; dark marks on white.
 *
 * The mark's proportions are never altered: every render uses `fit: "contain"`
 * inside a square, so width and height scale by the same factor.
 */
import sharp from "sharp";
import { readFile, writeFile, mkdir } from "node:fs/promises";

const INK = { r: 7, g: 11, b: 22, alpha: 1 };
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };

/** Ink. The light theme's near-black mark colour, for light surfaces. */
const LOGO_DARK = "#0d1522";

const template = await readFile("public/brand/oeci-mark.template.svg", "utf8");

if (!template.includes("__FILL__")) {
  throw new Error(
    "public/brand/oeci-mark.template.svg is missing the __FILL__ placeholder. " +
      "Refusing to generate icons from an unexpected source file.",
  );
}

await mkdir("public/icons", { recursive: true });

function markSvg(fill) {
  return Buffer.from(template.replaceAll("__FILL__", fill));
}

/**
 * Render the mark, contained inside a square of `size`, on a `background`.
 * `padding` is the fraction of the square left empty on each side.
 */
async function render(
  size,
  { padding = 0.16, background = INK, fill = "#FFFFFF", filename, rounded = false },
) {
  const inner = Math.round(size * (1 - padding * 2));
  const mark = await sharp(markSvg(fill), { density: 600 })
    .resize({ height: inner, width: inner, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .toBuffer();

  const canvas = sharp({
    create: { width: size, height: size, channels: 4, background },
  }).composite([
    {
      input: mark,
      top: Math.round((size - inner) / 2),
      left: Math.round((size - inner) / 2),
    },
  ]);

  if (rounded) {
    const radius = Math.round(size * 0.22);
    const mask = Buffer.from(
      `<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="#fff"/></svg>`,
    );
    const base = await sharp({
      create: { width: size, height: size, channels: 4, background: { ...background, alpha: 0 } },
    })
      .composite([
        { input: await canvas.png().toBuffer(), top: 0, left: 0 },
        { input: mask, top: 0, left: 0, blend: "dest-in" },
      ])
      .png()
      .toBuffer();
    await writeFile(`public/icons/${filename}`, base);
    return;
  }

  await canvas.png().toFile(`public/icons/${filename}`);
}

/* ---- PWA icons: white official mark on the brand ink ground ---- */
await render(192, { filename: "icon-192.png" });
await render(512, { filename: "icon-512.png" });
await render(180, { filename: "apple-touch-icon.png", rounded: true });
/* Maskable: Android may crop to a circle, so keep a 24% safe area. */
await render(512, { filename: "maskable-512.png", padding: 0.24 });
await render(32, { filename: "favicon-32.png", padding: 0.08 });

/* ---- SVG icon for the manifest: transparent, coloured for dark grounds ---- */
await writeFile("public/icons/logo-mark.svg", markSvg("#FFFFFF"));

/* ---- Open Graph / social sharing (1200 x 630) ----
   Church identity, no distortion: the mark is contained, never stretched. */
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

console.log("Official mark icons and OG image generated.");
