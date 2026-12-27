# OECI — Premium Visual Review

**Preview: `OECI — Premium Visual Review`, port 4500.**

| | |
| --- | --- |
| App under review | `/tmp/pub-candidate` |
| Build output | `.next-final` (`FINAL_DIST=1`) |
| Database | `/tmp/oeci-final-db` |
| Branch | `arena/56f524f6-overcomersembassychurchinterna`, based on `64cf544` |
| State | local, running, **uncommitted** — nothing pushed, merged, deployed, migrated or re-seeded |

Screenshots in this folder are real Chromium renders of that running build, not mockups.
`archive-earlier/` holds the previous pass's captures and is superseded.

---

## 1. Three previews, three independent builds

Each generation has its own output directory and its own database, because PGlite is
single-writer and a shared `distDir` meant changing one build changed the others.

| Preview | Port | distDir | Database | Theme system | Photographs |
| --- | --- | --- | --- | --- | --- |
| Fallback | 4200 | `.next` | `preview-db-4200` | none | gated → 404 |
| Baseline | 4400 | `.next-themecheck` | `oeci-review-db` | yes | gated → 404 |
| **Premium (this)** | **4500** | **`.next-final`** | **`oeci-final-db`** | **yes** | **preview-gated, shown** |

Launch 4500 with:

```bash
PGLITE_DATA_DIR=/tmp/oeci-final-db NODE_ENV=production FINAL_DIST=1 \
OECI_PREVIEW_PHOTOGRAPHS=1 OECI_PREVIEW_NOTES=1 \
node_modules/.bin/next start -p 4500 -H 0.0.0.0
```

All three ports answer `200`. The server binds `0.0.0.0` and the CSP `frame-ancestors`
already allows `*.e2b.app` and `*.arena.ai`, so the preview embeds in the browser pane.

---

## 2. What was wrong with the themes, and what fixed it

Both of your reports were accurate and both had one findable cause.

**"Light mode still contains dark sections."** Every interior page opened on a dark band
in Light theme, because `PageHero` hard-coded `bg-ink text-white`. Replaced with band
tokens that resolve per theme: Light `#eef1f6 / #f7f9fb / #0a1224`, Dark
`#101b30 / #16243c / #f2f4f8`. The premium pass then removed every remaining hard-coded
navy surface, including the footer and the gallery frames.

**"Dark mode loses the brand."** Surfaces were a flat near-black. They now step:
`#070b16` page, `#0b1428` raised, `#0e1729` card, `#131f36` inset, with `#e4ce9b` as the
accent rather than a flat white.

The theme is set by an inline script before first paint, so there is no flash of the wrong
theme, and the choice persists across navigation and reload. `System` is a real third
option, not just an absence of choice. *(Corrected 3 Dec 2026: the script is allowed by a
CSP hash rather than a nonce — see `docs/visual-audit/README.md` for why.)*

---

## 3. Header

The header is sticky and stays at the top through long pages; it is not hidden behind the
hero, does not cover content or anchor destinations, and no label is clipped at any width.
It collapses to a drawer before the labels run out of room. The drawer is portalled to
`document.body` with a scroll lock, so it opens fully, stays usable while the page behind
it scrolls, and cannot be clipped by an ancestor's `overflow`. Verified in both themes at
390, 768, 1024, 1280, 1440 and 1920, at the top of the page and after scrolling.

---

## 4. Photographs

All nine supplied photographs are in use. **No stock image and no generated person
represents this church anywhere on the site.** Full accounting is in `PHOTOGRAPHS.md`.

They appear where they belong rather than only in the gallery: the homepage, About, the
gallery, sermons, ministries and events — sixteen placements across five pages. Files keep
their supplied proportions; only capture debris outside the photograph (a Facebook toolbar, a
desktop taskbar strip, black capture borders) was removed. No resizing, no distortion.

**No photographer is credited**, by the church's instruction: the signature graphic is not
the photographer's name and the identity is unknown, so naming it would have published a
false attribution. The caption reads "Overcomers Embassy Church International" instead.

**Every watermark is intact** — the studio signatures and the "SHOT ON NOTE 5 STYLUS /
INFINIX CAMERA" stamp. Nothing is covered, cropped out or retouched. Two frames were
re-ratioed during this pass specifically because the original crop clipped a watermark.

Photographs of people sit behind an edge gate, closed unless `OECI_PREVIEW_PHOTOGRAPHS=1`
or `OECI_PUBLIC_PHOTOGRAPHS=1` opens it, so an accidental deploy cannot publish them.
Permission status is recorded in `docs/ASSETS.md`.

---

## 5. Publication

Full per-item accounting is in **`INVENTORY.md`**. Summary:

- **3 sermon summaries published** as message notes — correct titles and dates, **zero**
  "awaiting review" badges remaining. No reference, quotation, preacher or recording was
  invented; where the source was silent the field is empty.
- **4 events published** with confirmed details only. The 31st Night Service has a date
  and **no start time**, because none was confirmed — not a guessed one.
- **6 teachings flagged** — see the open decision in `INVENTORY.md` §3.
- Private prayer requests, member data, admin notes, credentials and technical docs stay
  unpublished. Unpublished is not the same as private, and each item is accounted for.

Two real bugs were found and fixed in this pass: the sermon library query only selected
unpublished rows, so published notes vanished from it; and the detail query never selected
`is_published`, so every detail page computed `undefined → false` and kept showing
"Awaiting church review". Both are fixed and verified against the database.

---

## 6. Result of the final gate run

Run against this exact build, after the last rebuild.

| Gate | Result |
| --- | --- |
| Test suite | **46 / 46 pass**, 0 fail |
| Retired credential | **PASSED** — pinned, refused, absent from the tree |
| Dark-band scan (full page, Light, every page) | **PASS** — no large dark region anywhere |
| Horizontal overflow — 6 widths × 10 pages | **PASS — 60/60** |
| WCAG AA, every text node, both themes | **PASS** |
| Theme persistence — navigation, reload, System | **PASS** |
| CSP nonce per request | **present** |
| `/admin`, `/portal`, `/account/password` | **307** (redirected to sign-in) |
| `/api/dev/session` | **404** |
| Photographs load, desktop and mobile | **all `naturalWidth > 0`** |
| Ports 4200 / 4400 / 4500 | **200 on all three** |

A mobile defect was caught and fixed on the last pass: in the gallery, a placeholder's
label was absolutely positioned and landed on top of its own description at 390px. The
label now sits in the flow. See `31-mobile-gallery-light.png`.

---

## 7. Screenshots

Desktop at 1440 (Light unless named dark), mobile at 390 @2×.

| File | Shows |
| --- | --- |
| `01-home-light` / `02-home-dark` | Hero, both themes |
| `03-home-gallery-light` | Congregation photographs on the homepage |
| `04-home-firsttime-light`, `05-home-programmes-light` | First-time visitor, programmes |
| `06-about-light`, `07-about-photo-light` | About, congregation photograph |
| `08-about-pastor-light` | Head Pastor portrait, true proportions, credit below |
| `09-services-light` … `22-footer-light` | Services, events, Christmas programme, sermons library, a sermon detail, academy, ministries, branches, visit, giving, contact, footer |
| `14-sermons-published-light` | The library with **3 published**, no awaiting-review badge |
| `15-sermon-detail-light` | A published summary, labelled as message notes |
| `30-mobile-home-light` … `35-mobile-nav-light` | Mobile, including the open drawer |
| `31-mobile-gallery-light` | The fixed placeholder layout |

`detail/` holds close crops of the new photograph placements, so each one can be checked
without hunting a full-page render:

| File | Shows |
| --- | --- |
| `detail/a-home-fellowship` | Homepage "First time?" block — the prayer photograph |
| `detail/b-home-gallery` | The full gallery: 4 photographs, 2 honest placeholders |
| `detail/c-about-church` | About — the worship photograph |
| `detail/d-about-pastor` | About — both portraits, and the corrected one-line caption |
| `detail/e-sermons-header` | Sermons — the pulpit photograph, camera watermark fully visible |
| `detail/f-events-photos`, `detail/g-christmas` | Events — the Christmas artwork, greeting text uncropped |
| `detail/*-full` | Full-page renders of the five pages that carry photographs |

---

## 8. Limitations — stated plainly

1. **Permission is recorded as the church's own confirmation.** The church has stated in
   writing that it holds permission to publish every photograph it supplied. The site
   repeats that statement and names no photographer — see `PHOTOGRAPHS.md`. The preview
   gate remains a deployment control, not an open permission question.
2. **A poster in the pulpit photograph may carry a name.** It is small, partly out of frame
   and unaltered. Worth one look before public release; the frame can be re-cropped from the
   left if the church prefers.
3. **The six Academy lessons' origin is unproven.** They are published as `verified`, but
   nothing ties them to a source you supplied. The Academy page states plainly, above the
   list, that they were written to demonstrate the Academy and are *not* approved church
   teaching — so no reader mistakes them for doctrine. A lesson page reached directly has
   no such banner, which is the residual risk. This needs your decision (see `INVENTORY.md`
   §3) — the one item I did not decide unilaterally.
4. **Preacher and audio for all three sermons are unrecorded**, so neither is shown.
5. **Event venue and time are unconfirmed** for three of the four events; the 31st Night
   Service is date-only by design.
6. **Church address, GPS and social handles are unconfirmed.** The site says so rather than
   guessing.
7. **Member portal and admin** were contrast-checked but not re-screenshotted here; they
   need an authenticated session.
8. The `2xl` breakpoint carries full CTA and toggle labels; below it they shorten by
   design. That is a space decision, not a defect.
