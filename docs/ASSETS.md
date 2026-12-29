# Images and media

This repository publishes **no photograph of a person in its default build**. Photographs of the
pastor and of the congregation exist and are wired up, but they sit behind an edge gate that is closed
unless an environment variable opens it.

**Permission is confirmed and nothing about it is outstanding.** The church has authorised
publication of the content and photographs it supplied. There is no pending church review, no
unmet approval and no consent still to obtain — for the church's own supplied material.

What remains is a purely **operational** build flag. A build has to be told that it is the public
site (`OECI_PUBLIC_PHOTOGRAPHS=1`), so a development or review deployment cannot publish by
inertia. That is a deployment safety control, not a permission question, and it is not something
the church needs to decide.

**The photograph files must be committed.** `public/images/people/` used to be listed in
`.gitignore`. A deployment builds from a git checkout, so an ignored file never reaches the build:
with the gate open, every portrait would have rendered as a broken image. The rule has been removed
and the ten files (1.2 MB in total) are now tracked. Keeping the gate is what protects a stray
deployment — **the files being absent from git protected nothing and broke the public build.**

| Gate | Opens | Photographs of people |
| --- | --- | --- |
| (none) | default build | no |
| `OECI_PREVIEW_PHOTOGRAPHS=1` | preview review only | yes |
| `OECI_PUBLIC_PHOTOGRAPHS=1` | public launch | yes |

The review build under discussion runs with the preview gate open. Within it, photographs appear on
the homepage, About, the gallery, ministries and events — not only in the gallery.

## What is published

| Asset | Path | Status |
| --- | --- | --- |
| Reference artwork | `public/images/logo/oeci-mark-official.png` | Supplied by the church. The PNG is byte-identical to the file the church provided. Kept untouched as the reference artwork. |
| Full in-site mark | `src/components/brand/logo.tsx`, `public/brand/oeci-mark.svg`, `public/icons/logo-mark.svg` | Restored byte-for-byte from `origin/main`; no reconstructed two-arc geometry. |
| Standalone traced symbol | `public/icons/oeci-symbol.svg`, `public/brand/oeci-symbol.svg` (+ `-mono.svg`) | PR #38's original traced square emblem, derived from the restored original path. Transparent, no tile, no frame. Used for site identity only. |
| Full church logo | `public/brand/oeci-logo.svg` / `.png` | Symbol plus wordmark, for print, email and partner use. Never used as an icon. |
| Application icons | `public/icons/*`, `public/favicon.ico` | Rendered from PR #38's traced standalone symbol by `npm run brand`; the full lockup and OG artwork are not regenerated. |
| Social preview | `public/og-image.jpg` | Landscape 1200×630 artwork. Contains no photograph. Never used as an icon. |

See `docs/BRAND-ASSETS.md` for how the three assets are kept separate and how they are regenerated.
| Pastor portraits | `public/images/people/head-pastor-*.webp` (4 files) | Genuine, church-confirmed. No photographer named. Gated — see below. |
| Congregation | `public/images/people/congregation-*.webp` (3 files) | Genuine, church-confirmed. Gated — see below. |
| Teaching | `public/images/people/teaching-pulpit.webp` | Genuine, church-confirmed. Camera watermark preserved. Gated. |
| Christmas artwork | `public/images/people/congregation-christmas.webp` | The church's own seasonal greeting. Gated. |

The mark is never distorted, recoloured or cropped to fit. It is inlined as vector and inherits the
surrounding text colour, so it is white on dark grounds and near-black on light grounds without a
second asset.

## Permission status of each photograph

### Photographer attribution — deliberately absent

**No photographer is named on the site.** The signature graphic in the studio portraits is
not the photographer's name; the church has confirmed that the photographer's identity is
unknown to it and has instructed that no attribution be guessed or invented. Publishing a
name read off a signature would have credited a real person incorrectly.

Captions therefore read "Overcomers Embassy Church International", which is true of the
frame without claiming to know who made it.

### Head Pastor portraits — four frames, preview-gated

Three studio portraits of the Head Pastor were supplied for the website. They are professional work
and were reviewed and approved as *design* assets.

**Permission is confirmed; release is not.**
The church has authorised publication of the photographs it
supplied, including these portraits and their social use. What has **not** been given is the separate
approval to switch them onto the public site. No portrait appears on this site while that decision is
outstanding, and the home page and the About page present a typographic panel built from the official
mark in the meantime. That panel is an intentional placeholder, not decoration: it names the office and
the motto without depicting anyone.

The photographs are held outside this repository in a private store. They have not been deleted, and
they have not been modified.

To show them publicly, the church needs to supply only one thing: **the release decision** — the
written go-ahead to publish on the website. The credit line is already recorded and correct (see
"Attribution" below), so no further information from a photographer is required. Cleaner full-resolution
exports would be welcome but are not a blocker; the supplied files are usable as they are.

### Congregation photographs — CHURCH-CONFIRMED, in use

**Status set by the church's written confirmation of 2026-12-06:** the church holds permission to
publish every photograph it supplied. Five congregation-and-ministry photographs are therefore in use:

| File | Shows | Intrinsic size | Used in |
| --- | --- | --- | --- |
| `congregation-worship.webp` | The room full, in worship | 1096 × 760 | Gallery feature, About, Events |
| `congregation-family.webp` | Members together after service | 1208 × 718 | Gallery, Homepage, Events, Ministries |
| `congregation-prayer.webp` | The room standing in prayer | 1106 × 834 | Gallery, About, Homepage |
| `teaching-pulpit.webp` | A minister preaching | 1108 × 749 | Gallery, Sermons library |
| `congregation-christmas.webp` | Christmas greeting artwork | 797 × 812 | Events |

All were re-encoded to WebP at quality 90–92 with **no resize and no distortion** — the supplied
pixel dimensions and proportions are preserved. Where capture debris was baked into the edges (a
Facebook toolbar, a desktop taskbar strip, black letterbox bars) it was removed from **outside** the
photograph. No watermark was removed: the "SHOT ON NOTE 5 STYLUS / INFINIX CAMERA" stamp on the
pulpit photograph is fully visible, and two frames were re-ratioed specifically because the original
crop was clipping a watermark.

They remain behind the same edge gate as the portraits (`/images/people/`), so a deployment without
`OECI_PREVIEW_PHOTOGRAPHS=1` or `OECI_PUBLIC_PHOTOGRAPHS=1` returns 404 for them.

**Not used, deliberately.** No stock photograph and no generated person represents this congregation
anywhere in the site. Two gallery frames stay as named, designed placeholders: no photograph of the
building has been supplied, and no event photograph has been supplied with enough identification to
caption truthfully.

### Church premises — awaiting supply

No photograph of the building or its grounds has been supplied.

## How to add an approved photograph

1. Confirm the church holds permission for it, and where people are identifiable, consent.
2. Add the image under `public/images/`.
3. Add a single path constant to `src/lib/assets.ts` — no page should hard-code an image path.
4. Caption it to the church, in the terms the church has set (see "Attribution" below).
5. Do not crop out, cover or recolour a photographer's signature or a camera watermark.

## Attribution

**No photographer is credited, by the church's explicit instruction.** The church has confirmed that
the signature graphic in the studio portraits is not the photographer's name, that the photographer's
identity is unknown to it, and that no attribution is to be guessed or invented. Captions therefore
read "Overcomers Embassy Church International", which is true of the frame without claiming to know
who made it.

This is a decision about *whose name to print*, not a licence that has been ignored: permission to
publish is confirmed, and every watermark and camera stamp in the supplied files is left fully
visible and unaltered. Removing or covering a mark remains forbidden — it is a licence question, not
a styling choice.
