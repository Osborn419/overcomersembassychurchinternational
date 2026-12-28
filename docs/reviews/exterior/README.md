# Church exterior photograph — source and review history

**Final decision (2026-12-28):** the live “The Embassy” gallery uses
`public/images/people/church-premises.webp`, an optimized WebP derived directly
from the exact Arena-supplied daytime original archived at
`docs/photographs/OECI-daytime-exterior-original.jpeg` (SHA-256 `647582b1…`).
The night original is preserved separately at
`docs/photographs/church-premises-night-original.webp` and
`docs/reviews/exterior/church-premises-original.webp` (SHA-256 `88397eeb…`).
The composite and refined review files were discarded; the earlier Library
candidate is not used by the site.

The sections below are historical review material and do not describe the
current gallery asset.

---

## 0. Review round 2 — December 2026: the sunny request

The earlier candidate (below) lifted the night photograph but still read as *night*.
The owner has now asked for a **bright, beautiful sunny appearance**, guided by a
daylight reference, while keeping the real building.

**Where the sunny reference came from — stated plainly.** The repository's own
Library (`docs/`, `public/`, and this folder) contained **no sunny daylight
photograph**; the only sunny image available was the photograph the owner attached
to the task message itself (`WhatsApp Image 2026-12-27 at 13.02.45.jpeg`, 1600×1204).
That photograph is the sunny reference and the source of candidate A. It was checked
against the building and matches the real premises: same single-storey gable with
the same roofline proportions, central entrance flanked by two windows, the
neighbouring two-storey house on the right, a car parked at the right edge, and the
red-brick frontage visible in the door's glass reflection. If a *different* sunny
photograph was meant to exist in the Library, it could not be found and this review
worked from the attached one.

| | |
|---|---|
| **File in use today** | `public/images/people/church-premises.webp` |
| **Dimensions / size** | 719 × 1055 px (portrait), WebP, 74 186 bytes |
| **SHA-256** | `88397eeb…` — verified unchanged before and after this round |
| **Where it appears** | Homepage *church life* gallery grid (`src/components/site/gallery-grid.tsx`), slot id `premises` |
| **Registered in** | `src/lib/gallery.ts` — slot `premises`, label "The Embassy", `approved-church` |

### The two new candidates

**Candidate A — `church-premises-sunny-candidate.webp` (the recommendation).**
The owner-attached **genuine daylight photograph of the premises**, professionally
polished. The pass is deliberately light: +5% saturation, wide-radius local
contrast (`UnsharpMask r14 35% t4`) and edge-detail sharpening (`r2.2 110% t3`).
No geometry change, no elements added or removed, no sky or colour replacement, no
upscaling — 1600 × 1204 in and out. Measured: mean luminance 0.599, no highlight
clipping beyond 3.3% of pixels at the sky, no crushed shadows.

**Candidate B — `church-premises-bright-candidate.webp`.** The original **night
photograph re-graded** as bright as an honest photographic pass allows. Chroma
median denoise, edge-aware two-scale luminance denoise (structure measured on a
blurred copy so grain is not mistaken for edges), a lifted tone curve, cast
control pulling the violet out of the lifted midtones, chroma restoration and
edge-masked sharpening. It is far more readable than v1 and honest in its colours,
but the scene is still a lit building at night — a photograph cannot become
daylight. This is the honest ceiling for the night source.

**Recommendation:** Candidate A. It is the only candidate that can genuinely look
sunny, because it *is* daylight; it is also the sharper, larger image. Both remain
review-only until the Prophet's formal approval.

### The comparison sheet — `before-after-church-premises-v2.jpg`

Row 1: full frames of the original, the v1 candidate, candidate B and candidate A.
Row 2: 1:1 doorway details (note the violet cast in v1, the clean grain in B, and
the true brick in A's glass reflection). Rows 3–4: the exact `object-cover` gallery
cells at phone (2×) and desktop size, computed with the component's geometry.

Standalone placement crops: `sunny-candidate-phone-cell-2x.jpg`,
`sunny-candidate-desktop-cell.jpg`, `sunny-candidate-768w.jpg`,
`sunny-candidate-1440w-banner.jpg`, `bright-candidate-phone-cell-2x.jpg`,
`bright-candidate-desktop-cell.jpg`.

**Honest limitation:** those crops are computed with the same cover-and-centre
geometry the component uses, not captured from a browser — this build environment has no
Chromium. Once an asset is approved and applied, the 390 px layout workflow
(`.github/workflows/ui-layout.yml`) runs in a real browser and will capture the actual
placement.

### What was done, mechanically — `prepare-candidates-v2.py`

The reproducible script in this folder produces every v2 artifact from the two
sources. It first verifies the live asset's SHA-256, and verifies it again at the
end — the run is aborted if the public file is ever touched. No generative model
is involved anywhere; every operation is a classical photographic adjustment
(denoise, tone curve, cast control, local contrast, masked sharpening, saturation).

### How an approval would be applied

1. **Head Pastor / Prophet reviews** this sheet and picks a candidate.
2. If candidate A is approved, one follow-up pull request:
   * archives the genuine original in this folder (already present:
     `church-premises-original.webp`, SHA-256 `88397eeb…`) and re-verifies the hash
     before overwriting the public path;
   * copies the candidate over `public/images/people/church-premises.webp`, keeping
     the file name, path and gallery registration — **no code change needed**;
   * updates the gallery slot's alt text and intrinsic width/height in
     `src/lib/gallery.ts` to the new file's real values (719×1055 → 1600×1204
     landscape), because the scene's description genuinely changes from a night
     photograph to a sunny one;
   * runs the 390 px layout job and the production smoke test.
3. If declined, nothing happens: the original is still the asset.

No other photograph is affected. No stock image and no generated building was used
anywhere in this exercise.

---

## 1. Review round 1 — the previous (v1) candidate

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

## 2. Round 1 — what was done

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

**Review note, round 2:** v1 solved exposure but kept the night identity and
introduced a violet cast and smeared grain. Candidate B in section 0 supersedes it
for the night source, and candidate A — a genuine daylight photograph — is the
recommendation for the sunny appearance the owner has asked for.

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
| `before-after-church-premises-v2.jpg` | **Round-2 review sheet**: original / v1 / bright / sunny, full frames, 1:1 details, phone and desktop cells |
| `church-premises-sunny-candidate.webp` | **Candidate A (recommended)** — the owner-attached daylight photograph, polished; 1600 × 1204, 546 944 bytes — **not** referenced by the site |
| `church-premises-sunny-candidate-480w.webp` | Candidate A at 480 px wide (49 128 bytes) |
| `church-premises-bright-candidate.webp` | **Candidate B** — the night original re-graded bright; 719 × 1055, 55 048 bytes — **not** referenced by the site |
| `sunny-candidate-phone-cell-2x.jpg` / `sunny-candidate-desktop-cell.jpg` | Candidate A in the exact gallery-cell crops (338×254 phone @2x, 320×240 desktop) |
| `sunny-candidate-768w.jpg` / `sunny-candidate-1440w-banner.jpg` | Candidate A at tablet and wide desktop widths |
| `bright-candidate-phone-cell-2x.jpg` / `bright-candidate-desktop-cell.jpg` | Candidate B in the same cell crops |
| `prepare-candidates-v2.py` | The reproducible, hash-verifying script that produced every v2 artifact |
| `before-after-church-premises.jpg` | Round-1 review sheet (kept for the record) |
| `church-premises-enhanced-candidate.webp` | Round-1 candidate at 719 × 1055, 25 244 bytes — **not** referenced by the site |
| `church-premises-enhanced-candidate-480w.webp` | Round-1 candidate at 480 px wide, 13 982 bytes |
| `church-premises-original.webp` | Archived byte-identical copy of the live original (SHA-256 `88397eeb…`) |

The original stays exactly where it is, untouched, at
`public/images/people/church-premises.webp`.

---
## 5. Approval and how it would be applied

**Status, review of 21 December 2026 (round 1):** the reviewer's visual assessment was
**positive** (V4), but this is a reviewer's assessment, not the Prophet's approval: his
**formal written approval is still required** before anything is swapped, so the site
still serves the original.

**Status, round 2 (27 December 2026):** nothing has been swapped or wired into the site.
Both new candidates — and v1 — await the Prophet's review. Section 0 holds the current
recommendation: candidate A, the genuine daylight photograph of the premises.

1. **Head Pastor / Prophet reviews** the round-2 sheet and the candidate files.
2. If candidate A is approved, one follow-up pull request:
   * archives the genuine original (already present as `church-premises-original.webp`,
     SHA-256 `88397eeb…`) and re-verifies that hash before overwriting the public path;
   * copies the candidate over `public/images/people/church-premises.webp`, keeping the
     file name, path and gallery registration;
   * updates the slot's alt text and intrinsic dimensions in `src/lib/gallery.ts`
     (719×1055 portrait night shot → 1600×1204 landscape sunny one) — a real scene
     change, so the description changes with it;
   * runs the 390 px layout job and the production smoke test, and attaches a real
     screenshot of the homepage gallery on a phone.
3. If declined, nothing happens: the original is still the asset, and this folder stays
   as the record of what was considered.

No other photograph is affected. No stock image and no generated building was used
anywhere in this exercise.
