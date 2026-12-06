# Complete inventory of supplied files

Every file the church has supplied appears here, with what it is and exactly where it
appears on the site. Nothing is omitted and nothing is used silently.

Preview under review: **port 4500**, build `.next-final`, database `/tmp/oeci-final-db`.
All work is local and uncommitted.

---

## 1. Photographs of the church — twelve files supplied

| # | Supplied file | Dimensions | What it shows | Published as | Where it appears |
| --- | --- | --- | --- | --- | --- |
| 1 | `Screenshot 2026-12-03 225615.png` | 611 × 836 | Head Pastor, studio, dark backdrop, hands clasped | `head-pastor-portrait.webp` | **Homepage** hero |
| 2 | `Screenshot 2026-12-03 230042.png` | 646 × 876 | Head Pastor, studio, dark backdrop, standing | `head-pastor-secondary.webp` | **Homepage**, second portrait block |
| 3 | `Screenshot 2026-12-03 225640.png` | 623 × 819 | Head Pastor, blue check shirt, taupe backdrop | `head-pastor-tertiary.webp` | **About** → The Head Pastor (main frame) |
| 4 | `IMG-20261206-WA0009.jpg` | 629 × 837 | Head Pastor, yellow shirt, arms folded, taupe backdrop | `head-pastor-fourth.webp` | **About** → The Head Pastor (second frame) |
| 5 | `Screenshot 2026-12-03 225843.png` | 1154 × 825 | Congregation in worship, Christmas garlands | `congregation-worship.webp` | Gallery (feature), **About**, **Events** |
| 6 | `Screenshot 2026-12-03 225939.png` | 1376 × 826 | Members gathered after service | `congregation-family.webp` | Gallery, **Homepage**, **Events**, **Ministries** |
| 7 | `IMG-20261206-WA0010.jpg` | 1149 × 854 | Congregation standing in prayer, hands raised | `congregation-prayer.webp` | Gallery, **About**, **Homepage** (First time?) |
| 8 | `IMG-20261206-WA0008.jpg` | 1128 × 821 | A minister preaching from a lectern | `teaching-pulpit.webp` | Gallery, **Sermons** library header |
| 9 | `IMG-20261206-WA0007(1).jpg` | 825 × 822 | The church's Christmas greeting artwork | `congregation-christmas.webp` | **Events**, beside the Christmas Day programme |
| 10 | `Screenshot_20261206_071423_Maps.jpg` | 719 × 1056 | The church building at Sakumono at night, lit doorway | `church-premises.webp` | Gallery — **The Embassy** frame |
| 11 | `Screenshot 2026-12-02 234849.png` | 96 × 114 | The official mark on a dark ground | *(not used as a photograph)* | Superseded by the vector mark already in use — see §3 |
| 12 | `Screenshot_20261205_091018_Chrome.jpg` | 720 × 1600 | A **403 error page** from a sandbox host | *(not published)* | Not church content — see §3 |

**Ten photographs are published.** Each one is in use; none sits idle, and none has been
replaced by stock or generated imagery.

Photograph 10 arrived with this brief and fills the last-but-one empty gallery frame, so
*The Embassy* now shows the actual building rather than a placeholder. Only *Church life*
remains a designed frame: no single event or ministry photograph has been supplied with
enough identification to caption it truthfully.

---

## 2. How the files were prepared

The originals are archived **byte-for-byte, unaltered** in
`private-assets/supplied-originals/`. Display copies are WebP at quality 90–92, at the
photograph's **own pixel dimensions — no resizing, no stretching, no distortion**.

Three files arrived as screenshots with interface chrome baked into the edges. In each
case the crop removed only material **outside** the photograph:

| File | Removed | Kept |
| --- | --- | --- |
| `teaching-pulpit` | Facebook toolbar: blue "f" badge, zoom / search / tag buttons, right chevron | The **"SHOT ON NOTE 5 STYLUS / INFINIX CAMERA"** stamp, fully visible |
| `congregation-prayer` | Desktop toolbar strip across the top; ~25 px black letterbox at both sides | Everything inside the frame |
| `church-premises` | A 1 px capture border at the top edge | Everything, at full resolution |
| `congregation-family` | Facebook close / back / forward buttons | Everything inside the frame |

**No watermark was removed from any file.** Two frames were deliberately re-ratioed
because the original crop was clipping a watermark: the pulpit photograph at 21:9 cut off
the camera stamp (now 3:2), and the Christmas artwork at 3:2 sliced the "Merry Christmas"
lettering (now 4:5).

---

## 3. The two files that are not church photographs

**`Screenshot 2026-12-02 234849.png` — the logo mark.** This is a 96 × 114 screenshot of the
church's symbol on a dark background. The site already renders the mark as **inline vector**,
derived from the church's own artwork, so that it stays crisp at any size, inherits the
surrounding text colour and needs no second asset. Publishing the 96 px screenshot alongside
the vector would have been a downgrade. This is the only supplied file that is represented by
something other than itself, and it is recorded here rather than left out.

**`Screenshot_20261205_091018_Chrome.jpg` — a 403 error.** This is a screenshot of a browser
showing *"Missing traffic access token — 403 Forbidden"* from a sandbox host. It is a
diagnostic image, not church material, and publishing it anywhere on the site would be
meaningless to a visitor. It is listed so the record is complete.

---

## 4. Attribution — none, by instruction

**No photographer is named anywhere on the site.** The signature graphic on the studio
portraits is not the photographer's name; the church has confirmed that the photographer's
identity is unknown to it and has instructed that no attribution be guessed or invented.

Captions read **"Overcomers Embassy Church International"** — a true statement about the
frame, rather than an invented one about its author. Under very small frames a shortened
**"Overcomers Embassy"** is used, because the full name wrapped to three lines and read as a
mistake.

This was previously wrong in the opposite direction: the site credited a studio name that
the church has since confirmed is not the photographer's. That name is gone from the
application — every page, component, comment and string under `src/` — and a scan of
`src/` and `scripts/` returns no occurrence of it.

The only remaining occurrences are in `docs/`, in three forms, none of them an attribution:
documentation that retracts the credit and names it in order to retire it; superseded
records kept for audit; and the frozen 2026-12-04 mockups under `docs/preview/`, which are
static design artefacts never served by the application. Those mockups still display the old
credit line. They are dated and marked as superseded rather than rewritten, because editing
an archived artefact would destroy the record of what was actually reviewed.

---

## 5. Permission

The church has authorised publication of every photograph it supplied. Permission is confirmed
and nothing is outstanding. Captions state:

> Church-confirmed: the church holds permission to publish this photograph.

Photographs of people remain behind the environment gate in `src/middleware.ts`. That gate
is a **deployment safety control**, not a permission question: without
`OECI_PREVIEW_PHOTOGRAPHS=1` or `OECI_PUBLIC_PHOTOGRAPHS=1`, `/images/people/*` returns 404,
so an accidental deploy serves nothing rather than leaking photographs.

---

## 6. Placement summary

| Page | Supplied photographs shown |
| --- | --- |
| Homepage | 2 portraits + worship + family + prayer + all 6 gallery frames |
| About | worship + prayer + tertiary portrait + fourth portrait |
| Sermons | the pulpit photograph, wide, above the message notes |
| Events | worship + family + Christmas artwork |
| Ministries | the family photograph |
| Visit | *(none — the page carries the location card and map instead)* |
| Branches | *(none)* |

Seventeen photograph placements across five pages, verified by loading every page in a real
browser: **17 placements, 0 broken images.**
