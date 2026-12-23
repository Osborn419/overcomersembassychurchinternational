# Programme delivery — rendered evidence

**Branch:** `arena/db6a8615-overcomersembassychurchinterna`
**Commit:** see the head of the pull request (#22); this file is committed with it
**Live preview (this workspace):** <https://3000-ih0zibg8wc9a6tf5qoqy7.e2b.app>
**Preview mode:** no production database; the page renders the church's confirmed overlay, which is
the same list the pipeline produces when the database is unreachable.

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
| The homepage reads the merged programme list and shows a next-programme spotlight | A programme published in `/admin/events` reaching it — that needs a database and an administrator session (see the manual check below) |
| `/events` lists the same programmes and renders a month grid with marked days | Screenshots at 390 px, which are captured by the `Mobile layout check` workflow (artifact `layout-screenshots`, files `home-programme-band.png` and `events-calendar.png`) |
| Nothing was invented: no time, venue or theme appears beyond what the church supplied | Production deployment — the code is not on `main` yet |

## Manual check with the real publishing flow

1. Sign in as an administrator, open `/admin/events`, publish a programme with a date.
2. Load `/` and `/events`: it appears once, in both, with the same wording.
3. Load `/events#calendar`: its day is marked.
4. Unpublish it: it disappears from the homepage, the list, the calendar and the assistant briefing
   on the next revalidation (60 s on `/`, dynamic on `/events`).
