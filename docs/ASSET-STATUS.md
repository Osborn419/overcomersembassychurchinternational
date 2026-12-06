# Asset status

> **SUPERSEDED — read this first (2026-12-06).**
> This record predates the church's written confirmation of 2026-12-06 and is kept for
> audit history only. Two of its statements are now **wrong** and must not be relied on:
>
> 1. **The photographer's identity is unknown, and no attribution is guessed.** The church
>    has confirmed that the signature graphic is not the photographer's name and that it does
>    not know who made the portraits. No attribution is invented or published anywhere on the
>    site. Earlier drafts of this file speculated a studio name; that guess is retired and is
>    not recorded here.
> 2. **Permission is no longer outstanding.** The church has authorised publication of every
>    photograph it supplied. All twelve supplied files are accounted for in
>    `docs/premium-visual-review/PHOTOGRAPHS.md`, and ten are published.
>
> The current, authoritative records are `docs/ASSETS.md` and
> `docs/premium-visual-review/PHOTOGRAPHS.md`.

**Recorded:** 2026-12-04
**Purpose:** one authoritative, current record of what exists, what does not, and what may not be called what. This
file supersedes the conflicting statements in `CORRECTION-REPORT.md` §11 item 3 and `ASSET-PLACEMENT-PLAN.md` §4.1.

---

## 1. What exists

| Asset | Path | Dimensions | Aspect | Size | Status |
| --- | --- | --- | --- | --- | --- |
| Official mark | `public/images/logo/oeci-mark-official.png` | 96 × 114 | 0.842 | 10.6 KB | **byte-identical to the supplied file**, SHA-256 `9d9b92cd93c9fd03…` |
| Portrait — primary | `public/images/people/head-pastor-portrait.webp` | 611 × 836 | 0.7309 | 28 KB | approved derivative |
| Portrait — secondary | `public/images/people/head-pastor-secondary.webp` | 646 × 876 | 0.7374 | 71 KB | approved derivative |
| Portrait — tertiary | `public/images/people/head-pastor-tertiary.webp` | 623 × 819 | 0.7607 | 72 KB | approved derivative |

Verified in the current session: the PNG has a valid IHDR at 96×114; all three WebP files have valid RIFF/WEBP
containers and aspect ratios identical to the three studio originals. The tertiary portrait was opened and inspected
visually — uncropped, watermark present, complete.

**These four files are preserved as they are.** They will not be regenerated, re-encoded, replaced, cropped, retouched,
recoloured or upscaled. The studio watermark stays visible and the photographer attribution stays beneath
each portrait.

## 2. What is missing

| Item | State |
| --- | --- |
| `private-assets/` (staging directory) | **absent** |
| Original studio PNGs — `studio-01-yellow.png` (611×836), `studio-02-green.png` (646×876), `studio-03-blue-check.png` (623×819) | **absent from the entire filesystem** |
| `private-assets/previews/` | **absent** |
| Uploaded reference copies in `/tmp/arena-coding-uploads` | 6 screenshots only — **the portrait originals are not among them** |

The originals were present earlier in this project and are no longer recoverable from the current workspace. They were
not deleted by me; the workspace was reset by the environment between sessions, which removed the staging directory and
the uploaded files. No claim is made that the database records derived from them were "deleted" — the database files
themselves are gone.

## 3. What may not be called what

- **The WebP files in `public/images/people/` are derivatives, not master files.** They are correctly derived — full
  aspect ratio, `fit:"inside"`, no upscale, no crop, no recolour — but they are not the originals and must never be
  described as such in documentation, commit messages or handover notes.
- The official mark **is** the original supplied file, byte-identical. It is the one asset where "master" is accurate,
  except that it is a 96×114 raster and **not** a vector master — see below.

## 4. Outstanding

| Item | Why it matters |
| --- | --- |
| Re-supply the three studio originals to `private-assets/` | The only copies of the approved portraits are now derivatives. If one is damaged, there is no source to rebuild from |
| Vector or 1200 px+ version of the official mark | The 96×114 raster cannot fill PWA icons, a social preview image or the large display slot without upscaling, which is refused |

Neither blocks the theme work, and neither changes what is published today.

---

# Addendum — framing revision (2026-12-04)

The earlier instruction not to crop was **revised by the project owner**, who authorised careful professional cropping
for website presentation. This addendum records the resulting analysis and proposed derivatives.

## Watermark finding — a correction to the record

| Portrait | Watermark present? | Location |
| --- | --- | --- |
| Primary (yellow shirt) | **Yes** | x450–562, y668–760 |
| Secondary (green suit) | **Yes** | x78–166, y645–731 |
| Tertiary (blue check) | **No** | none anywhere in the frame |

Statements earlier in this file and in `docs/REVIEW-REPORT.md` that all three carry the studio mark were **wrong for
the third**. Confirmed by a contrast-boosted full-frame inspection and by cropping the four corners at 2.4×. Nothing has
been added to the third, and the photographer attribution beneath all three remains as text.

## Defects found in the supplied files

| File | Defect |
| --- | --- |
| Primary | 32px black letterbox left, 25px right |
| Secondary | 23px black left, 29px right, **plus 36 rows of a Windows taskbar** across the bottom (rgb 47,64,97) — a screen-capture artefact, not part of the photograph |
| Tertiary | 30px black left, 17px right, plus a wide beige backdrop |

## Proposed presentation derivatives

| Portrait | Source | Crop | Result | Aspect |
| --- | --- | --- | --- | --- |
| Primary | 611×836 | `left:32 top:38 w:554 h:798` | **554×798** | 0.694 |
| Secondary | 646×876 | `left:23 top:16 w:594 h:824` | **594×824** | 0.721 |
| Tertiary | 623×819 | `left:62 top:0 w:520 h:819` | **520×819** | 0.635 |

Operation performed: **crop + re-encode only.** No stretch, distortion, retouch, recolour, background removal,
background replacement or AI processing. Aspect ratios are **not** forced to a common value; each file keeps its own,
and presentation containers use `height:auto` with no CSS cropping.

**Source preservation:** the three files in `public/images/people/` are unchanged — verified by SHA-256
(`431bf4aa…`, `91d6f392…`, `144a0fbd…`) before and after. Proposed derivatives live in `docs/preview/photos/` until
approved. A byte-identical copy of the sources is also held at `docs/preview/source/`.

**Outstanding risk, unchanged:** the studio originals are still absent from the workspace (§2). These crops are made
from the derivatives, which are 1:1 with the originals, so no additional quality is lost — but the originals would be
preferable for a final export.

---

# Addendum 2 — ML background removal (2026-12-04)

The colour-distance matte was rejected: it damaged the tertiary subject's face and left soft hair edges. It has been
deleted and must not be used. Its replacement uses a trained segmentation model.

## Method

| Step | Detail |
| --- | --- |
| Model | `u2net_human_seg` (ONNX), via `@imgly/background-removal-node` |
| Input | RGBA8 raw buffers — the library's own sharp decode path fails in this sandbox |
| Edge treatment | Background-colour un-mixing on partial-alpha pixels: `C = (O − (1−a)·B) / a` |
| Background | Subtle navy gradient from the site's dark-surface token |
| Watermark | Stroke detection inside a measured rectangle, forced opaque (see below) |
| Retouching | **None.** No smoothing, no cosmetic change, no colour grading of the subject |

## The watermark problem this exposed

A *person*-segmentation model classifies the photographer's signature as background. Measured alpha in the watermark
region:

| Portrait | Opaque | Partial | Transparent |
| --- | --- | --- | --- |
| Primary | **3.8%** | 2.5% | 93.8% |
| Secondary | 12.9% | 3.8% | 83.3% |

A naive application would have **deleted the studio mark from both photographs**. It is instead preserved by
detecting signature strokes inside a measured rectangle and forcing them opaque. The requirement to keep the watermark
visible is therefore met, but only because it was explicitly guarded.

**Known defect:** on the secondary the signature sits on the yellow paper. Removing that paper leaves the dark strokes
on navy, and un-mixing shifts them from near-black to gold. Legible, but **not the original colour**. Three options are
open — accept, retain a colour patch behind the mark, or use option A for that portrait.

## Output files

| File | Size | Watermark |
| --- | --- | --- |
| `docs/preview/photosML/primary.webp` | 554 × 798 | preserved |
| `docs/preview/photosML/secondary.webp` | 594 × 824 | preserved, hue shifted |
| `docs/preview/photosML/tertiary.webp` | 520 × 819 | none in source |

Sources remain byte-identical (`431bf4aa…`, `91d6f392…`, `144a0fbd…`). Nothing has been placed in a production asset
path or published.

---

## Addendum 3 — Option A adopted for all three portraits (2026-12-04)

The church chose **Option A for all three portraits** for consistency. The transparent tertiary cutout was
prepared, reviewed, and is **not** the adopted treatment; it has been retired from the deliverable.

Treatments applied, by measurement rather than by eye:

| Portrait | Crop | Output | Removed |
| --- | --- | --- | --- |
| Primary | `32, 5, 554×831` | 554 × 831 | 32 px L bar, 25 px R bar, 5-row `#333` bevel |
| Secondary | `25, 10, 591×831` | 591 × 831 | 23 px L bar, 29 px R bar, 9-row bevel, **41-row taskbar** |
| Tertiary | `30, 0, 576×819` | 576 × 819 | 30 px L bar, 17 px R bar |

Encoded **lossless WebP**. Lossy encoding was tested first and shifted some signature stroke pixels by up to 20
levels; lossless preserves all 1,161 primary and 10,501 secondary stroke pixels **exactly (100%)**. Each output was
compared against its source pixel by pixel: **0 differing pixels in all three.**

Three dark pixels remain on the primary's bottom edge. They are a genuine corner shadow already present in the
source at the same coordinates, not residual letterboxing — verified by direct comparison of the source region.

**Option A is an interim solution, not background removal.** The studio backdrops are retained unchanged and are a
known limitation. The preferred end state is professional exports from the studio at full resolution with
their chosen backgrounds and their preferred attribution in writing. Full detail in
`docs/PRESENTATION-DERIVATIVES.md`.

Sources remain byte-identical. Nothing moved into a production asset path. Nothing published.
