# Asset Placement Plan — revised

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

**Status:** PLANNING ONLY · **NOTHING MOVED, CROPPED, EDITED, UPSCALED OR COMMITTED**
**Supersedes:** the placement and rejection judgements in
`docs/ASSET-TRANSFER-PLAN.md` §2 and §4
**Branch:** `arena/56f524f6-overcomersembassychurchinterna` · HEAD `6e1bcdc`
**Prepared:** 2026-12-03

Read-only. Six uploads remain untouched in `/tmp/arena-coding-uploads/` — outside
the repository. `public/` still holds 9 files. `data/pglite` unchanged
(`e2aeec21…22e2`, 1136 files). Nothing pushed, merged or deployed.

---

## 0. What I got wrong, and what the measurement shows

**You are correct.** I conflated "is this the official logo" with "is it suitable
at this size". Those are independent facts, and the second one is answerable by
measurement rather than by judgement. I measured, and **the header case works.**

| Claim I made | Verdict |
| --- | --- |
| "The logo is not usable at 96 × 114" | **Wrong as stated.** Unusable *for PWA icons, the OG image and the hero* — usable, natively, in the header, footer and auth cards |
| "It must be replaced, not corrected" | Half right. The official mark **never needs correcting**; the *reconstruction* should still be removed from service because its proportions (0.769) don't match the real mark (0.837) |
| Treating official status as resolution-dependent | **Wrong.** Official is a provenance fact. Suitability is a per-slot technical fact. Permission is a legal fact |

Measured from the file, not estimated:

| Property | Value |
| --- | --- |
| Canvas | 96 × 114 px |
| Mark bounding box | 82 × 98 px |
| Aspect ratio | **0.837** |
| Background | opaque near-black, `rgb(~10,12,15)` = `#0a0c0f`, uniform to within ±13/765 |
| Alpha channel | present but **0 fully transparent pixels** — the background is painted, not transparent |
| Format | PNG, sRGB |

---

## 1. Five separate statuses — never collapsed again

This is the core correction. Every asset now carries five independent facts, and
one never implies another.

| Status | Question | Who decides |
| --- | --- | --- |
| **A. Official identity** | Is this the church's actual artwork or a real photograph of this church? | **Church leadership** |
| **B. Technical suitability** | Does it meet the pixel requirements of this specific slot? | Engineering, by measurement |
| **C. Publication permission** | May we lawfully publish it, for these people, with this credit? | **Rights holder + church** |
| **D. Higher-resolution availability** | Does a better source exist, and is it needed? | Engineering, stated per slot |
| **E. Provenance** | Where did it come from, who supplied it, when? | Recorded, not assumed |

A logo can be **A = official, B = suitable in the header, B = unsuitable as an
icon, C = fine, D = needed for icons**. That is precisely the situation here, and
the old plan wrongly collapsed it into "not usable".

---

## 2. The official logo — per-slot suitability verdict

The header renders `LogoLockup` with `LogoMark size={30}` at desktop
(`src/components/brand/logo.tsx:78`). Source mark is 98 px tall.

| Slot | Rendered size | Scale from 98 px | Verdict | Why |
| --- | --- | --- | --- | --- |
| **Site header** | 30 px tall | **0.31×** | **SUITABLE — native quality** | Downscaling a 98 px mark to 30 px keeps it sharp. This is the primary brand impression and it works |
| **Footer** | 46 px tall | 0.47× | **SUITABLE** | Same reasoning |
| **Auth card / password / security** | 40 px, 30 px | 0.41×, 0.31× | **SUITABLE** | |
| Home "Our shepherd" band | 104 px | 1.06× | **MARGINAL** | Barely upscaled; acceptable but noticeably softer. Recommend dropping to ≤98 px |
| Academy attempt runner | 26 px | 0.27× | SUITABLE | |
| **Home hero** | 620 px | **6.33×** | **UNSUITABLE** | 6× upscale is visibly soft. Needs the high-resolution source, or the slot renders the display wordmark instead |
| **PWA icons** (192, 512, maskable, apple-touch) | 192–512 px | 2–5× | **UNSUITABLE** | Manifest icons at 512 px from a 98 px source will look blurred on a phone home screen. Needs ≥512 px source |
| **OG / social share image** | 1200 × 630 | — | **UNSUITABLE** | Needs ≥1200 px source |
| Favicon 32 px | 32 px | 0.33× | SUITABLE | |

**So: the official logo can go into the header, footer and auth surfaces now.**
Three slots need a better source (§5). No slot needs the reconstruction.

### 2.1 One real technical blocker in the header — the opaque background

The logo's background is **painted opaque near-black `#0a0c0f`**, not transparent
(`0 of 10 944 pixels are transparent`). The header background is `#070B16`.

**Delta: `rgb(10,12,15)` vs `rgb(7,11,22)`** — a difference of `+3, +1, −7`.

In practice that is a **very subtle, slightly warm-grey rectangle around the mark
on a slightly blue-black header**, visible as a faint square edge most clearly on
the transparent-over-hero header state (`bg-gradient-to-b from-black/45`), where
the header sits over imagery and the logo's own dark box would read as a patch.

This is **not** a reason to reject the logo, and **not** something I will silently
"fix". Options, in order of preference:

| Option | What it involves | Recommendation |
| --- | --- | --- |
| 1. Receive a transparent-background version | the same official artwork with alpha | **ask for it** — cleanest, zero editing |
| 2. Place as-is on a header that is solid `#070B16` | no image editing; adjust the header's gradient state so it stays solid behind the lockup | acceptable; the 3/1/7 delta is near-invisible on solid dark |
| 3. Knock out the background to transparent | image editing of the official mark | **not without your explicit approval** — editing official artwork is your call, not mine |

**My recommendation: option 1, with option 2 as the fallback that needs no
editing.** I will not perform option 3 on the official mark unless you ask.

**One resampling point.** Displaying at 30 px means the browser resamples 98 px
downward; done in CSS that is fine, but serving a **pre-scaled 2× asset (60 × 71)**
and letting the device pixel ratio handle the rest gives slightly crisper edges
than letting the browser downscale from 96. Either works; worth deciding at
integration, not now.

---

## 3. Final asset register

Five statuses per asset. **No asset is approved for publication.**

| Asset | A. Official | B. Suitable | C. Permission | D. High-res needed | E. Provenance |
| --- | --- | --- | --- | --- | --- |
| **Logo** `Screenshot 2026-12-02 234849.png` | **OFFICIAL** — church's actual mark | header/footer/auth **yes**; hero/icons/OG **no** | n/a (church's own mark) | **yes** — icons, OG, hero | supplied 2026-12-03 |
| Portrait 1 — yellow outfit | unconfirmed | yes at portrait sizes | **NO — studio watermark, unconfirmed** | unknown | supplied 2026-12-03 |
| Portrait 2 — green brocade | unconfirmed | yes | **NO — studio watermark, unconfirmed** | unknown | supplied 2026-12-03 |
| Portrait 3 — blue check | unconfirmed | yes | **NO — studio watermark, unconfirmed** | unknown | supplied 2026-12-03 |
| Congregation 1 — `225843` | **yes** (real congregation) | gallery **yes**; hero **no** | **NO — consent + FB chrome** | yes for hero | supplied 2026-12-03 |
| Congregation 2 — `225939` | **yes** | gallery **yes**; hero **no** | **NO** | yes for hero | supplied 2026-12-03 |

**Head Pastor attribution: UNASSIGNED** on all three portraits, per your
instruction. No caption, alt text or metadata may name Prophet Robert Darko
Frimpong until you identify the photograph.

---

## 4. Placement — what may be placed, and what must not

### 4.1 The one asset that can be placed now

**Only the official logo**, and only into the three suitable slots.

| Path | Source | Condition |
| --- | --- | --- |
| `public/images/logo/oeci-mark-official.png` | the supplied file **byte-identical**, not re-encoded | your go-ahead; I will not place it while "do not move" stands |

Nothing else moves. The three portraits and both congregation photographs stay
**outside** `public/` — they are not publishable, so they are not web assets yet.

### 4.2 Where the non-publishable originals live

Because they must persist but must not be served by the web server:

```
assets-private/            ← NOT under public/, never served, git-ignored
  portraits/
    portrait-01.png        ← watermarked, awaiting clean originals
    portrait-02.png
    portrait-03.png
  congregation/
    fb-worship-01.png      ← FB chrome present, awaiting consent
    fb-worship-02.png
  originals/
    logo-official-96x114.png   ← the official source file, kept unmodified
```

`assets-private/` would be added to `.gitignore` — so the identification images are
retained on disk for reference, are never served to the internet, and never enter
the repository history. **This requires a one-line `.gitignore` change**, which is
a file change and therefore needs your approval like anything else.

**Alternative if you prefer zero file changes:** leave everything where it is, in
`/tmp/arena-coding-uploads/`. The risk is that `/tmp` is ephemeral — the files
would not survive a sandbox reset, and you would need to re-upload. I recommend
`assets-private/` precisely to avoid that.

### 4.3 Directory structure for when permission arrives

```
public/images/
  logo/
    oeci-mark-official.png      ← official, placed now
    oeci-mark-official@2x.png   ← pre-scaled for the header
    oeci-mark-inverse.png       ← only if supplied, or approved recolour
  people/
    head-pastor-portrait.webp   ← only after identification + permission
    head-pastor-secondary.webp
  congregation/
    worship-01.webp             ← only after consent
    worship-02.webp
  place/
    headquarters-exterior.webp
```

Every reference is a fixed path through `LogoMark` and `public/images/`, so
replacing any file later is a **file drop, never a redesign**.

---

## 5. The additional high-resolution sources needed

Stated per application, with the minimum that would clear it.

| # | Application | Current source | Minimum needed | Consequence if absent |
| --- | --- | --- | --- | --- |
| 1 | **PWA manifest icons** (192, 512, maskable) | 98 px mark | **≥512 px**, ideally SVG | Home-screen icon looks blurred on phones; the manifest cannot ship |
| 2 | **Open Graph / social share** (1200 × 630) | 98 px mark | **≥1200 px** | Shared links show a soft or missing preview image |
| 3 | **Home hero mark** (620 px) | 98 px mark | **≥620 px**, ideally SVG | Hero uses the display wordmark instead of the mark, or accepts softness |
| 4 | Header / footer / auth | 98 px mark | **none — current file suffices** | — |
| 5 | Print, signage, large-format | 98 px mark | **SVG only** | Out of scope for this project |

**The single best answer to 1–3 is the SVG.** One vector file replaces every size,
renders at 30 px and 620 px with identical sharpness, is a few kilobytes, has a
transparent background by construction (solving §2.1 too), and can be recoloured
for light surfaces in one CSS property. **If you can obtain only one more file,
make it the SVG.**

**Until then**, icons 1–3 are simply not generated, and the manifest keeps the
existing derived icons. Nothing breaks; the PWA icon is just not the official mark
yet. That is an honest, visible-to-us-only gap, not a published falsehood.

---

## 6. The three portraits — handling, unchanged in substance

| Rule | Implementation |
| --- | --- |
| Do not remove the watermark | no editing of any kind |
| Do not publish without permission | kept outside `public/`, never served |
| Do not attribute | no name in alt text, caption or metadata |
| Retain the files | preserved in `assets-private/portraits/` |
| Obtain clean originals | request to the portrait studio in your name |

**What to ask the studio for:** the unwatermarked originals at full resolution, plus
written permission to publish on the church website — and whether they want a
credit line. If they prefer to be credited, a small "Photography: <studio>, Ghana"
in the footer or near the portrait satisfies both the licence and the courtesy.

---

## 7. The congregation photographs — use proposal

### 7.1 Suitability

| Property | `225843` | `225939` |
| --- | --- | --- |
| Dimensions | 1154 × 825 | 1376 × 826 |
| Usable area after cropping chrome | ~1060 × 720 | ~1270 × 720 |
| Gallery slot (≈800 px wide) | **yes** | **yes** |
| Full-bleed hero (≥1600 px) | **no** | **no** |
| Subject matter | congregation at worship, festive garlands, prayer | second view, same gathering |

Both are genuine, both are good, and they are different frames (mean pixel
difference 63.7/255 — not duplicates). They are exactly the documentary quality
that makes a church site feel real.

### 7.2 Cropping — what is lawful and what is not

| Element | Action | Note |
| --- | --- | --- |
| Facebook logo, close button, zoom/search/tag/delete icons | **crop out** | third-party UI, not part of the photograph |
| Prev/next arrows over the image | **crop out** | same |
| Black letterbox frame | **crop to photo edge** | not part of the photograph |
| People in the frame | **do not crop out to avoid consent** | consent is the answer, not evasion |
| Compressing/re-encoding | fine | our own copy of our own screenshot |

Cropping past someone to avoid needing their consent would be misrepresenting the
photograph. That is the line: **chrome out, people in.**

### 7.3 Consent — the governing constraint

These images show identifiable individuals, **including people who appear to be
minors**. That makes consent a safeguarding matter, not a formality.

| Requirement | Detail |
| --- | --- |
| Church confirmation | that those depicted consent to publication on a public website |
| Minors | parent/guardian consent for anyone under 18 |
| Revocable | a way to remove an image promptly if someone withdraws |
| Alternative if consent is unattainable | **blur faces**, or do not publish |
| Default if unknown | **do not publish** |

**My recommendation:** publish only after the church confirms consent for the
people visible, and treat any objection as immediate grounds for removal. If
consent for a specific person cannot be obtained, that image is not used rather
than published with a blurred face — blurring a congregation photograph usually
looks like an accident and undermines the authenticity it was chosen for.

### 7.4 Proposed gallery strip

| Property | Proposal |
| --- | --- |
| Location | home page, after the first-time-visitor section; `/about` |
| Minimum images to render | **4** — otherwise the section does not appear at all |
| Layout | horizontal strip, equal height, cropped to a consistent aspect ratio |
| Currently available | **2** (both awaiting consent) |
| Therefore status | **does not render yet** — correct, not a failure |

Two images would look thin; four or more reads as evidence of a living church.
Until four approved images exist, the section stays absent rather than looking
sparse.

---

## 8. Revised placement plan — all assets, all statuses

| # | Asset | Placement | Requires | Status now |
| --- | --- | --- | --- | --- |
| 1 | Official logo — header, footer, auth | `public/images/logo/oeci-mark-official.png` | your go-ahead (no permission issue — church's own mark) | **ready to place** |
| 2 | Official logo — PWA icons | `public/icons/*` | ≥512 px source | **blocked on D** |
| 3 | Official logo — OG image | `public/og-image.jpg` | ≥1200 px source | **blocked on D** |
| 4 | Official logo — hero (620 px) | `src/app/(site)/page.tsx:46` | ≥620 px source, or use the display wordmark | **blocked on D** |
| 5 | Portraits ×3 | `assets-private/portraits/` only | permission + identification | **blocked on C + A** |
| 6 | Congregation ×2 | `assets-private/congregation/` only | consent | **blocked on C** |
| 7 | Congregation gallery | `public/images/congregation/` | consent **and** ≥4 images | **blocked on C + count** |
| 8 | HQ exterior | `public/images/place/` | file + permission | not supplied |

---

## 9. What can proceed without any asset

Unchanged from the correction plan, and worth restating because asset work is now
clearly de-risked:

| Work | Blocked by |
| --- | --- |
| Confirmed service times, address, GPS into the DB | your approval of publishable contact details only |
| Removal of administrative language from public pages | nothing |
| Date-only event migration (`008`) + three unpublished records | numbering confirmation |
| Replacing the reconstruction with the official mark in 3 slots | your go-ahead |
| Image component scaffolding + `public/images/` structure | nothing |
| Logo state model `official` / `interim` / `missing` | nothing |
| Sermon records | the three summary texts |

---

## 10. Still needed

| # | Item | Blocks |
| --- | --- | --- |
| 1 | Go-ahead to place the official logo in header/footer/auth | the brand work |
| 2 | **SVG or ≥512 px** mark (one file solves icons, OG and hero) | PWA, social, hero |
| 3 | Transparent-background version, or approval of the solid-header fallback | clean header rendering (§2.1) |
| 4 | Who is the Head Pastor among the photographed men | any portrait use |
| 5 | Studio permission + credit preference | any portrait use |
| 6 | Consent for congregation members, especially minors | any gallery use |
| 7 | The three sermon summary texts | sermon records |
| 8 | Approval for `assets-private/` + one `.gitignore` line | retaining the originals safely |
| 9 | Publishable contact details | contact page, footer |
| 10 | Migration numbering (`008`) | date-only events |

**The official logo's status is recorded as OFFICIAL, unconditionally.** Its
suitability is a separate, per-slot technical fact — suitable natively in three
surfaces today, needing a larger source in three others.

**G3 remains unapproved.** Nothing moved, cropped, edited, upscaled, committed or
published.
