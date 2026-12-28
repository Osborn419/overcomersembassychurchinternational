/**
 * OECI brand asset builder.
 *
 * Run: npm run brand
 *
 * ── What this replaces ──────────────────────────────────────────────────────
 * The previous generator (`build-icons.mjs`, now removed) rasterised
 * `public/brand/oeci-mark.template.svg`, an automatic bitmap trace of the
 * church's 96×114 PNG. At 96px the trace can only approximate the artwork, so
 * every icon it produced had stair-stepped, uneven edges — most visible in the
 * 1200×630 social image and, worst of all, in the browser tab.
 *
 * ── What this draws instead ─────────────────────────────────────────────────
 * The *same mark* the church supplies: two facing crescents, one raised, that
 * together form an offset "O". It is rebuilt here from two stroked elliptical
 * arcs — real vector geometry with a constant stroke weight and round
 * terminals, instead of a traced pixel outline.
 *
 * The proportions are measured from the official artwork rather than guessed.
 * Thresholding the official PNG and walking its ink gives:
 *
 *   bbox 199 × 419 px          → aspect 0.475
 *   stroke weight  ≈ 60 px     → stroke / height ≈ 0.143
 *   channel at mid-height ≈ 70 px → channel / stroke ≈ 1.17
 *   left crescent  shorter and lower; right crescent taller and higher
 *
 * Those three ratios drive the parameters below, so the rebuilt mark keeps the
 * silhouette the church already uses. A 24×-rasterised bounding-box pass then
 * trims the viewBox to the real ink box, so no file carries a margin it does
 * not need.
 *
 * ── The three assets are deliberately separate ──────────────────────────────
 *   1. `public/brand/oeci-symbol.svg`      standalone symbol — favicon, PWA,
 *                                          site identity. Transparent, no tile,
 *                                          no frame.
 *   2. `public/brand/oeci-logo.svg/.png`   full church logo (symbol + wordmark)
 *                                          for use inside the site and in print.
 *   3. `public/og-image.jpg`               landscape social-sharing artwork,
 *                                          1200×630. Never used as an icon.
 *
 * The traced original (`oeci-mark-official.png`) and its template are kept
 * untouched as the reference artwork.
 */
import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";

/* ── Brand palette ───────────────────────────────────────────────────────── */
const INK = "#070B16";
const NAVY = "#0B1428";
const GOLD = "#C8A45C";
const GOLD_SOFT = "#E4CE9B";
/**
 * The icon-safe gold.
 *
 * The site's brand gold (#C8A45C) is 2.4:1 against white — lovely on the navy
 * page, but a browser tab is often white, and at 16px a 2.4:1 gold reads as a
 * smudge. This deeper tint clears 3:1 against white AND 4.5:1 against a dark
 * tab bar, so one transparent file is legible in either theme. Everything that
 * is *displayed on the page* still uses the brand gold; only the exported
 * icons and the standalone symbol use this tint.
 */
const GOLD_ICON = "#A9833C";
const MIST = "#F4F6F8";

/* ── Mark geometry ───────────────────────────────────────────────────────────
 * Units are arbitrary; the viewBox is recomputed from the rendered ink box.
 * `T` stroke weight, `rx`/`ry` arc radii, `gap` the channel at mid-height,
 * `dy` the vertical offset between the two crescents, `coverage` the arc sweep.
 * Keep rx small: a larger radius swings the arc terminals horizontally out of
 * the silhouette and the pair starts to look like two linked rings.
 */
const GEOMETRY = {
  T: 10.2,
  rx: 8,
  ry: 25.5,
  gap: 9.6,
  dy: 2.4,
  coverage: 200,
  cx: 60,
  cy: 60,
};

const round = (n) => Math.round(n * 1000) / 1000;

function pointOnArc(deg, cx, cy, rx, ry) {
  const rad = (deg * Math.PI) / 180;
  return [cx + rx * Math.cos(rad), cy + ry * Math.sin(rad)];
}

/**
 * One crescent: an elliptical arc swept around the left or the right of its
 * own centre. Round line caps give the blunt, softly curved terminals of the
 * official artwork — and, unlike a filled path, they guarantee the stroke
 * weight stays exactly constant the whole way round.
 */
function crescent({ cx, cy, rx, ry, T, coverage, side }) {
  const half = coverage / 2;
  const middle = side === "left" ? 180 : 0;
  const [x1, y1] = pointOnArc(middle - half, cx, cy, rx, ry);
  const [x2, y2] = pointOnArc(middle + half, cx, cy, rx, ry);
  return `<path d="M${round(x1)} ${round(y1)}A${rx} ${ry} 0 1 1 ${round(x2)} ${round(y2)}" fill="none" stroke="currentColor" stroke-width="${T}" stroke-linecap="round"/>`;
}

/**
 * The two crescents. The horizontal separation is derived so that the channel
 * at mid-height comes out at exactly `gap`, whatever `rx` and `T` are.
 */
function crescentPair(g = GEOMETRY, sideColor = {}) {
  const { T, rx, ry, gap, dy, coverage, cx, cy } = g;
  const separation = gap - 2 * rx + T;
  const left = crescent({ cx: cx - separation / 2, cy: cy + dy, rx, ry, T, coverage, side: "left" });
  const right = crescent({ cx: cx + separation / 2, cy: cy - dy, rx, ry, T, coverage, side: "right" });
  const wrap = (path, color) => (color ? `<g color="${color}">${path}</g>` : path);
  return `${wrap(left, sideColor.left)}${wrap(right, sideColor.right)}`;
}

/* ── Trim to the ink box ─────────────────────────────────────────────────── */
const SVG_NS = 'xmlns="http://www.w3.org/2000/svg"';

/** Rasterise the pair and return the exact ink box in viewBox units. */
async function measureInkBox(g = GEOMETRY) {
  const probe = `<svg ${SVG_NS} viewBox="0 0 120 120" width="120" height="120" color="#000000">${crescentPair(g)}</svg>`;
  const { data, info } = await sharp(Buffer.from(probe), { density: 2400 })
    .resize({ width: 600 })
    .flatten({ background: "#ffffff" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const width = info.width;
  const scale = 120 / width;
  let minX = width, maxX = -1, minY = info.height, maxY = -1;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[y * width + x] < 128) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) throw new Error("The mark rendered no ink — refusing to write empty icons.");
  const box = {
    x: minX * scale,
    y: minY * scale,
    w: (maxX + 1 - minX) * scale,
    h: (maxY + 1 - minY) * scale,
  };
  /* A hair of padding so the antialiased round caps are never clipped. */
  const pad = 0.6;
  return {
    x: round(box.x - pad),
    y: round(box.y - pad),
    w: round(box.w + pad * 2),
    h: round(box.h + pad * 2),
  };
}

const INK_BOX = await measureInkBox();
const ASPECT = INK_BOX.w / INK_BOX.h;
const VIEW_BOX = `${INK_BOX.x} ${INK_BOX.y} ${INK_BOX.w} ${INK_BOX.h}`;

/** A standalone symbol SVG: transparent, no background, no frame. */
function symbolSvg({ fill = "currentColor", title = "Overcomers Embassy Church International" } = {}) {
  return `<svg ${SVG_NS} viewBox="${VIEW_BOX}" role="img" aria-labelledby="oeci-symbol-title">
  <title id="oeci-symbol-title">${title}</title>
  ${crescentPair(GEOMETRY, { left: fill, right: fill })}
</svg>
`;
}

/**
 * The standalone site-icon symbol: one solid gold, transparent ground.
 *
 * It was briefly drawn navy-and-gold, which looked handsome on a white tab and
 * lost half the mark on a dark one — the navy crescent simply disappeared into
 * the tab bar. A single mid-tone gold keeps the whole silhouette in both.
 */
function iconSymbolSvg() {
  return `<svg ${SVG_NS} viewBox="${VIEW_BOX}" role="img" aria-labelledby="oeci-symbol-title">
  <title id="oeci-symbol-title">Overcomers Embassy Church International</title>
  ${crescentPair(GEOMETRY, { left: GOLD_ICON, right: GOLD_ICON })}
</svg>
`;
}

/* ── Raster helpers ──────────────────────────────────────────────────────── */
/** Render a symbol at `height`, optionally on a square canvas of `size`. */
async function renderSymbol(svg, size, { ground = null, heightRatio = 0.82, radius = 0 } = {}) {
  const inner = Math.round(size * heightRatio);
  const mark = await sharp(Buffer.from(svg), { density: 2400 })
    .resize({ height: inner, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const background = ground
    ? { ...hexToRgb(ground), alpha: 1 }
    : { r: 0, g: 0, b: 0, alpha: 0 };
  const canvas = sharp({ create: { width: size, height: size, channels: 4, background } }).composite([
    { input: mark, top: Math.round((size - inner) / 2), left: Math.round((size - inner) / 2) },
  ]);
  if (!radius) return canvas.png().toBuffer();
  const mask = Buffer.from(
    `<svg ${SVG_NS} width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="#fff"/></svg>`,
  );
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      { input: await canvas.png().toBuffer(), top: 0, left: 0 },
      { input: mask, top: 0, left: 0, blend: "dest-in" },
    ])
    .png()
    .toBuffer();
}

function hexToRgb(hex) {
  const v = hex.replace("#", "");
  return { r: parseInt(v.slice(0, 2), 16), g: parseInt(v.slice(2, 4), 16), b: parseInt(v.slice(4, 6), 16) };
}

/**
 * Pack PNGs into a real .ico. Windows and every current browser accept PNG
 * payloads inside the ICO container, which keeps this dependency-free.
 */
function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // 1 = icon
  header.writeUInt16LE(entries.length, 4);
  const directory = Buffer.alloc(entries.length * 16);
  let offset = 6 + directory.length;
  entries.forEach(({ size, png }, index) => {
    const at = index * 16;
    directory.writeUInt8(size >= 256 ? 0 : size, at); // width
    directory.writeUInt8(size >= 256 ? 0 : size, at + 1); // height
    directory.writeUInt8(0, at + 2); // palette size
    directory.writeUInt8(0, at + 3); // reserved
    directory.writeUInt16LE(1, at + 4); // colour planes
    directory.writeUInt16LE(32, at + 6); // bits per pixel
    directory.writeUInt32LE(png.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([header, directory, ...entries.map((entry) => entry.png)]);
}

/* ── Write the assets ────────────────────────────────────────────────────── */
await mkdir("public/icons", { recursive: true });
await mkdir("public/brand", { recursive: true });

/* 1. The standalone symbol. */
await writeFile("public/brand/oeci-symbol.svg", iconSymbolSvg());
await writeFile("public/brand/oeci-symbol-mono.svg", symbolSvg());
/* The old path stays valid, but now serves the refined geometry. */
await writeFile("public/brand/oeci-mark.svg", symbolSvg());

const iconSymbol = iconSymbolSvg();

/* Site icons: transparent ground, mark at 82 % of the square, no tile. */
await writeFile("public/icons/icon-192.png", await renderSymbol(iconSymbol, 192));
await writeFile("public/icons/icon-512.png", await renderSymbol(iconSymbol, 512));
await writeFile("public/icons/favicon-32.png", await renderSymbol(iconSymbol, 32, { heightRatio: 0.86 }));
await writeFile("public/icons/favicon-48.png", await renderSymbol(iconSymbol, 48, { heightRatio: 0.84 }));
await writeFile("public/icons/favicon-96.png", await renderSymbol(iconSymbol, 96, { heightRatio: 0.84 }));

/* Apple touch icon: iOS composites on its own opaque ground, so this one
   carries the brand ink and a 20 % corner radius — that is the platform's
   icon shape, not a decorative frame around the symbol. */
await writeFile(
  "public/icons/apple-touch-icon.png",
  await renderSymbol(symbolSvg({ fill: GOLD_SOFT }), 180, {
    ground: INK,
    heightRatio: 0.62,
    radius: 36,
  }),
);

/* Maskable: Android crops to an arbitrary shape and paints the canvas itself,
   so the mark is held inside the 80 % safe circle on the brand ink. */
await writeFile(
  "public/icons/maskable-512.png",
  await renderSymbol(symbolSvg({ fill: GOLD }), 512, {
    ground: INK,
    heightRatio: 0.64,
  }),
);

/* SVG icon for the manifest and for browsers that prefer it. */
await writeFile("public/icons/logo-mark.svg", iconSymbol);

/* favicon.ico — the path browsers request without being told. */
await writeFile(
  "public/favicon.ico",
  buildIco([
    { size: 16, png: await renderSymbol(iconSymbol, 16, { heightRatio: 0.9 }) },
    { size: 32, png: await renderSymbol(iconSymbol, 32, { heightRatio: 0.86 }) },
    { size: 48, png: await renderSymbol(iconSymbol, 48, { heightRatio: 0.84 }) },
  ]),
);

/* 2. The full church logo — symbol + wordmark, transparent ground.
   Used inside the site where an inline SVG is not convenient, and for print.
   The live site uses <LogoLockup/> from src/components/brand/logo.tsx, which
   sets the same lockup in the real brand typeface at any size; this file is the
   fixed-size version for documents, email signatures and partner artwork.
   The wordmark is set in the brand serif with a Georgia fallback, so it reads
   correctly even where the webfont is unavailable. */
const LOCK_FONT = 70;
const LOCK_TEXT_X = 252;
const LOCK_W = 1150;
const LOCK_H = 300;
const LOCK_SYMBOL_H = 176;
const lockSymbol = await sharp(Buffer.from(iconSymbol), { density: 2400 })
  .resize({ height: LOCK_SYMBOL_H, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toBuffer();
const lockSymbolMeta = await sharp(lockSymbol).metadata();
const lockSvg = `<svg ${SVG_NS} width="${LOCK_W}" height="${LOCK_H}" viewBox="0 0 ${LOCK_W} ${LOCK_H}" role="img" aria-labelledby="oeci-logo-title">
  <title id="oeci-logo-title">Overcomers Embassy Church International</title>
  <text font-family="Playfair Display Variable, Playfair Display, Georgia, 'Times New Roman', serif" font-size="${LOCK_FONT}" fill="${NAVY}">
    <tspan x="${LOCK_TEXT_X}" y="132">Overcomers Embassy</tspan>
    <tspan x="${LOCK_TEXT_X}" y="218">Church International</tspan>
  </text>
  <rect x="${LOCK_TEXT_X + 2}" y="248" width="64" height="2.5" fill="${GOLD}"/>
  <text x="${LOCK_TEXT_X + 82}" y="256" font-family="Inter Variable, Helvetica, Arial, sans-serif" font-size="21" letter-spacing="6.5" fill="${NAVY}" fill-opacity="0.7">WE ARE ON TOP</text>
</svg>`;
await writeFile("public/brand/oeci-logo.svg", lockSvg);
await sharp({ create: { width: LOCK_W, height: LOCK_H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([
    { input: Buffer.from(lockSvg), top: 0, left: 0 },
    {
      input: lockSymbol,
      top: Math.round((LOCK_H - (lockSymbolMeta.height ?? LOCK_SYMBOL_H)) / 2) - 6,
      left: 6,
    },
  ])
  .png()
  .toFile("public/brand/oeci-logo.png");

/* Organization logo for structured data (square, transparent, 512 px). */
await writeFile("public/icons/oeci-logo-512.png", await renderSymbol(iconSymbol, 512, { heightRatio: 0.72 }));

/* 3. Landscape social-sharing artwork — 1200 × 630, separate from the icons. */
const OG_W = 1200;
const OG_H = 630;
const ogMark = await sharp(Buffer.from(symbolSvg({ fill: "#FFFFFF" })), { density: 2400 })
  .resize({ height: 300, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toBuffer();
const ogSvg = `<svg ${SVG_NS} width="${OG_W}" height="${OG_H}">
  <defs>
    <linearGradient id="ground" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0C1730"/>
      <stop offset="0.55" stop-color="#080E1C"/>
      <stop offset="1" stop-color="${INK}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.86" cy="0.08" r="0.7">
      <stop offset="0" stop-color="${GOLD}" stop-opacity="0.22"/>
      <stop offset="1" stop-color="${GOLD}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="warm" cx="0.1" cy="1" r="0.6">
      <stop offset="0" stop-color="${GOLD}" stop-opacity="0.10"/>
      <stop offset="1" stop-color="${GOLD}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${OG_W}" height="${OG_H}" fill="url(#ground)"/>
  <rect width="${OG_W}" height="${OG_H}" fill="url(#glow)"/>
  <rect width="${OG_W}" height="${OG_H}" fill="url(#warm)"/>
  <rect x="88" y="150" width="56" height="3" fill="${GOLD}"/>
  <text x="88" y="266" font-family="Playfair Display Variable, Georgia, 'Times New Roman', serif" font-size="66" fill="#FFFFFF">Overcomers Embassy</text>
  <text x="88" y="342" font-family="Playfair Display Variable, Georgia, 'Times New Roman', serif" font-size="66" fill="#FFFFFF">Church International</text>
  <text x="91" y="414" font-family="Inter Variable, Helvetica, Arial, sans-serif" font-size="20" letter-spacing="9" fill="${GOLD}">WE ARE ON TOP</text>
  <rect x="88" y="470" width="1024" height="1" fill="#FFFFFF" fill-opacity="0.14"/>
  <text x="88" y="524" font-family="Inter Variable, Helvetica, Arial, sans-serif" font-size="21" fill="#98A4B8">Sakumono, Greater Accra, Ghana</text>
  <text x="1112" y="524" text-anchor="end" font-family="Inter Variable, Helvetica, Arial, sans-serif" font-size="21" fill="#98A4B8">A family of overcomers, reaching the nations</text>
</svg>`;
await sharp({ create: { width: OG_W, height: OG_H, channels: 3, background: INK } })
  .composite([
    { input: Buffer.from(ogSvg), top: 0, left: 0 },
    { input: ogMark, top: Math.round((OG_H - 300) / 2), left: 838 },
  ])
  .jpeg({ quality: 92, mozjpeg: true })
  .toFile("public/og-image.jpg");

const meta = await sharp("public/icons/icon-512.png").metadata();
console.log(
  [
    `Mark ink box ${INK_BOX.w} × ${INK_BOX.h} (aspect ${ASPECT.toFixed(3)})`,
    `Wrote oeci-symbol.svg, oeci-symbol-mono.svg, oeci-logo.svg/.png`,
    `Wrote icon-192/512 (${meta.width}×${meta.height}), favicon 16/32/48/96, apple-touch, maskable`,
    `Wrote favicon.ico, og-image.jpg (${OG_W}×${OG_H})`,
  ].join("\n"),
);
