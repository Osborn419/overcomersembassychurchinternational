# Consolidated Review Report — Site, Portraits and Content Gaps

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

**Status:** PREPARED FOR REVIEW · **NOT MERGED · NOT DEPLOYED · G3 UNAPPROVED**
**Branch:** `arena/56f524f6-overcomersembassychurchinterna` · HEAD `6e1bcdc`
**Prepared:** 2026-12-03

Read-only summary of the work delivered so far. No database command was run against
`data/pglite` at any point in this turn.

---

## 1. Homepage

**Route:** `/` · **Status verified:** 200

### Structure, in order

| # | Section | Content | State |
| --- | --- | --- | --- |
| 1 | **Hero** | Motto "WE ARE ON TOP", headline "A family of overcomers, reaching the nations", Head Pastor named in the intro, two calls to action, and a typographic wordmark "Overcomers / Embassy / Church International" on the right | **Wordmark replaced the reconstructed emblem** |
| 2 | Announcement ticker | Renders only when a published announcement exists | unchanged |
| 3 | Pillars — "Who we are" | Church introduction | unchanged |
| 4 | **Our shepherd** | Full portrait of the Head Pastor, captioned with name, title and photographer credit | **New — replaced a logo panel** |
| 5 | Overcomers Teaching Academy | The platform's genuine differentiator | unchanged |
| 6 | First time — "Come as you are" | Visitor invitation | unchanged |
| 7 | Contact strip | Still shows placeholder copy | **outstanding — §8** |

### Deliberate choices

- **The hero uses text, not the mark.** The official artwork is 96 px wide; the hero slot is ~620 px. Rendering it there would be a 6.3× upscale. A wordmark is honest at any size.
- **The leadership block is portrait-shaped.** The photograph keeps its full 611 × 836 aspect ratio, so on wide screens there is dark space beside it. That is the cost of not cropping. A cropped version would have filled the space better and altered the photograph; it was not taken.
- **No pedestrian "awaiting confirmation" badges remain** on the leadership block. The portrait exists now, so the badge that said it didn't was removed rather than left standing.

---

## 2. About page

**Route:** `/about` · **Status verified:** 200

### Section navigation

The Church · Vision & Mission · What We Believe · Head Pastor · **Pastoral Profile** (new)

### The Head Pastor section

| Element | State |
| --- | --- |
| Portrait | **Second studio portrait**, full aspect ratio 646 × 876, watermark visible |
| Caption | "Head Pastor · Super Admin", name, motto |
| Photographer credit | none — captions read "Overcomers Embassy Church International" |
| Biography | **Marked as awaiting verified information** — not invented |

### The Pastoral Profile section (new)

| Element | State |
| --- | --- |
| Portrait | **Third studio portrait**, full aspect ratio 623 × 819, watermark visible |
| Layout | Two-column on desktop, stacked on mobile; 260 px image column |
| Caption | Title, name, photographer credit |
| Body copy | Drawn only from facts already established in the repository: his office, final responsibility for doctrine/discipline/recognition, and the single-owner accountable-governance model |
| Biography notice | "Biography and ministry history — Approved calling, ministry history, family details and any official quotation" |

**Checked for invention.** Visible page text contains no "born", "founded", "since 19xx", "married", family details or leadership history. Those all remain marked as outstanding.

---

## 3. The three photographs

| # | Portrait | Dimensions | Served file | Size | Used on |
| --- | --- | --- | --- | --- | --- |
| 1 | Yellow outfit | 611 × 836 | `head-pastor-portrait.webp` | 28 KB | **Home** — Our shepherd |
| 2 | Green brocade | 646 × 876 | `head-pastor-secondary.webp` | 72 KB | **About** — Head Pastor |
| 3 | Blue check | 623 × 819 | `head-pastor-tertiary.webp` | 74 KB | **About** — Pastoral Profile |

### Preservation, verified

| Claim | Evidence |
| --- | --- |
| Originals unmodified | SHA-256 identical to upload: `194fdb43…`, `d56b7931…`, `a12d669d…` |
| No crop | Source and derivative aspect ratios match exactly; generated with `fit: "inside"` |
| No retouch or recolour | Pipeline has no colour, blur or background step — only resize + WebP encode |
| No upscale | `withoutEnlargement: true`; all three derivatives are at native source width |
| Watermark preserved | Lower-right studio signature is inside the image and untouched |
| Attribution visible | Text credit beneath each portrait, on both pages |
| Derivatives unchanged | Not regenerated this turn — 28/72/74 KB, timestamps 23:41 |

**Why a text credit as well as the watermark:** the watermark is a signature inside
the image. It is invisible to screen-reader users and to anyone seeing a thumbnail.
The text line makes the attribution real rather than purely visual.

**If clean exports arrive**, replacing them is a file swap plus
`node scripts/build-portraits.mjs` — no component, page or token change.

---

## 4. Brand mark

| Surface | Mark | Note |
| --- | --- | --- |
| Header (desktop + mobile) | **Official artwork**, 30 px | 0.31× downscale — native quality |
| Auth panels | Official artwork, 40 px / 30 px | on a dark tile for light surfaces |
| Footer | Official artwork, 46 px | |
| Hero | **Typographic wordmark** | a 620 px slot would upscale a 96 px file |
| Home leadership band | Real photograph | replaced the logo panel entirely |

The earlier reconstruction (`LegacyLogoMark`) is **still defined but has no call
sites**. It is not presented anywhere as the church's logo. It can be deleted on
request; I left it because deleting a component was not asked for.

**Outstanding for the mark:** PWA icons, the social share image and large display
use all need a vector (SVG) or 1200 px+ version.

---

## 5. Database incident

**Documented:** `docs/INCIDENT-2026-12-03.md`

| Item | State |
| --- | --- |
| Cause | `db:migrate` run without `PGLITE_DATA_DIR`, falling back to `data/pglite` |
| Files touched | 8, all PostgreSQL bookkeeping (WAL, control, relcache init ×2, xact, subtrans, multixact offsets, replorigin checkpoint) |
| Schema change | **none** — 5 migrations, original timestamps |
| Content change | **none** — 15 profiles, 1 event, 2 sermons, 4 pages, 0 prayer requests, 0 activity_log rows |
| Checksum baseline | **lost** — `e2aeec21…` cannot be restored; current value `f5331548…` |
| Database preserved | **yes** — 0 files modified since 23:34 |
| Reseeded / restored / reset | **no** |

The lost baseline is the real cost: the byte-identical check that guarded earlier
turns is no longer available against the original value. Future reports assert row
counts and migration state instead. I did not quietly re-baseline, because that
would have destroyed the check's value.

**Rule now in force:** any command that can open a database carries
`PGLITE_DATA_DIR` explicitly on the same line. This turn it was `/tmp/final-build`
throughout.

---

## 6. Verification performed

| Check | Result |
| --- | --- |
| `tsc --noEmit` | **clean** |
| Test suite | **27/27 pass** |
| `next build` | clean against `/tmp/final-build`, **0 database files created in the repo** |
| Route status | `/` `/about` `/services` `/branches` `/sermons` `/visit` `/contact` all **200** |
| Portraits on `/about` | secondary + tertiary both present |
| Portrait on `/` | present |
| Credits rendered | home ×1, about ×2 |
| `object-fit`/`object-cover` (crop indicators) | **0 occurrences** |
| Invented biography in visible text | **none found** |
| Originals hash-match uploads | **yes** |
| `data/pglite` files | 1136, **0 modified** this turn |
| Service times on `/services` | **Sunday, 7:20 AM – 10:30 AM** · **Wednesday, 7:20 PM – 9:00 PM** |
| Address on `/branches` | **JWPW+398, Sakumono** · Greater Accra Region |
| Phone / GPS rows on `/branches` | **0** — withheld as instructed |
| Admin language on `/about` | "Super Admin", "owner account", "administrative action", "audit log" all **0** |
| Three sermon drafts | 3 rows, all `is_published = false`, all labelled AI-generated |
| Drafts leaked to `/sermons` | **0 hits**; direct draft slug returns **404** |

---

## 7. What is not done

- **Not merged.** Nothing pushed; `main` is still `64cf544`, remote still `add43bc`.
- **Not deployed.** No host touched.
- **G3 unapproved.** No Phase 2 work started.
- **Sermon drafts unpublished.** Three records exist in the development database only, invisible to the public, awaiting a named reviewer.
- **No migration written.** The events date-only column is still a proposal; numbering `008` remains reserved but unused.
- **Congregation photographs unused.** They remain outside `public/`, awaiting consent. They show identifiable people, including apparently young ones — that is a safeguarding question, not a matter of taste.
- **Watermarks intact by design.** No removal attempted; clean studio exports remain the preferred route.

---

## 8. Outstanding content gaps

Ranked by what a first-time visitor notices.

| # | Gap | Where it shows | Needs |
| --- | --- | --- | --- |
| 1 | ~~Service times missing from the database~~ **CLOSED** | `/services`, `/branches`, home | Seeded and verified — Sunday 07:20–10:30, Wednesday 19:20–21:00, `content_status='verified'`, published |
| 2 | ~~Address & GPS missing~~ **CLOSED** | `/branches`, home | Seeded — JWPW+398, Sakumono, Greater Accra Region. No GPS coordinates invented; the Plus Code is shown as a Plus Code, not as a pin |
| 3 | **Contact details withheld** | `/contact`, footer | Which phone/email may be published; whether `+233 24 488 2105` is public-facing |
| 4 | **Head Pastor biography** | `/about` ×2 | Calling, ministry history, family, official quotation. Still marked awaiting verified information — correct |
| 5 | ~~Three sermon summaries~~ **CLOSED — drafts created** | `/sermons` (sealed), review queue | Located in the supplied content register and transcribed verbatim in substance. Three unpublished drafts now exist; they need a named reviewer before publication |
| 6 | **Three programme records** | `/events` | Date-only support (`starts_on`) plus the two Pastor Appreciation Sundays and 31st Night, unpublished |
| 7 | **Vector or 1200 px+ logo** | PWA icons, social preview, large use | One SVG solves all three |
| 8 | **Congregation photography consent** | gallery strip (not built) | Permission for identifiable people, minors included |
| 9 | **Statement of faith** | `/about#beliefs` | Currently unpublished — correct, content unapproved |
| 10 | **Giving channels** | `/giving` | Exact account details **and** written approval to publish. No guessed payment details, ever |
| 11 | **Social accounts** | footer | Official URLs only. Personal accounts must not be published as church channels |
| 12 | **Vision & mission** | `/about#vision` | Still marked placeholder |
| 13 | **Durable rate limiting** | prayer and contact forms | In-process only; resets on restart. Separate proposal |

### What is *not* a gap, and should not be "fixed"

- The absence of a smoke-related programme — none exists, at any layer.
- The absence of stock or generated congregation imagery — deliberate.
- The absence of a giving flow — correct until approved details exist.
- The unpublished statement of faith — correct until reviewed.

---

## 9. Awaiting your decisions

| # | Decision | Blocks | Status |
| --- | --- | --- | --- |
| 1 | Publishable contact details, and `+233 24 488 2105`'s public role | item 3 | **Open** |
| 2 | Reviewer sign-off on the three sermon drafts | publishing item 5 | **Open — drafts ready for review** |
| 3 | Migration numbering: `008_events_date_only` after `007` | item 6 | **Open — no migration written** |
| 4 | Approval state required before the three programmes go live | item 6 | **Open** |
| 5 | Consent for congregation photography | item 8 | **Open** |
| 6 | SVG (or 1200 px+) mark | item 7 | **Open** |
| 7 | Whether to delete the now-unused `LegacyLogoMark` component | housekeeping | **Open** |
| 8 | G3 | Phase 2 | **Ungranted** |

### Closed since the previous revision

- **Service times** — seeded, verified, rendered as "Sunday, 7:20 AM – 10:30 AM" and "Wednesday, 7:20 PM – 9:00 PM".
- **Headquarters location** — Sakumono, Greater Accra Region, JWPW+398, rendered on `/branches` without a phone or GPS row.
- **Administrative language on `/about` and the homepage** — removed; the section now speaks about pastoral care, not account governance.
- **The three sermon summaries** — located and transcribed into unpublished, AI-labelled drafts.

### A note on the sermon drafts

The three summaries were found in the supplied content register (`CONTENT-REGISTER.md`, section A) inside the project
archive. They are recorded as **AI-generated summaries produced with Twinmind**, not transcripts. The speaker was not
identified in the source material, so `preacher` is left **NULL** rather than assumed to be the Head Pastor. Dates were
carried across only where the source recorded one; the two services with "time of day: not recorded" are described that
way rather than given an invented hour. The third summary carries its required attribution — that the claims about
ancestral wrongdoing and curses are **presented in the sermon**, not established fact and not church doctrine.

No media URL, transcript or quiz exists for these services, so `media_status` remains `awaiting_asset`. Nothing has
been invented to fill that hole.

**Nothing has been merged, deployed or published.** G3 remains unapproved.
