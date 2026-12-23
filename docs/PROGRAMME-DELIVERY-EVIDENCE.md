# Programme delivery — rendered evidence

**Branch:** `arena/db6a8615-overcomersembassychurchinterna`
**Commit:** `d7ab2fe01ac91c9a411fb9d17037ac36b910663f` (this file is committed with it)
**CI proof run:** `51316061449` — "Programme publishing proof", both jobs green at that commit
(`Admin to public, against a real database`: 17/17 checks; `Same programme in a browser, 390 px and 1440 px`:
18/18 checks). Screenshots are the `programme-publishing-evidence` artifact of that run.
**Workspace preview (verified here, HTTP 200):** <https://3000-ih0zibg8wc9a6tf5qoqy7.e2b.app>
**Vercel preview (commit `69c314e`, state READY):** <https://overcomers-embassy-church-kwn9vg2as-frimpongrobert67-9984.vercel.app>
— branch alias: <https://overcomers-embassy-church-git-aren-ca315a-frimpongrobert67-9984.vercel.app>.
The Vercel preview is behind the project's deployment protection, so it opens for a signed-in member of the
Vercel team, not for an anonymous visitor.
**Preview mode:** no production database; the page renders the church's confirmed overlay, which is
the same list the pipeline produces when the database is unreachable.

## The workflow, proven on a real database

The manual check below is no longer the evidence. Two automated runs are, and they run on every
pull request that touches a programme surface (`.github/workflows/programme-publishing.yml`).

**Run 1 — the data path** (`scripts/prove-programme-publishing.ts`, 17 checks). It refuses to start if
`DATABASE_URL` or `POSTGRES_URL` is set, if `DB_DRIVER` is anything but `pglite`, or if the data
directory looks like production. It then creates a throwaway PGlite database, migrates it, and drives
the *real* write path — `saveProgrammeRecord()` in `src/lib/admin/programmes.ts`, the same function
`saveEvent()` calls — followed by the *real* read model:

```
PASS 1. created through the admin publishing path as a draft (is_published=false content_status=placeholder)
PASS 2. draft is invisible to the public list, homepage, calendar and sitemap (list=0 days=0 sitemap=2)
PASS 2b. draft is not in the assistant briefing (buildSystemPrompt(list) does not mention the draft)
PASS 3. publishing sets is_published = true and content_status = 'verified'
PASS 4. published programme appears exactly once (homepage band and /events read this list)
PASS 5. detail lookup resolves through the same read model
PASS 6. detail title, date, time and venue match the published record
PASS 7. the correct calendar day is marked (day 2026-12-24: 1; month 2026-12 listed)
PASS 8. the sitemap advertises exactly that one page
PASS 9. the assistant briefing carries the same title, date, time and venue
PASS 10. unpublishing removes it from every public surface
PASS 11. publishing a record that matches a confirmed programme adds no duplicate
PASS 12. the church's confirmed wording still wins (merged title: Christmas Day Programme)
PASS 13. a published-but-unverified record is still not public
PASS 14. every publish and unpublish is in the audit trail (event.create×1, event.update×2)
PASS 15. the church's confirmed overlay is intact (2 confirmed entries still present)
PASS 16. synthetic records were removed after the proof (no synthetic rows remain)
17/17 checks passed
```

**Run 2 — the pages** (`scripts/shoot-programmes.mjs`, 18 checks). It publishes the same synthetic
programme once, starts the site against that database, and reads the pages in Chromium at 390 px and
1440 px:

```
PASS homepage shows the programme band
PASS homepage has exactly one next-programme spotlight
PASS homepage spotlight is the published programme, with its date, time and venue
PASS /events lists the published programme exactly once (3 cards in total)
PASS /events card carries the title, time and venue
PASS the calendar marks 2026-12-24 exactly once
PASS the marked calendar day links to the programme page (/events/synthetic-integration-programme-…)
PASS the calendar day's accessible label names the programme
PASS the programme page answers 200
PASS the page title is the published title
PASS the page date is "Thursday, 24 December 2026"
PASS the page time is "16:00, Ghana time."
PASS the page venue is "Synthetic Hall, Accra"
PASS no sideways scroll at 390 px or 1440 px
PASS no browser console errors on any programme page
18/18 browser checks passed
Screenshots: home-390.png, home-390-full.png, events-calendar-390.png, events-390-full.png,
programme-detail-390-full.png, home-1440.png, home-1440-full.png, events-calendar-1440.png,
events-1440-full.png, programme-detail-1440-full.png
```

Both results are also published as a single annotation on the workflow run, so they can be read on
the pull request without opening a log file.

**What is still not claimed:** the assistant's *answers* to visitors. The briefing text that is sent to
the model is proven (check 9 — same title, date, time and venue as the pages); the model itself is not
configured, because no provider key is set. Until it is, `/api/assistant` reports that the assistant is
unavailable rather than answering. See `docs/MASTER-REQUIREMENTS-TRACKER.md`, AI-2.

## Homepage — the next-programme band


Rendered at `/` (server HTML, 2026-12-23):

```
In the diary
Dates the church has confirmed.
Kept honest: only programmes with a fixed date, and only the details that have actually been given.
All programmes
25
DEC
·
Fri
Next programme
Christmas Day Programme
The church gathers on Christmas morning to celebrate the birth of Christ.
Friday, 25 December 2026
```

## /events — the programme list and the calendar

```
Upcoming programmes
2
upcoming
25
DEC
Fri
Next
Christmas Day Programme
The church gathers on Christmas morning to celebrate the birth of Christ.
8:20 AM – 10:30 AM, the same hours as the regular Sunday Morning Service.
```

```
The months ahead
See every programme
December
2026
M
T
```

## What this proves, and what it does not

| Proven | Not proven by this page |
|---|---|
| The homepage reads the merged programme list and shows a next-programme spotlight | — proven separately: the automated proof above publishes through the real admin path and reads the result back |
| `/events` lists the same programmes and renders a month grid with marked days | Screenshots at 390 px: captured by the `Mobile layout check` workflow, which passed with `PASS the homepage shows the next programme on a phone` and `PASS the events calendar marks 2 programme day(s) at 390 px`, writing `home-programme-band.png` and `events-calendar.png` to the `layout-screenshots` artifact |
| Nothing was invented: no time, venue or theme appears beyond what the church supplied | Production deployment — the code is not on `main` yet |

## Manual check with the real publishing flow

Kept as the human confirmation for the production release. The automated proof above covers the same
steps against a throwaway database.

1. Sign in as an administrator, open `/admin/events`, publish a programme with a date.
2. Load `/` and `/events`: it appears once, in both, with the same wording.
3. Load `/events#calendar`: its day is marked.
4. Unpublish it: it disappears from the homepage, the list, the calendar and the assistant briefing
   on the next revalidation (60 s on `/`, dynamic on `/events`).
