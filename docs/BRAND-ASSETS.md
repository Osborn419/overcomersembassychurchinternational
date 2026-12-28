# OECI brand assets

Three different things, deliberately kept apart. Substituting one for another is the
mistake this document exists to prevent.

| # | Asset | Files | Used for | Never used for |
|---|-------|-------|----------|----------------|
| 1 | **Standalone symbol** | `public/brand/oeci-symbol.svg`, `public/brand/oeci-symbol-mono.svg`, `public/favicon.ico`, `public/icons/*` | Browser tab, home-screen icon, PWA install, search-engine site identity | Page bodies, print, social cards |
| 2 | **Full church logo** | `public/brand/oeci-logo.svg`, `public/brand/oeci-logo.png`, and the in-site `<LogoLockup />` | Header, footer, auth screens, print, email signatures, partner artwork | Favicon, app icon |
| 3 | **Landscape social artwork** | `public/og-image.jpg` (1200 × 630) | Open Graph / X / WhatsApp link previews | Any icon slot |

![Brand asset verification sheet: the standalone symbol, true-size favicons on a light and a dark
tab bar, the launcher icons, the full church logo and the landscape social artwork, each rendered
from the checked-in files](brand/verification.png)

## The symbol

The church's mark is two facing crescents — the right one raised — that together form an
offset "O". The reference artwork is `public/images/logo/oeci-mark-official.png`, the
96 × 114 PNG the church supplied; it is kept byte-identical and is never edited.

The symbol is that same mark rebuilt as vector geometry — two stroked elliptical arcs
with a constant stroke weight and round terminals — instead of an automatic bitmap
trace. The earlier trace (`build-icons.mjs`) could only approximate the artwork at 96 px,
so every icon it produced had stair-stepped edges; the 1200 × 630 social card showed
them most clearly.

The rebuild is measured from the reference rather than guessed. Thresholding the official
PNG and walking its ink gives:

| Measurement | Reference | Rebuild |
|---|---|---|
| Ink box aspect (w ÷ h) | 0.475 | 0.464 |
| Stroke weight ÷ height | 0.143 | 0.152 |
| Channel at mid-height ÷ stroke | 1.17 | 0.94 |

Those ratios drive the parameters in `scripts/build-brand-assets.mjs`. The script then
rasterises the pair at 24× and trims the `viewBox` to the real ink box, so no file
carries a margin it does not need.

### Colour

* **On the page** the mark is inlined and inherits `currentColor`: near-black on light
  surfaces, warm white on the navy header and footer, brand gold on the crest panel. One
  asset, every theme, no tile behind it.
* **As an icon** it is a single solid gold, `#A9833C`. The display gold (`#C8A45C`) only
  reaches 2.4:1 against white, and a browser tab is often white; at 16 px that reads as a
  smudge. `#A9833C` clears 3:1 on white *and* 4.5:1 on a dark tab bar, so one transparent
  file is legible in either theme. A navy-and-gold two-tone was tried first and lost half
  the mark on a dark tab, where the navy crescent vanished.

Apple touch and maskable icons carry the brand ink ground because iOS and Android
composite the launcher icon on a ground of their own choosing — that is the platform's
icon shape, not a decorative frame.

## Regenerating

```
npm run brand
```

Writes, deterministically:

* `public/brand/oeci-symbol.svg`, `oeci-symbol-mono.svg`, `oeci-mark.svg`
* `public/brand/oeci-logo.svg`, `oeci-logo.png`
* `public/favicon.ico` (16/32/48 PNG-in-ICO), `public/icons/favicon-{32,48,96}.png`
* `public/icons/icon-{192,512}.png`, `apple-touch-icon.png`, `maskable-512.png`
* `public/icons/logo-mark.svg`, `public/icons/oeci-logo-512.png`
* `public/og-image.jpg`

Nothing is hand-edited in `public/icons/` or `public/og-image.jpg`: run the script.

## Regenerating without a font stack

`oeci-logo.png` and `og-image.jpg` set their wordmark in the brand serif with a Georgia
fallback. libvips resolves that through fontconfig, so the exact face depends on the
generating machine. The two files are checked in, so a normal build never regenerates
them. Inside the site, `<LogoLockup />` always uses the real brand typeface.

## What to check after a change

1. The symbol still reads as an "O" at 16 px, in light and dark.
2. The three assets above are still distinct — no icon carries a wordmark, no social
   card is used as an icon.
3. `viewBox` is tight: no file has a built-in margin.
4. `npm run brand` is deterministic: running it twice produces identical files.
