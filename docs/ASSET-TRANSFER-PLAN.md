# Asset Receipt & Transfer Plan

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

**Status:** RECEIVED-AND-ASSESSED · **NOTHING MOVED INTO THE PROJECT** · G3 unapproved
**Branch:** `arena/56f524f6-overcomersembassychurchinterna` · HEAD `6e1bcdc`
**Prepared:** 2026-12-03

Read-only assessment. The six uploaded files remain in
`/tmp/arena-coding-uploads/` — **outside the repository**, unmodified. No file was
copied into `public/`, no code was changed, `data/pglite` untouched
(`e2aeec21…22e2`, 1136 files). Nothing pushed, merged or deployed.

---

## 0. What I received — and three problems to resolve first

Six PNG files arrived. **None of them is yet fit to publish as-is.** That is not a
criticism of the photographs — the images are good — but every one is a
**screenshot of a screen**, carrying UI chrome, and the logo is far too small to
use.

| File | Size | What it appears to be | Usable as supplied? |
| --- | --- | --- | --- |
| `Screenshot 2026-12-02 234849.png` | **96 × 114** | The logo mark, white on near-black | **No — resolution** (§2) |
| `Screenshot 2026-12-03 225615.png` | 611 × 836 | Head Pastor, yellow outfit, yellow background | **No — watermark** (§3) |
| `Screenshot 2026-12-03 230042.png` | 646 × 876 | Head Pastor, green brocade suit, yellow background | **No — watermark** (§3) |
| `Screenshot 2026-12-03 225640.png` | 623 × 819 | Head Pastor, blue check shirt, grey background | **No — watermark** (§3) |
| `Screenshot 2026-12-03 225843.png` | 1154 × 825 | Congregation, worship, festive garlands | **No — Facebook UI overlay** (§4) |
| `Screenshot 2026-12-03 225939.png` | 1376 × 826 | Congregation, second view | **No — Facebook UI overlay** (§4) |

The duplicate filename in the attachment list (`225843.png` twice) is one file —
both entries resolve to the same 1 663 807-byte image. Five distinct photographs
plus the logo, not seven distinct assets.

### 0.1 The one decision this forces

**A screenshot is not an asset.** Rescuing it means either cropping UI chrome out
(possible for §4, impossible for §2) or asking you for the underlying file
(always better). My recommendation is **ask for the originals in all six cases**,
and I explain exactly what to request in §6 — it is two minutes of your time and
avoids fabricating detail.

---

## 1. How to transfer safely — the short answer

**The channel you already used is the right one.** Uploads land in
`/tmp/arena-coding-uploads/`, which is **outside the Git working tree**. That is
exactly what we want: **large binaries should never be committed to this
repository.**

Why that matters concretely: the repository currently has **no** content imagery
and a clean history. Adding 6–20 MB of photographs to Git would bloat every future
clone permanently — Git keeps every version of every binary forever, and no later
deletion removes it. This has not happened yet, and should not.

**Recommended flow:**

| Step | Action | State |
| --- | --- | --- |
| 1 | You upload the **originals** (not screenshots) via this chat | the channel that works |
| 2 | I inspect each: dimensions, EXIF, GPS, watermark, consent | read-only |
| 3 | I write a manifest and a processing script, run it on **copies** | nothing published |
| 4 | Processed files are placed in `public/images/` at agreed paths | **only after your confirmation** |
| 5 | I record provenance in `docs/CONTENT-CHECKLIST.md` | after step 4 |

**What not to do:** do not add the originals to Git, do not commit `public/images/`
photographs until we have agreed how they are stored (§7.2), and do not paste base64
image data into a message — uploads are the reliable path.

---

## 2. The logo: not usable at 96 × 114

Measured from the file itself:

| Property | Value |
| --- | --- |
| Canvas | **96 × 114 px** |
| Mark bounding box | 82 × 98 px, offset x 1–82, y 9–106 |
| Aspect ratio (mark) | **0.837** |
| Contrast | white mark on ~`#2d3135` background |
| Format | PNG, sRGB, alpha channel present but background is opaque |

**Why this cannot ship.** The header renders the mark at up to 40 px height; the
manifest icons need **512 × 512**; the Open Graph image needs width ≥ 1200. Scaling
96 px of source to any of those produces a blurred, soft-edged mark — the single
most visible sign of an unfinished site, on every page.

**Also note the ratio.** The existing reconstruction uses a **100:130 (0.769)**
viewBox. The real mark measures **0.837** — noticeably wider. This confirms the
reconstruction's proportions were wrong, which is a concrete reason not to keep
tuning it. It should be replaced, not corrected.

**What is needed:** the original artwork, ideally **SVG** (infinitely scalable,
tiny, perfect for a logo), or PNG at **≥ 1200 px** on the long edge with a
**transparent** background, plus a version in the church's dark ink colour for
light surfaces (or permission to recolour, since a single-colour mark is trivial
to render in any colour from SVG).

**Interim position until it arrives:** the reconstruction stays, marked `interim`
in code and admin, and — per my earlier recommendation — **not** badged to
visitors. I will not upscale the 96 px file and pass it off as the mark.

---

## 3. The three portraits: excellent photographs, but watermarked by a studio

This is the item that needs your attention most, and it is not a technical
nitpick.

Each portrait carries a photographer's watermark in the lower area — a script
studio signature with **"PHOTOGRAPHY / GHANA"** beneath it. I cropped and
enlarged the region to confirm: it is a studio credit, not a church mark. The
name itself is deliberately not reproduced in this repository.

**Publishing them as-is would present another business's branding as part of our
website.** Even where a photographer permits use, embedding their signature into a
church homepage is not how a licence normally works; and if they have *not*
permitted it, it is a straightforward infringement.

| Check | Result |
| --- | --- |
| Watermark present | **yes, all three portraits** |
| Removable by cropping | **no** — it sits over the subject's lower body/background, cropping it would destroy the composition |
| Removable by editing | technically yes, **and I will not do it** — removing a photographer's credit is a licence violation, not an image-cleanup step |

**Three acceptable routes, in order of preference:**

1. **Obtain the clean, unwatermarked originals from the portrait studio**, with
   written permission for the church to publish them on its website. Best result:
   full resolution, no legal ambiguity, and a credit line can be added in the
   footer if they ask for one.
2. **Use the watermarked versions with an explicit visible credit**, if and only
   if the photographer permits it — e.g. a small "Photography: <studio>, Ghana"
   line near the portrait. Acceptable but visually compromised.
3. **Do not use them.** Commission or obtain different portraits.

**What I need from you:** which route, and — for route 1 or 2 — confirmation that
you have the photographer's permission, plus whether they want a credit line.

**A second identification question I must ask rather than assume.** The three
portraits show a man in his twenties or thirties with a short beard; the
congregation photograph shows a different man, older, in a beige tunic, as the
central figure. `CHURCH.headPastor` names **Prophet Robert Darko Frimpong** as Head
Pastor. **I am not going to guess which of these men is the Head Pastor.** Please
tell me explicitly:

- are the three studio portraits of the Head Pastor?
- is the older gentleman in the congregation photograph also the Head Pastor, or
  another minister, or a member?
- may the congregation photographs be captioned as such?

Attribution errors on a church website are worse than missing photographs, and
this is exactly the kind of detail I will not invent.

---

## 4. The two congregation photographs: real and good, but screenshots

Both are genuine documentary photographs of a congregation at worship — festive
garlands, plastic chairs, people in prayer. As a *pair* they work well for a
gallery strip, and they are precisely the kind of image the reference site's
quality rests on. Note the two are **not** near-duplicates: a downscaled
pixel comparison gives a mean difference of 63.7/255, so they are genuinely
different frames. Both are worth using.

The problems are mechanical and fixable:

| Issue | Detail | Fix |
| --- | --- | --- |
| **Facebook UI overlay** | Close button, Facebook logo, zoom/search/tag icons, delete icon, and prev/next arrows sit over the image | crop inward past the chrome; the subjects are centred enough to survive it |
| **Dark frame** | a black letterbox border surrounds the photo | crop to the photo edge |
| **Resolution** | 1154×825 and 1376×826 | usable for a gallery at ~800 px wide, **marginal for a full-bleed hero** (which wants ≥1600) |
| **Screenshot compression** | colours slightly flattened by the screen capture | acceptable; originals would be better |

**What is needed:** the original JPEGs/PNGs from Facebook (or the camera). If you
cannot retrieve them, I *can* crop these to remove the chrome — that is honest
retouching of our own screenshot, not fabrication — but the result is limited to
gallery use, not a hero image.

**Consent is not optional.** These show identifiable individuals, including
apparently young people. Publication needs the church's confirmation that those
depicted consent. This is a safeguarding question, and I would rather ask than
assume it. `docs/CONTENT-CHECKLIST.md` already lists "preferred photography … with
usage permission" as outstanding.

---

## 5. Where each asset will go

Agreed once, so future replacement never requires a redesign.

```
public/
  images/
    logo/
      oeci-mark.svg            ← official mark, transparent, vector (preferred)
      oeci-mark-dark.svg       ← ink version for light surfaces (if supplied)
      oeci-lockup.svg          ← mark + wordmark, if the church has one
    people/
      head-pastor-portrait.jpg ← primary portrait
      head-pastor-secondary.jpg
    congregation/
      worship-01.jpg
      worship-02.jpg
    place/
      headquarters-exterior.jpg
  icons/                       ← regenerated from the official mark
  og-image.jpg                 ← regenerated from the official mark
```

**Placement rules**

| Rule | Reason |
| --- | --- |
| Paths are **stable and semantic**, never the original filename | replacing `worship-01.jpg` needs no code change |
| Every image is referenced through `next/image` | responsive sizes, no layout shift |
| `next.config.ts` needs **no `remotePatterns` change** | all images are local files |
| Photographs are **processed before placement**: strip EXIF (including GPS), cap dimensions, convert to WebP/AVIF | privacy + performance |
| Original files are **never committed** | repository bloat (§1) |
| Alt text is written per image, describing what is shown | accessibility, WCAG 2.2 AA |

**Structural promise:** because every reference is a fixed path through
`LogoMark` and `public/images/`, swapping any asset later is a **file replacement**
— no component, page or token changes. That is the "replaceable without
redesigning" requirement, satisfied by structure rather than by discipline.

---

## 6. The exact files to request from you

Please upload these, in this priority order. Originals, not screenshots.

| Priority | File | Requirement |
| --- | --- | --- |
| **1** | Official church logo | **SVG** preferred; else PNG **≥1200 px** long edge, **transparent** background |
| **2** | Head Pastor portraits (the three studio images) | unwatermarked originals from the portrait studio, ≥1200 px long edge, **+ written publication permission** |
| 3 | Congregation photographs | original files exportable from Facebook, ≥1600 px wide |
| 4 | Headquarters exterior | if one exists, ≥1600 px wide |
| 5 | Congregation photographs (further) | 3–6 more for a gallery strip |

**If only #1 and #2 arrive, that is enough to start.** A sharp official mark and
one good portrait transform the header and the Head Pastor section; the gallery
can follow.

**Answer these alongside the files** (four short questions):

1. Which man is the Head Pastor — the studio portraits, the man in the beige tunic
   in the congregation photo, or both?
2. Do you have the studio's permission to publish the portraits, and do they want a
   credit line?
3. Do the people in the congregation photographs consent to publication on a
   public website?
4. For the logo: is there a light-colour version for dark backgrounds, and a
   dark-colour version for light backgrounds, or may we recolour a single-colour
   SVG?

---

## 7. How the transfer is verified — the receipt gate

I will not treat the transfer as complete on "uploaded". Each asset must pass:

| Gate | Check |
| --- | --- |
| 1 | File is an image and opens (not a corrupted upload) |
| 2 | **Resolution** meets the minimum for its intended slot |
| 3 | **No UI chrome** — no browser, OS, or Facebook overlay |
| 4 | **No third-party watermark** — or, if present, documented permission and credit |
| 5 | **EXIF/GPS** inspected and stripped on ingest |
| 6 | **Provenance** recorded in `docs/CONTENT-CHECKLIST.md` |
| 7 | **Consent** confirmed for images of identifiable people |
| 8 | Renders correctly at 360 px, 768 px and 1440 px widths |

**Current status: 0 of 6 files pass.** Every one fails gate 2, 3 or 4 — for
concrete, listed reasons, not preferences.

### 7.1 About storing photographs in this repository

Once processed, photographs in `public/images/` become part of the branch. That is
acceptable for a handful of optimised WebP/AVIF files (tens of KB each), but it
creates the permanence problem in §1. **Recommendation:** keep the *processed*
images in the repository (they are small and the site needs them), keep the
*originals* out of it entirely, and record the original filenames and sources in
the checklist so they can be re-derived later. No migration, no schema change —
photography is a filesystem concern.

### 7.2 Sermon summaries — no argument, just the mechanism

Understood, and recorded: **the three AI-generated summaries were supplied by the
church and are not to be described as never provided.** My earlier wording was
wrong on the fact of supply and I withdraw it. What I can state precisely from the
repository is narrower and still true: they are **not present in this branch and
were not transferred into it**, which is why I cannot create the records yet.

I will treat them as church-supplied content. When they arrive:

- stored verbatim in `sermons.summary`;
- `notes` prefixed `AI-generated summary — pending church review. Not a transcript.`;
- `is_published = false` until a named reviewer approves;
- `getSermons()` filters on `is_published = true`, so drafts cannot leak to
  `/sermons`, `/portal/teachings` or the sitemap.

**Transfer options for text**, all equally safe: paste into chat, upload a
`.txt`/`.docx`, or a Drive document. Unlike images there is no size or binary
concern. What I need per sermon: title, preacher, date, and the summary text.

---

## 8. What happens the moment assets pass

Sequence once the gate clears and you confirm:

| Step | Action |
| --- | --- |
| 1 | Process files on copies: strip EXIF, resize, convert to WebP, write alt text |
| 2 | Place under `public/images/` at the paths in §5 |
| 3 | Update `src/components/brand/logo.tsx` to render the official mark; set state `official` |
| 4 | Regenerate `public/icons/*` and `og-image.jpg` from the official mark via `npm run brand` (`scripts/build-brand-assets.mjs`) |
| 5 | Wire the portrait into home "Our shepherd" and `/about`; remove the public `PendingBadge` |
| 6 | Add the gallery strip — only once ≥4 approved photographs exist |
| 7 | Record provenance in `docs/CONTENT-CHECKLIST.md` |
| 8 | Verify at 360/768/1440 px, run the full test suite, `tsc`, build (0 DB files), `data/pglite` checksum |

**No design token, typeface or layout change is involved.** The identity work is
asset replacement plus removal of placeholder language — not restyling.

---

## 9. Answers still outstanding

| # | Question | Blocks |
| --- | --- | --- |
| 1 | **Logo at usable resolution** (SVG or ≥1200 px) | the header on every page |
| 2 | **Who is the Head Pastor** among the people photographed | the leadership section — I will not guess |
| 3 | **Studio permission**, and credit preference | publishing any portrait |
| 4 | **Consent** for identifiable congregation members | publishing any gallery image |
| 5 | **The three sermon summary texts** | creating the sermon records |
| 6 | Publishable contact details (§7 of `CORRECTION-PLAN.md`) | contact page, footer |
| 7 | Migration numbering confirmation (`008`) | the date-only event work |
| 8 | Approval state for the three programmes | publishing them |

**Nothing is blocked that does not need to be.** The confirmed church facts, the
removal of administrative language, the date-only event migration and the
image-component scaffolding can all proceed without a single photograph.

**G3 remains unapproved.** Awaiting your confirmation that all assets have been
received — they have not, on the evidence in §7 — before any file is placed in the
project.
