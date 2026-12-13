# Production verification

What was proved, where, and how it can be proved again.

- Site: <https://overcomers-embassy-church.vercel.app>
- Production commit: `c61af5c` (merge of PR #18), deployment `dpl_DPkc48gv4EE4pLSEZingPggvyraZ`
- Database: Supabase `afgjvlxvcxezjbodyumo`, nine migrations applied (`009_media_upload_sessions` last)
- Local run of the full suite: 343 tests, all passing

Two things are deliberately separate here: what a developer's machine can show,
and what the deployed site can show. Only the second one counts as production
proof, and the upload section exists because the first one is not evidence.

---

## 1. Uploads larger than a request

Vercel refuses a request body above roughly 4.5 MB *before* the Function runs,
so a 6 MB poster or a 40 MB video could never arrive in one request. Media
therefore travels in 3 MB parts. `scripts/production-upload-proof.sh` proves the
path against the live site the way the browser uses it.

Run: **Production upload proof `49179513380` — success**, against `c61af5c`.

| Check | Result |
| --- | --- |
| One request carrying 5,347,756 bytes | **refused by the platform, HTTP 413** |
| Session opened for that poster | 2 parts of 3,145,728 bytes |
| Both parts accepted | yes |
| Assembled poster served back | **byte-identical**, md5 `fee01f6539f0ea3c48db659b71277f9f` |
| Session gone after completion (late part) | 404 |
| Part number outside the session | 400 |
| Unknown upload id | 404 |
| 5,698,850-byte video through 2 parts | **byte-identical**, md5 `a936d58eddf94f88ac4eb4fd6f8cc46f` |
| Byte range on a first request | **206 with `Content-Range`** — seeking works |
| Abandoned upload deleted | 200 |
| Abandoned upload completed afterwards | 404 |

The 413 is the point of the whole design: the file that the chunked path
accepted is the same file the single-request path could not deliver.

Everything the proof created was removed afterwards: six assets deleted, no
upload sessions or parts left (`media_upload_sessions` 0, `media_upload_chunks`
0), and the temporary session revoked.

**Not yet exercised in production:** an event that carries media. Production
has one event and no media attached to it, and a test poster was not put on the
church's real event page. The admin → save → reload → public → playback path was
verified end to end against a real Postgres database and the real Next server
locally (5.35 MB poster, two photographs, 5.5 MB video: uploaded, saved, still
present after a reload, visible on the public event page, playing with 206
range responses, no horizontal overflow at 390 px). The first genuine event
upload will be the first production exercise of that path.

## 2. Public site

Run: **Production smoke test `49178987451` — success**, against `c61af5c`.
Every line below is a notice on that run.

| Area | Result |
| --- | --- |
| `/`, `/services`, `/sermons`, `/events`, `/contact`, `/giving`, `/help`, `/legal/privacy`, `/robots.txt` | 200 with their required fragments |
| `/about` | 200, ten required fragments: Head Pastor, vision, Word of Faith, venue, Plus Code, WhatsApp, telephone |
| `/portal`, `/admin` for an anonymous visitor | 307 (refused) |
| `/api/admin/media` anonymous upload | 401, no file accepted |
| `/api/admin/media/upload` anonymous session | 401 |
| `/media/<unknown>` | 404 from the handler, not a 500 |
| Tutorial video | 200, 39,979,349 bytes, byte ranges advertised |
| Same video, `Range: bytes=0-1023` | 206, `Content-Range 0-1023/39979349` |
| Tutorial poster, thumbnail, captions | 200; WebVTT with 77 cues |
| Served MP4 vs the committed file | SHA-256 `bd123eb7…ec4d33`, identical |
| ffprobe | H.264, 1080p, 317.93 s (page advertises 318 s) |

## 3. About page

Checked in production through the smoke run (fragments above) and locally with a
browser for layout.

Published: the church name; Prophet Robert Darko Frimpong, Head Pastor; the motto
`WE ARE ON TOP`; the venue and Plus Code; both service times in Ghana time; the
telephone, WhatsApp and email links; the vision statements in their supplied
wording; the Word of Faith statement quoted as given.

Not invented and not present: a mission statement, a church history, a
biography. The Head Pastor's biography is still shown as *not supplied yet*.

"That page is being prepared by the content team" is gone.

## 4. Contact details

One source (`src/lib/church.ts`); the assistant, the Help Centre and the footer
read from it. A test fails if any other file writes a contact value out by hand.

In production: `wa.me/233534155343` and `tel:+233534155343` are present on
`/about` and `/contact`; the smoke test requires them. No other WhatsApp number
appears in the repository.

## 5. Assistant

`/api/assistant` reports `configured: false` in production: no provider key is
set. The smoke test asserts the honest consequence — an unconfigured assistant
answers **503** rather than inventing anything, a request for private
administrator information is refused, and no key material appears in a response.

The assistant is therefore **available in the interface and honest, but not yet
answering questions in production** until a provider key is added to the Vercel
project. The tutorial's assistant segment stays pending for the same reason: it
cannot show a real conversation that production cannot have.

## 6. Authorisation

The media rule lives in one place (`src/lib/media/guard.ts`) and is applied by
every media route: no session → 401; not a Super Administrator → 403; MFA not
enabled → 403; password still must be changed → 403. Upload sessions are bound
to the admin who opened them, so one administrator cannot write into another's
upload; the proof shows an unknown id is a 404 rather than a guess.

## Re-running any of this

```bash
# The public site, from anywhere
bash scripts/smoke-production.sh

# The upload path, from a machine with a Super Administrator session
BASE=<deployment> OECI_SESSION_TOKEN=<cookie> bash scripts/production-upload-proof.sh

# The same, as a workflow (masks the token, needs no local cookie)
gh workflow run production-upload-proof.yml --ref main \
  -f base=<deployment> -f session_token=<cookie>
```

Local checks: `npm test` (343), `npx tsc --noEmit`, `npx next build`.
