/**
 * Portrait derivatives for the Head Pastor surfaces.
 *
 * SOURCE OF TRUTH: `private-assets/portraits/*.png` — the originals, never
 * modified, never committed. Every derivative is generated from them on demand.
 *
 * WHAT THIS DOES
 *   - re-encodes each portrait to a display-sized WebP for faster delivery
 *   - writes into `public/images/people/`
 *
 * WHAT THIS DOES NOT DO
 *   - no cropping: framing is identical to the original
 *   - no retouching, recolouring, blurring or background work
 *   - no watermark touching: the signature graphic is preserved and visible.
 *     It is NOT the photographer's name; the church has confirmed the identity is
 *     unknown and that no attribution is to be guessed.
 *
 * `fit: "inside"` only ever DOWNSCALES, so the 611-646px-wide sources are served
 * at their native detail rather than upscaled.
 *
 * Run: node scripts/build-portraits.mjs
 * Requires the originals to be present; refuses to fabricate anything if absent.
 */
import { mkdir, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import sharp from "sharp";

const ROOT = process.cwd();

/** The three approved studio portraits of Prophet Robert Darko Frimpong. */
const PORTRAITS = [
  { source: "studio-01-yellow.png", output: "head-pastor-portrait.webp", label: "yellow" },
  { source: "studio-02-green.png", output: "head-pastor-secondary.webp", label: "green" },
  { source: "studio-03-blue-check.png", output: "head-pastor-tertiary.webp", label: "blue" },
];

const SRC_DIR = join(ROOT, "private-assets", "portraits");
const OUT_DIR = join(ROOT, "public", "images", "people");

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  for (const portrait of PORTRAITS) {
    const source = join(SRC_DIR, portrait.source);

    try {
      await access(source);
    } catch {
      // Deliberately fatal rather than silent: a missing original must never be
      // papered over with a substitute image.
      throw new Error(
        `Missing portrait source: ${portrait.source}. ` +
          `Place the original in private-assets/portraits/ before building.`,
      );
    }

    const output = join(OUT_DIR, portrait.output);
    await mkdir(dirname(output), { recursive: true });

    const result = await sharp(source)
      // `inside` = shrink to fit, never enlarge, aspect ratio preserved. No crop.
      .resize(720, 960, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 90 })
      .toFile(output);

    console.log(
      `[portraits] ${portrait.source} -> ${portrait.output} ` +
        `${result.width}x${result.height} ${Math.round(result.size / 1024)}KB`,
    );
  }

  console.log(`[portraits] ${PORTRAITS.length} derivatives written to public/images/people/`);
}

main().catch((error) => {
  console.error("[portraits] failed:", error.message);
  process.exit(1);
});
