# Church exterior photograph — enhancement for review

**Status: candidate. Not approved, not published, not wired into the site.**
The live site still serves the original file. Nothing in `public/` or `src/` has changed.

This folder exists so the Head Pastor can judge the enhancement before anything is
replaced. It is review material, not a website asset.

---

## 1. The photograph this is about

| | |
|---|---|
| **File in use today** | `public/images/people/church-premises.webp` |
| **Size / dimensions** | 74 186 bytes, 719 × 1055 px (portrait), WebP, sRGB |
| **Where it appears** | Homepage *church life* gallery grid (`src/components/site/gallery-grid.tsx`), slot id `premises` |
| **Registered in** | `src/lib/gallery.ts` — slot `premises`, label "The Embassy", width 719, height 1055, permission `approved-church` |
| **Current alt text** | "The Overcomers Embassy Church International building at Sakumono at night, lit doorway open, with the forecourt and a parked car in front." |
| **What it shows** | The church building at night from the forecourt: red-brick frontage with white rendered blocks, the lit open doorway with a person standing in it, a green bin beside the door, the parked SUV to the right, the neighbouring two-storey house behind, a light beam from a street lamp across the sky, and a person standing in the foreground |

Verified as the correct image: it is the only file matching `church-premises`, it is the
file the gallery slot points at, and the content matches the Prophet's description —
the outside of the church with a car parked in front, and it is dark.

**Measured darkness of the original:** mean luminance 0.217, median 0.192; 36% of the
frame sits below 0.15 luminance. It reads as a night photograph where the building is
visible but the forecourt, the car and the wall detail are lost.

---

## 2. What was done

A photographic pass, applied to the genuine file — no generative fill, no element added,
removed, moved or replaced, no upscaling, no crop:

1. **Noise reduction, matched to the scene.** Light denoise on the lit building (keeps
   the brick and roof edges), stronger denoise in the shadows (where phone noise lives).
2. **Colour-noise damping in the shadows**, which is what removes the purple and green
   mottling in the foreground without turning the building grey.
3. **Black-point lift (13%), gentle gamma (0.88) and +10% exposure** with a soft
   highlight shoulder — this is what opens the forecourt and the car while keeping the
   floodlit wall and the doorway from blowing out.
4. **Chroma restoration in the midtones** so the red brick keeps its colour rather than
   bleaching to grey when lifted.
5. **Local contrast (clarity) at a wide radius, 0.32** to put body back into the wall and
   the roof line.
6. **Edge-masked sharpening, 0.38**, applied only where there is structure, so noise is
   not sharpened and no halo forms around the doorway.
7. **A very slight warm bias** (+2% red) so the tungsten-lit frontage reads inviting
   rather than cold.

No colour replacement, no sky replacement, no sky "improvement", no added lighting
fixtures, no removal of the car, the bin, the people or the neighbouring house.

### Measured result

| | Before | After |
|---|---|---|
| Mean luminance | 0.217 | **0.368** (+69%) |
| Median luminance | 0.192 | 0.350 |
| Shadow share (below 0.15) | 36.3% | **0.3%** |
| Highlight clipping (above 0.98) | 0.0008% | 0.0013% (0.0005 of a percentage point more — no visible clipping) |
| Dimensions | 719 × 1055 | **719 × 1055 — identical** |
| File size | 74 186 bytes | **25 244 bytes** (WebP q82) |

The file got smaller while getting brighter: the original carried a lot of noise that
compressed badly.

---

## 3. How it will look where it actually sits

The gallery cell is `object-cover` in a 4:3 frame, two columns below 640 px. On a 390 px
phone the cell is about **169 × 127 px**; on desktop about 320 × 240. Because the source
is portrait and the cell is landscape, the page **crops to the middle band** — the
building and the car — and the sky and most of the foreground never appear.

The comparison sheet shows that exact crop: `before-after-church-premises.jpg`, bottom
row ("phone cell, as rendered" at 2×, and the 320 px desktop cell).

**Honest limitation:** those crops are computed with the same cover-and-centre geometry
the component uses, not captured from a browser — this build environment has no
Chromium. Once the asset is approved and applied, the 390 px layout workflow
(`.github/workflows/ui-layout.yml`) runs in a real browser and will capture the actual
placement, and that screenshot will be attached to the implementation PR.

---

## 4. Files in this folder

| File | What it is |
|---|---|
| `before-after-church-premises.jpg` | The review sheet: full before/after, 1:1 detail, phone and desktop cells |
| `church-premises-enhanced-candidate.webp` | The candidate at native 719 × 1055, 25 244 bytes — **not** referenced by the site |
| `church-premises-enhanced-candidate-480w.webp` | The same image at 480 px wide, 13 982 bytes, to show what a smaller source would weigh |

The original stays exactly where it is, untouched, at
`public/images/people/church-premises.webp`.

---

## 5. Approval and how it would be applied

**Status, review of 21 December 2026:** the reviewer's visual assessment is **positive** (V4).
This is a reviewer's assessment, not the Prophet's approval: his **formal written approval is
still required** before anything is swapped, so the site still serves the original. The original is now archived in this folder as
`church-premises-original.webp` (74 186 bytes, SHA-256 `88397eeb…`) — the swap must re-verify
that hash before overwriting the public path.

1. **Head Pastor / Prophet reviews** the sheet and the candidate file in this folder.
2. If approved, one follow-up pull request:
   * copies the candidate over `public/images/people/church-premises.webp`, keeping the
     file name, path, dimensions and gallery registration unchanged — so **no code
     change is needed at all**;
   * starts by archiving the genuine original in this folder as
     `church-premises-original.webp` — SHA-256 `88397eeb…`, 74 186 bytes, byte-identical to
     the file now live — so the original stays readable next to the review, not only in git
     history; then verifies that copy's hash before overwriting the public path;
   * leaves the alt text as it is, because the scene has not changed — still a night
     photograph of the same building with the car in front;
   * runs the 390 px layout job and the production smoke test, and attaches a real
     screenshot of the homepage gallery on a phone.
3. If declined, nothing happens: the original is still the asset, and this folder stays
   as the record of what was considered.

No other photograph is affected. No stock image and no generated image was used
anywhere in this exercise.
