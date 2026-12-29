## What this fixes

Five accuracy defects in what the site says about services and programmes. Every one of them was
a mismatch between the *stored* data and the *rendered* words, which is why the old tests — which
asserted the stored values — could not see them.

### 1. `/events` printed the day after the service

The weekly-rhythm block indexed the weekday array with a 1-based `dayOfWeek`, so Sunday Morning
Service rendered as **Monday** and Wednesday Midweek Service as **Thursday**. `/branches` carried
the same off-by-one behind its own copy of the array (its `service_times` rows are 0-based, so the
two conventions had drifted apart inside one page).

The two conventions are now named and separated in `src/lib/church.ts` —
`weekdayName()` for 1-based `WEEKLY_SERVICES`, `dbWeekdayName()` for 0-based `service_times` rows —
and `weeklyServiceCards()` builds exactly the cards `/events` renders. Both pages call the helpers;
neither keeps a local `DAY_NAMES`.

Rendered proof from a real `next start` of this patch (vs. unpatched `main`):

| Page | `main` | this patch |
| --- | --- | --- |
| `/events` weekday labels | `<dt>Monday</dt>`, `<dt>Thursday</dt>` | `<dt>Sunday</dt>`, `<dt>Wednesday</dt>` |
| `/events` time ranges | 8:20 AM – 10:30 AM, 7:20 PM – 9:00 PM | unchanged |

### 2. The 31st Night Service now shows its confirmed 7:20 PM start

`src/lib/confirmed-programmes.ts` records `start: "19:20"` for
`31st-night-service-2026-12-31`, and **no end** — the church has not confirmed a closing time, so
none is derived. `ConfirmedProgramme` gained optional `start` / `end` (`HH:MM`) in place of the
hand-written `timeNote` string, and `confirmedTimeNote()` in `src/lib/programmes.ts` builds the
line from those fields.

The listing, the calendar, the homepage strip and the programme's own page all read the same
`Programme`, so the start appears everywhere:

> Starts at 7:20 PM. Closing time not yet confirmed.

Before → after on `/events/31st-night-service-2026-12-31` (real rendered HTML):
`"Further details to be announced"` ×6 and `"start time has not been supplied"` ×2 →
both **0**, and `"Starts at 7:20 PM"` ×2.

### 3. The "details pending" notice is generated from what is actually missing

`programmeGapNotice()` takes the programme and names only the fields that are really absent: a
supplied start is never described as missing, a start without a close says the *closing* time is
unconfirmed, and a missing venue is named as missing. Both the confirmed-programme page and the
published-event page use it, replacing two hard-coded sentences — one of which claimed a start
time had not been supplied on pages that displayed 8:20 AM – 10:30 AM.

### 4. The Academy no longer promises a curriculum it does not have

The page opened with "Six teachings, six marked assessments" and a banner about "these six
lessons" against a database holding zero published teachings. The intro is now derived from the
real count (`academyIntro()`), the six-lesson banner is gone, and an empty Academy states plainly
that no teaching has been published yet. The curriculum grid, series grouping, progress aside and
teaching cards are unchanged and still wired up for when teachings exist.

### 5. `/branches` explains the confirmed headquarters instead of "0 of 0"

When no branch row is published, the page now says the church meets at
**JWPW+398, Sakumono, Greater Accra Region, Ghana**, that this is the only location confirmed for
the site, and that further branches appear once the church confirms each one. The map still
renders — with the Sakumono headquarters as its single point, using the coordinates already
documented in `SUNDAY_VENUE` — and the badge reads "Headquarters only" rather than "0 of 0". The
stale `PENDING_VERIFICATION.branches.needs` sentence no longer asks for coordinates the church has
already supplied.

## Tests

New: `src/lib/programme-accuracy.test.ts` (19 tests). They assert **rendered strings**, not stored
numbers — `"Sunday — Sunday Morning Service"`, `"Starts at 7:20 PM. Closing time not yet
confirmed."`, the exact gap notice for each programme, the Academy and branches empty-state copy —
plus a source guard so the retired claims ("Six teachings", "six marked assessments", "These six
lessons", "no start time has been given") cannot come back into the pages.

`src/lib/programmes.test.ts` and `src/lib/assistant/programmes-briefing.test.ts` fixtures were
updated from the removed `timeNote` field to `start` / `end`.

## Validation (on a pristine `main` `d6c8c00` + this patch)

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | clean |
| `npm run test` | **380 tests, 380 pass, 0 fail** |
| `npm run proof:programmes` | **17/17 checks pass** |
| `npm run build` | success, 60 routes |
| `git apply --check` on `d6c8c00` | applies cleanly |

Note: `/branches` and `/academy` need a database (`getBranches()` / `getTeachings()`). In a sandbox
without `DATABASE_URL` they return 500 with `Database not configured` — **identically on unpatched
`main`**, so it is environmental, not a regression from this patch. Both pages were verified live in
production during the audit.

## Deliberately unchanged

- Sunday 8:20 AM – 10:30 AM and Wednesday 7:20 PM – 9:00 PM, untouched and now pinned by tests.
- No end time, venue, lesson, branch, biography or other detail invented anywhere.
- The Pastor's biography is not published or rewritten; the logo is untouched.
- No payment integration. No schema change, **no migration applied** (neither 010 nor 011), no
  Supabase write, no Vercel setting change, no production deploy.
- `scripts/publish-supplied-content.ts` still writes `starts_at = NULL` for the 31st Night row: the
  public site renders the confirmed overlay, and publishing clock times into the hosted database is
  a separate, approved step. `docs/OPERATIONS.md` now states exactly that, with the confirmed
  19:20 start and the unconfirmed closing time.

Nothing to configure at deploy time: no new environment variable, no new table, no new route.
