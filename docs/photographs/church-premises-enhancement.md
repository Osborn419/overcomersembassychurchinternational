# The church exterior photograph — what was changed, and how to undo it

**Historical note:** this document records the earlier night-enhancement work.
The live gallery subsequently uses the exact Arena-supplied daytime original,
archived at `docs/photographs/OECI-daytime-exterior-original.jpeg`; the night
original is archived at `docs/photographs/church-premises-night-original.webp`.
The composite and refined review files were discarded and are not website assets.

**Earlier asset:** `public/images/people/church-premises.webp` (gallery slot `premises`,
labelled "The Embassy", also used as the gallery's exterior frame).
**Date:** 2026-12-13.
**Original preserved at:** `docs/photographs/church-premises-original.webp`.

| | Original | Enhanced |
| --- | --- | --- |
| Dimensions | 719 × 1055 | 719 × 1055 (unchanged) |
| Composition | full frame | identical — **nothing cropped, resized or redrawn** |
| SHA-256 | `43dd9647d3191bef499295af44fca2ca985673718a01dbeb7f6337c228de327b` | `88397eebc9ec28845387cfb55f39151546345f9bf226a560b2f73ad559fdebdd` |
| File size | 81 KB | 72 KB |

## What the photo is

The church building at Sakumono at night: a lit doorway with people in it, a
parked car, the red-and-white blockwork, the roof edge, a window, a bin on the
forecourt. It is a phone photograph taken at night, so the darkness is real and
the sensor grain is real. The Head Pastor's concern — that the building cannot be
seen — is a genuine exposure problem, not a composition problem.

## What was done, in order

1. **Denoise first.** A 5×5 median pass before any lifting. Lifting shadows first
   multiplies the sensor grain, which is what makes a "brightened" phone photo look
   cheap.
2. **Shadow and mid-tone lift**, weighted by a sky mask, so the building and
   forecourt become readable while the sky stays a night sky. The doorway was
   rolled off instead of clipping to white.
3. **Sky smoothing only.** The sky carries no architectural information, so it is
   blended toward a wide blur; no cloud, star or colour was invented.
4. **Local contrast on structure only**, so the blockwork and the roof edge read
   without a halo around the building against the sky.
5. **Partial white balance** toward neutral on the mid-tones: the sodium lamp cast
   was dominating. Deliberately partial — the scene really was lit by warm lamps,
   and neutralising it completely would make the evening look like grey day.
6. **Gentle S-curve, highlight rolloff, small saturation restore, light sharpen.**

It is **not** an HDR composite, there is no sky replacement, no fake daylight, no
perspective "correction" of the building, and no crop. The result is what the same
frame would look like with a better exposure and a cleaner sensor.

## How it was checked

- Full frame reviewed at native size, then as a 1200 × 720 hero crop and a 390 px
  wide mobile crop. At both sizes the building, entrance, people in the doorway,
  car and roof line are clearly visible; the sky stays dark; no banding or halos.
- Reviewed in place on the site at 1440 px and 390 px widths (gallery grid).

## To undo

```bash
cp docs/photographs/church-premises-original.webp public/images/people/church-premises.webp
```

The original is byte-identical to what was in the repository before this change
(SHA-256 above), so this restores the previous state exactly. The enhanced file was
produced by the reproducible script recorded in this document's history; nothing
else in the repository references the original copy, so it can live outside
`public/` (which is why it does — every file in `public/images/people/` must be a
photograph the gallery actually renders, and a test enforces that).
