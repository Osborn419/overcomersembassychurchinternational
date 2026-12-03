/**
 * Generates the PWA icon set from the vector logo mark.
 * Run: npm run icons
 *
 * The mark is rendered on the brand ink background so the white symbol keeps its
 * intended contrast. Replace with the church's high-resolution original once supplied.
 */
import sharp from "sharp";
import { readFile, writeFile, mkdir } from "node:fs/promises";

const INK = { r: 7, g: 11, b: 22, alpha: 1 };
const source = await readFile("public/icons/logo-mark.svg");
await mkdir("public/icons", { recursive: true });

async function render(size, { padding = 0.16, background = INK, filename, rounded = false }) {
  const inner = Math.round(size * (1 - padding * 2));
  const mark = await sharp(source, { density: 600 })
    .resize({ height: inner, fit: "contain" })
    .toBuffer();

  let canvas = sharp({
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
      create: { width: size, height: size, channels: 4, background: { ...INK, alpha: 0 } },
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

await render(192, { filename: "icon-192.png" });
await render(512, { filename: "icon-512.png" });
await render(180, { filename: "apple-touch-icon.png", rounded: true });
await render(512, { filename: "maskable-512.png", padding: 0.24 });
await render(32, { filename: "favicon-32.png", padding: 0.08 });

// Open Graph share image: mark on a deep navy gradient with the motto.
const ogWidth = 1200;
const ogHeight = 630;
const mark = await sharp(source, { density: 600 }).resize({ height: 300 }).toBuffer();
const ogSvg = Buffer.from(`
<svg width="${ogWidth}" height="${ogHeight}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0B1428"/>
      <stop offset="100%" stop-color="#070B16"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.8" cy="0.15" r="0.6">
      <stop offset="0%" stop-color="#C8A45C" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#C8A45C" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${ogWidth}" height="${ogHeight}" fill="url(#bg)"/>
  <rect width="${ogWidth}" height="${ogHeight}" fill="url(#glow)"/>
  <text x="96" y="300" font-family="Georgia, serif" font-size="62" fill="#FFFFFF">Overcomers Embassy</text>
  <text x="96" y="372" font-family="Georgia, serif" font-size="62" fill="#FFFFFF">Church International</text>
  <text x="99" y="440" font-family="Helvetica, Arial, sans-serif" font-size="22" letter-spacing="8" fill="#C8A45C">WE ARE ON TOP</text>
</svg>`);

await sharp({
  create: { width: ogWidth, height: ogHeight, channels: 3, background: INK },
})
  .composite([
    { input: ogSvg, top: 0, left: 0 },
    { input: mark, top: 180, left: 860 },
  ])
  .jpeg({ quality: 88, mozjpeg: true })
  .toFile("public/og-image.jpg");

console.log("Icons and OG image generated.");
