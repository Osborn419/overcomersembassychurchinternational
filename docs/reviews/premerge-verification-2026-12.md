# Pre-merge verification — December 2026

What was checked before merging PR #20, what was found, and what is still true of
production today. Read the **Where** column: evidence from the live site is not the
same as evidence from a local production build, and neither proves what a CI browser
proved.

---

## 1. What this branch changes

Thirteen files, +999/−16.

| Area | Files | Risk |
|---|---|---|
| Copy correction | `src/app/(site)/about/page.tsx`, `src/lib/church.ts` | Copy only. No logic, no query, no permission touched. |
| Phone layout | `src/components/site/assistant/assistant-widget.tsx`, `src/components/site/footer.tsx` | Presentation only: launcher geometry, scroll behaviour, footer row heights and padding. |
| Layout guard | `scripts/check-mobile-layout.mjs`, `.github/workflows/ui-layout.yml` | New CI job. Builds nothing new, touches no route. |
| Documentation | `docs/reviews/*.md`, `docs/reviews/mobile-390.jpg`, `docs/PUBLISHING-AN-EVENT.md`, `docs/ADMIN-GUIDE.md` | None at runtime. |

Nothing under `src/app/api/**`, `src/lib/auth/**`, `src/lib/media/**`,
`src/lib/assistant/**` or `public/` changed. That is the short answer to "does this
preserve production functionality and security": the endpoints, the guards and the
tutorial are byte-identical to `main`.

---

## 2. Tests, types, build

| Check | Command | Result |
|---|---|---|
| Type check | `npx tsc --noEmit` | clean |
| Unit/integration suite | `npm test` | **343 pass, 0 fail** (incl. 15 media tests, 11 chunked-upload tests) |
| Production build | `npx next build` | compiled successfully, exit 0 |

The suite is the same 343 tests as before this branch; none were weakened, skipped or
deleted.

---

## 3. The two phone faults — fixed and now guarded

**The launcher.** It was a gold pill reading "Ask" pinned over the bottom-right
corner of every page. On a 390 px screen it sat across body text, and at the foot of
a page across the footer links. It is now a 48 px circle — icon only, labelled for
screen readers — that steps aside while the page is scrolling and returns when the
reading stops, clears the home-indicator inset, and the footer carries its height as
padding so the last line of every page ends above it. Desktop keeps the labelled pill
untouched.

**The footer links.** Reading-sized (15–20 px) taps. Every footer link is now a full
44 px row on a phone, including the WhatsApp pill that the first pass missed (35 px
until it was measured); the spacing comes from the row, and from the small breakpoint
up the compact rhythm is restored exactly as before.

**The guard.** `scripts/check-mobile-layout.mjs` opens a real Chromium at 390 px on
the seven public pages and fails the build on:

* a footer link under 44 px tall (it names the link and its height),
* a launcher smaller than 44 px or larger than 56 px,
* launcher text painted at phone width,
* the launcher staying in front of the page while it scrolls, or not coming back,
* footer text lying underneath the launcher at the foot of any of the seven pages,
* a horizontal scrollbar, a broken image, or a console error,
* the desktop footer compacting away or the desktop launcher losing its label.

A workflow runs it on every pull request that touches the interface.

```
Mobile layout check   run 49314128641   success   (head a99c7ee)
  PASS the launcher is 48×48 px at 390 px
  PASS the launcher is icon-only at 390 px and carries its label for screen readers
  PASS all 26 footer links are at least 44 px tall at 390 px (smallest 44 px)
  PASS /  /about  /events  /giving  /contact  /services  /help fit 390 px, images loaded
```

The first run of this job is the reason the WhatsApp pill was caught: it failed with
*"footer link 'WhatsApp the office — the church office on +233 53 415 5343' is 35 px
tall at 390 px"*. That failure is fixed in the commit that follows it.

Screenshots of the phone and desk footers are kept as the `layout-screenshots`
artifact on each run, for the church to look at. (The build environment used for this
review cannot download artifacts, so the assertions above — not the pictures — are
the evidence recorded here.)

**Where:** CI browser, 390 px and 1440 px, commit `a99c7ee`. Not yet in production:
production still serves `main`, which does not include this fix, until #20 is merged
and deployed.

---

## 4. Production, tested from outside

`Production smoke test`, run **49314986988**, against
`https://overcomers-embassy-church.vercel.app` — success.

| What was proven, live | Result |
|---|---|
| Every public page 200 with its expected content fragments | 9/9 pass |
| `/portal` and `/admin` answer 307 for an anonymous visitor | pass |
| `POST /api/admin/media` refuses an anonymous upload (401), accepts no file | pass |
| `POST /api/admin/media/upload` refuses an anonymous session (401) | pass |
| `/media/<unknown>` 404s — schema present, no 500 | pass |
| Assistant: `/api/assistant` 200 and **honestly reports no provider key (`configured:false`)** | pass |
| Assistant: response contains **no key material** | pass |
| Tutorial MP4 serves 200, `video/mp4`, exactly 39 979 349 bytes, byte ranges advertised | pass |
| Seeking works: 206, `Content-Range 0-1023/39979349` | pass |
| Poster, thumbnail and WebVTT (77 cues) all serve | pass |
| SHA-256 of the served MP4 equals the committed file: `bd123eb76f2bf2158b03ed412585b6ee93d433f000a9d8bf6d93d1f2ebec4d33` | pass |
| `ffprobe` decodes it: H.264, 1080-line, 317.9 s | pass |

So, on the live site: the upload doors are shut to anyone not signed in as a
two-step-verified Super Administrator, the assistant is still switched off and says so
instead of inventing an answer, and the tutorial is intact byte-for-byte.

The branch does not change any of that code, so the same holds unchanged after merge.

---

## 5. Local production build (not production)

A real `next build` served on loopback, checked by hand:

| Check | Result |
|---|---|
| `GET /api/assistant` | `configured: false`, 5 starter questions, support block present |
| `POST /api/assistant` (valid question) | **503 `unconfigured`** — "this deployment has no model provider key… a person will answer", with phone/WhatsApp/email. No invented answer. |
| `POST /api/admin/media` | 401 |
| `POST /api/admin/media/upload` | 401 |
| `POST /api/admin/media/upload/<id>` (unknown session) | 401 |
| `DELETE /api/admin/media/<id>` (unknown asset) | 404 |
| No `OPENAI_`, `ANTHROPIC_`, `GEMINI_` or `GROQ_` variable in the environment | confirmed empty |
| Tutorial `Range: bytes=0-1023` | 206, 1024 bytes |

**Where:** local build, loopback only. Stated separately because it proves the code
path, not the deployment.

---

## 6. Nothing temporary, nothing leaked

| Sweep | Finding |
|---|---|
| Secrets (`sk-…`, `gsk_…`, `AIza…`, private-key blocks, JWT-shaped strings) across the repo | none |
| `.env` files tracked | only `.env.example`, every line commented |
| `console.log` / `debugger` under `src/` | one occurrence, inside a test fixture string |
| Placeholder or demo content in shipped pages | none; the hits are historical audit documents in `docs/` |
| Production database (`afgjvlxvcxezjbodyumo`) | **1 event** (real, published), **0 test events**, **0 event media**, **0 media assets**, **0 upload sessions**, **0 upload chunks** |
| Test uploads, posters or videos left on the site | none — nothing to remove |
| Temporary session used for the earlier upload proof | revoked in an earlier turn; the four live sessions belong to the church's own two accounts |

---

## 7. The administrator guide

`docs/PUBLISHING-AN-EVENT.md`, linked from `docs/ADMIN-GUIDE.md` §6. Written for the
church office, not for a developer: what to prepare (poster 6 MB, up to 12 photographs,
video 40 MB as a file or a link instead), how the draft/publish split stops an
unconfirmed programme being announced, how to add and later replace each kind of media,
what the congregation sees, the limits the site enforces and why, a table of what to do
when an upload is refused, and the rule about test content: label it, keep it
unpublished, delete it.

It uses no invented event, poster or date.

---

## 8. Recommendation

**PR #20 is safe to merge**, on four grounds: it changes copy and presentation only;
the suite, type check and production build pass; a real browser at 390 px now proves
the two phone faults are gone and keeps them gone; and the live site was re-verified
from outside with its upload doors shut and the assistant honestly off.

Two things to do when it is merged, in this order:

1. Let the deployment finish, then run **Production smoke test** once against the new
   build. It is read-only and takes under a minute.
2. Open the site on a phone and confirm the corner launcher and the footer rows, since
   production has never served this design yet.

Neither is a reason to hold the merge; both are the usual last look.
