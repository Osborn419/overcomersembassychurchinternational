# Head Pastor portraits — presentation derivatives

> **SUPERSEDED — read this first (2026-12-06).**
> This record predates the church's written confirmation of 2026-12-06 and is kept for
> audit history only. Several of its statements are now **wrong** and must not be relied on:
>
> 1. **The photographer's identity is unknown, and no attribution is guessed.** The church
>    has confirmed that the signature graphic is not the photographer's name and that it does
>    not know who made the portraits. No attribution is invented or published anywhere on the
>    site. Earlier drafts of this file speculated a studio name; that guess is retired and is
>    not recorded here.
> 2. **Permission is no longer outstanding.** The church has authorised publication of every
>    photograph it supplied. All twelve supplied files are accounted for in
>    `docs/premium-visual-review/PHOTOGRAPHS.md`, and ten are published.
> 3. **Permission is confirmed — nothing is outstanding.** The church has authorised publication
>    of the content and photographs it supplied. There is no pending church review, no unmet
>    approval and no consent still to obtain. Wherever this file speaks of permission being
>    outstanding, pending, "to be obtained" or awaiting church review, it is describing an earlier
>    position and is wrong now. The environment gate in `src/middleware.ts` is an operational
>    build flag, not a permission request.
>
> 4. **Anything the church never supplied stays unpublished — and that is not an approval.**
>    A biography, statement of faith or giving channel that has not been sent is absent because
>    there is nothing truthful to show, not because it is queued for approval.
>
> The current, authoritative records are `docs/ASSETS.md` and
> `docs/premium-visual-review/PHOTOGRAPHS.md`.

**Status: prepared for review. Not approved for publication. Not in a production asset path. No repository
change beyond this document and the derivative files under `docs/preview/final/`.**

Decision taken 2026-12-04: **Option A for all three portraits.**

---

## 1. What Option A actually is — and what it is not

Option A is a **safe interim solution**. It is *not* background removal.

| | Option A | Background removal ("cutout") |
| --- | --- | --- |
| Studio backdrop | **retained, untouched** | discarded, replaced by the site surface |
| Photographer's signature | **retained, untouched, exact pixels** | would be destroyed — the mark is painted on the backdrop |
| Alpha channel | none (opaque, as shot) | required |
| Dark-mode behaviour | the navy backdrop stays navy | adapts to whatever surface is behind it |
| Reversible? | yes — a further crop of the source | not without re-segmenting |

The purpose of Option A is narrow and deliberately so: **remove the screenshot chrome, change nothing else.**
Nothing inside the photographic frame has been repainted, re-lit, recoloured or reconstructed.

The studio backdrops are therefore a **known, accepted, temporary limitation**, not an oversight. They are the
photographer's work and they are being kept exactly as delivered until better source material arrives
(see §6).

---

## 2. What was removed

Each source arrived as a photograph inside a dark application window, imported into a phone screenshot. Two kinds
of non-photographic material were present, and both were removed by cropping — never by painting over:

| Portrait | Left bar | Right bar | Top bevel | Bottom | Crop applied |
| --- | --- | --- | --- | --- | --- |
| Primary | 32 px black | 25 px black | 5-row grey bevel (`#333`) | — | `32, 5, 554×831` |
| Secondary | 23 px black | 29 px black | 9-row grey bevel (`#333`) | **41-row Windows taskbar** | `25, 10, 591×831` |
| Tertiary | 30 px black | 17 px black | none | — | `30, 0, 576×819` |

Every boundary was located by measuring column-versus-column and row-versus-row deviation, not by eye, so the
crop stops on the first genuine photograph pixel. Pixels are removed only from **outside** the image; no pixel
inside the frame is altered.

The secondary's taskbar (browser band, Windows shell icons) is gone entirely. With it went the bottom of the
subject's trousers, which the taskbar already covered in the original — that loss is in the source, not in the crop.

---

## 3. Verification

The derivatives were re-checked against the sources pixel by pixel after writing:

| Portrait | Output | Perimeter black px | Perimeter `#333` px | Pixels differing from source |
| --- | --- | --- | --- | --- |
| Primary | 554 × 831 | 31¹ | 0 | **0 / 460,374 — bit-identical** |
| Secondary | 591 × 831 | 0 | 8² | **0 / 491,121 — bit-identical** |
| Tertiary | 576 × 819 | 2³ | 0 | **0 / 471,744 — bit-identical** |

¹ genuine corner shadow beneath the subject's hands, already present in the source at the same coordinates
(measured at `x165–205`, `y820–835`)
² mid-tone pixels inside the dark hem of the suit, not the `#333` window bevel
³ two pixels of the subject's dark jacket hem meeting the frame edge

Lossless WebP was used specifically so the signature survives **exactly**. Lossy encoding moved some stroke
pixels by up to 20 levels; lossless moves none.

### Watermark integrity

| Portrait | Signature | Stroke pixels | Preserved exactly | Added |
| --- | --- | --- | --- | --- |
| Primary | white, `x424–545 y639–755` | 1,161 | **1,161 (100.0%)** | nothing |
| Secondary | dark on yellow, `x78–166 y609–731` | 10,501 | **10,501 (100.0%)** | nothing |
| Tertiary | **none in source** | — | — | **nothing added** |

No recolouring, no re-inking, no inpainting, no erasure. The marks are the photographer's, on the photographer's
backdrop, as shot.

---

## 4. Attribution

The credit line **"Photography: <studio>, Ghana"** is rendered as HTML text beneath each photograph in
the presentation surfaces — never baked into an image. It is present in the preview pages and in every comparison
sheet in this deliverable.

Baking text into a derivative would make the attribution inseparable from the photograph and would be lost on any
future re-crop. Text-level attribution also remains correct if the images are later replaced with clean exports.

---

## 5. Files

Derivatives — `docs/preview/final/`:

| File | Size | Alpha | Notes |
| --- | --- | --- | --- |
| `primary.webp` | 554 × 831 | no | Option A, lossless |
| `secondary.webp` | 591 × 831 | no | Option A, lossless, taskbar removed |
| `tertiary.webp` | 576 × 819 | no | Option A, lossless |

Comparisons — `docs/preview/final/sheets/` (`primary.png`, `secondary.png`, `tertiary.png`): original beside
derivative at matched height, labelled, credited.

Detail — `docs/preview/final/closeups/`: `face-{primary,secondary,tertiary}.png` at 2.6×,
`watermark-{primary,secondary}.png` at 3.6×. Each panel pair is the **same crop region** in source and
derivative, so any retouching would be visible. There is none.

Sources, unchanged and byte-identical to delivery:

| Portrait | Path | Size | SHA-256 (first 16) |
| --- | --- | --- | --- |
| Primary | `public/images/people/head-pastor-portrait.webp` | 611 × 836 | `431bf4aa60301135` |
| Secondary | `public/images/people/head-pastor-secondary.webp` | 646 × 876 | `91d6f39263257db8` |
| Tertiary | `public/images/people/head-pastor-tertiary.webp` | 623 × 819 | `144a0fbd1dee0312` |

The derivatives are **presentation derivatives, not masters.** They live outside every production asset path.

---

## 6. The longer-term solution

Option A is explicitly interim. The preferred end state is **professionally prepared exports from the studio
Photography**: clean backgrounds chosen by the studio, at full resolution, with the photographer's preferred
attribution supplied in writing.

**What to request from the studio:**

1. **Full-resolution exports**, ≥1200 px on the long edge, without screenshot chrome.
2. **Background treatment of their choosing** — a clean solid, a soft gradient, or a transparent cutout. Their
   studio, their judgement; a professionally prepared background is worth more than anything that can be
   reconstructed from a screenshot.
3. **The signature policy they prefer** — signature retained on the image, supplied unwatermarked with a credit
   line, or both. This is their call, not ours, and nothing here should be taken as an attempt to work around it.
4. **Written publication permission** for website and social use, naming the church.
5. **Their exact credit wording**, so the caption matches what they want.

Until those arrive, Option A is what ships: honest, reversible, and damaging nothing.

---

## 7. Still outstanding before any of this goes live

> **Struck — permission is confirmed.** The church has authorised publication of every photograph it
> supplied, and has instructed that no photographer be named. ~~Publication permission from
> the studio, in writing.~~ is retired: no such name appears anywhere on the site and the guess was not the
> photographer's. Nothing in this section is a permission or approval request; it is a historical
> list kept for the record.
- Confirmation of the subject's name for the caption (currently unassigned — see `docs/ASSET-PLACEMENT-PLAN.md`).
- Approval of this treatment.
- A decision on dark-mode presentation: the navy studio backdrop reads well on the light theme but merges into a
  dark surface. If that proves unacceptable, the fix is the studio export, not a recolour of this file.

**No image in this set has been moved into a production asset path, published, or committed to canonical source.**

---

## 8. Website framing (approved direction, 2026-12-04)

Option A was accepted as the interim treatment subject to final visual review. The church directed that the site use
**tasteful framing, spacing and subtle borders so the darker portraits remain distinguishable against navy
surfaces.** Implemented in `docs/preview/theme.css` and `docs/preview/about.html`.

### The actual problem, measured

The primary backdrop is `#100e1c` and the dark page surface is `#070b16`. That is **1.03:1** — effectively the same
colour. An unframed primary portrait on a dark page has no visible edge at all. This is not a matter of taste; it is
a measurable failure of figure/ground separation.

### The solution

A matte and a hairline ring, applied **outside** the photograph. No pixel of any derivative is altered.

| Token | Dark | Light | Purpose |
| --- | --- | --- | --- |
| `--matte` | `#16233d` | `#f7f8fa` | the mount the photograph sits on |
| `--frame-ring` | `#5e7399` | `#6b7382` | 1.5 px hairline edge |

Ring values were chosen by measurement, not by eye. The dark ring must clear 3:1 against **three** different
surfaces, and an earlier candidate (`#566a90`) failed at **2.88:1** against its own matte. `#5e7399` clears all
three.

| Check | Dark | Light | Minimum | Result |
| --- | --- | --- | --- | --- |
| Ring vs page surface | 4.11:1 | 4.77:1 | 3.0 | pass |
| Ring vs its own matte | 3.27:1 | 4.49:1 | 3.0 | pass |
| Ring vs primary backdrop | 3.98:1 | 3.99:1 | 3.0 | pass |
| Portrait name vs matte | 14.21:1 | 16.70:1 | 4.5 | pass |
| Photographer credit vs matte | 7.18:1 | 5.75:1 | 4.5 | pass |

### Caption alignment

The three crops differ in aspect ratio (0.667, 0.711, 0.703). Left to size themselves, their captions land on
different baselines — visibly untidy in a row. The figure is therefore a flex column with a shared image height, and
each image is centred within it. The matte absorbs the remainder (about 12 px on the primary at a 340 px figure),
which reads as a matted print rather than as letterboxing.

### Attribution

The caption is now two lines: the subject's name above, the photographer's credit beneath, both as HTML text. The
credit remains legible at 7.18:1 dark / 5.75:1 light.

### What this does not fix

The dark backdrops still merge with a dark page in the *photograph's own* corners; the ring makes the **edge**
visible, which is what was asked. A softer, lighter background remains the territory of the studio export.

### Preview pages now use the derivatives

`about.html` and `photos.html` reference `final/{primary,secondary,tertiary}.webp`. The hero on `home.html` and
`mobile.html` still points at the originals, because replacing it requires re-checking the hero legibility contrast
(84% dark veil, 13.92:1), which is a separate task. That swap is deliberately outstanding.

**Still not published. Still not in `public/`.**

---

## 9. Approval recorded — 2026-12-04

**The three portrait derivatives and their framed presentation are approved as design assets.**

Approved by the church after inspection of the rendered comparison sheets and the framed Light/Dark presentations:

| # | Approved |
| --- | --- |
| 1 | The three portrait derivatives and their framed presentation in both Light and Dark themes |
| 2 | All three originals preserved byte-for-byte |
| 3 | The existing attribution retained beneath each portrait |
| 4 | Both original watermarks kept exactly as they are — not removed, modified, recreated, recoloured or added to |
| 5 | Homepage and mobile hero references remain on the original `img/head-pastor-secondary.webp` |
| 6 | Original photographs and derivatives kept as separate files |

### Standing conditions

- These are **approved design assets**, subject to the necessary **image-use permissions before public
  publication**. Approval of the design is not publication permission, and the studio's permission remains
  outstanding (§6, §7).
- The portrait work is **closed**. It is not to be redesigned or revisited unless a genuine technical issue arises.

### Verification at the point of approval

| Check | Result |
| --- | --- |
| Originals byte-identical | `431bf4aa60301135…`, `91d6f39263257db8…`, `144a0fbd1dee0312…` — unchanged |
| Primary signature | 1,161 / 1,161 stroke pixels byte-identical (100.0%) |
| Secondary signature | 581 / 581 core stroke pixels byte-identical (100.0%) |
| Tertiary signature | none in source; none added |
| Attribution present | beneath all three, as HTML text, both themes |
| Originals vs derivatives | distinct files, distinct hashes, distinct dimensions |
| Hero reference | `img/head-pastor-secondary.webp` in `home.html` and `mobile.html` |
| Production asset paths | untouched — `public/images/people/` still holds only the three originals |

### Honest note on a near-miss

During the framing work a bulk find-and-replace briefly repointed the homepage and mobile hero at a derivative. It
was caught on verification and reverted before anything shipped. The approved state is the reverted one, verified
against the original's hash. Recorded here because a silent change to an approved reference is exactly the kind of
error that should be visible rather than quietly corrected.
