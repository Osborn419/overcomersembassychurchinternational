# OECI brand assets

Three different things, deliberately kept apart. Substituting one for another is the
mistake this document exists to prevent.

| # | Asset | Files | Used for | Never used for |
|---|-------|-------|----------|----------------|
| 1 | **Standalone traced symbol** | `public/icons/oeci-symbol.svg`, `public/brand/oeci-symbol.svg`, `public/favicon.ico`, `public/icons/*` | Browser tab, home-screen icon, PWA install, search-engine site identity | Page bodies, print, social cards |
| 2 | **Full church logo** | `public/brand/oeci-logo.svg`, `public/brand/oeci-logo.png`, and the in-site `<LogoLockup />` | Header, footer, auth screens, print, email signatures, partner artwork | Favicon, app icon |
| 3 | **Landscape social artwork** | `public/og-image.jpg` (1200 × 630) | Open Graph / X / WhatsApp link previews | Any icon slot |

The full in-site mark (`src/components/brand/logo.tsx`) and `public/icons/logo-mark.svg`
are restored byte-for-byte from `origin/main`. PR #38's traced standalone square emblem
is used only for favicons, PWA icons and metadata; it does not replace the full lockup.

## The symbol

The church's mark is two facing crescents — the right one raised — that together form an
offset "O". The original traced geometry is preserved in `public/icons/logo-mark.svg` and
`public/brand/oeci-mark.svg`; no replacement two-arc construction is used.

PR #38's square-safe derivation reads that original path verbatim, centres it on a
512×512 transparent canvas and scales it inside the maskable safe area. The SVG and PNG
assets are kept separately from the full symbol-plus-wordmark lockup and the landscape
social card. See `src/components/brand/oeci-symbol.test.ts` for the provenance, geometry,
size, transparency, metadata and separation checks.

### Colour

* **On the page** the full in-site mark inherits `currentColor`: near-black on light
  surfaces and warm white on the navy header/footer, subject to its restored component
  styling. The standalone icon source uses PR #38's brand gold `#C8A45C`.
* **As an icon** it is a transparent square symbol with no tile or frame. Apple touch,
  maskable and favicon rasters are generated from that same traced source.

## Regenerating

```
npm run brand
```

Writes, deterministically from the restored original trace:

* `public/icons/oeci-symbol.svg` and `public/brand/oeci-symbol.svg`
* `public/brand/oeci-symbol-mono.svg`
* `public/favicon.ico` (16/32/48 PNG-in-ICO), `public/icons/favicon-{32,48,96}.png`
* `public/icons/icon-{192,512}.png`, `apple-touch-icon.png`, `maskable-512.png`
* `public/icons/oeci-logo-512.png` for structured data

The generator intentionally does **not** write `src/components/brand/logo.tsx`,
`public/icons/logo-mark.svg`, `public/brand/oeci-mark.svg`, the full lockup
(`oeci-logo.svg/.png`), or `public/og-image.jpg`. Those separate assets are preserved as
checked in. No file in `public/icons/` should be hand-edited; regenerate the icon set
instead.

## Verification evidence

* `docs/reviews/logo-symbol/evidence-light.png` and `evidence-dark.png` are PR #38's
  original traced-symbol review images.
* `docs/reviews/logo-symbol/oeci-symbol.svg` is its standalone source copy.
* `docs/brand/verification.png` is the older reconstructed-arc review sheet and is not
  used as evidence for this restored brand configuration.

## What to check after a change

1. The in-site component and full-mark SVGs still match their `origin/main` source hashes.
2. The standalone SVG and core PNG icons still match PR #38's traced source assets.
3. The three asset classes above remain distinct — no icon carries a wordmark, no social
   card is used as an icon, and the full lockup is not replaced by the square emblem.
4. `npm run brand` is deterministic and leaves the preserved files unchanged.
5. `src/components/brand/oeci-symbol.test.ts` passes along with the full Node regression.
