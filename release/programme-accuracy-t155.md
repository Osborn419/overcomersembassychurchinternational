# T155 — Programme & service accuracy: verified patch, ready to land

Status: **implemented, tested and built; not pushed.** The five corrections are complete as a
single patch that applies cleanly to `main` at `d6c8c00`.

Files in this folder:

| File | What it is |
| --- | --- |
| `release/programme-accuracy-t155.patch` | The change, 14 files, apply with `git apply` on top of `d6c8c00` |
| `release/programme-accuracy-t155-pr.md` | PR body, ready for `gh pr create --body-file` |

## Why it is a patch and not a PR from this session

The session's branch, `arena/db6a8615-overcomersembassychurchinterna`, **is PR #22's branch**. Its
`src/lib/programmes.ts` carries the migration-011 approval gate
(`event.approvalStatus !== "approved"` → not public). Committing T155 there would tie a
copy-and-labels release to migration 011, which is not approved, and would put the corrections
behind PR #22's conflicting contact-inbox work. Arena also keeps this session on one branch, so a
fresh branch could not be created or pushed from here.

The patch is therefore generated against a pristine `d6c8c00` worktree and verified on a fresh one.

## Landing it

```bash
git fetch origin
git switch -c fix/programme-service-accuracy origin/main      # origin/main = d6c8c00
git apply release/programme-accuracy-t155.patch
git add -A
git commit -F- <<'MSG'
Programme & service accuracy: weekday labels, the 7:20 PM 31st Night start, honest empty states

Five defects in what the site says about services and programmes, all of them invisible to
tests that asserted stored values rather than rendered words.

- /events rendered "Monday" for Sunday Morning Service and "Thursday" for Wednesday Midweek
  Service: a 1-based dayOfWeek indexed into a 0-based array. /branches carried the same
  off-by-one behind its own copy of the array. Both now call weekdayName() / dbWeekdayName()
  in src/lib/church.ts, and weeklyServiceCards() builds the exact cards /events renders.
- The 31st Night Service records its confirmed 19:20 start in src/lib/confirmed-programmes.ts.
  The closing time is deliberately unset: no end is derived from a start.
- The "details pending" notice is generated from the fields a programme is actually missing
  (programmeGapNotice), replacing two hard-coded sentences — one of which claimed no start
  time had been supplied on pages that displayed 8:20 AM - 10:30 AM.
- The Academy no longer promises "six teachings, six marked assessments" against an empty
  database; the intro is counted from getTeachings() and an empty Academy says so.
- /branches explains the confirmed Sakumono headquarters instead of showing "0 of 0".

Sunday 8:20-10:30 and Wednesday 7:20-9:00 are unchanged and now pinned by tests. No schema
change, no migration, no production or Supabase write.
MSG
git push -u origin fix/programme-service-accuracy
gh pr create \
  --base main \
  --head fix/programme-service-accuracy \
  --title "Programme & service accuracy: weekday labels, the 7:20 PM 31st Night start, honest empty states" \
  --body-file release/programme-accuracy-t155-pr.md
```

The branch name is a suggestion; anything clear works. `release/` is only needed in the working
tree for those two files — do not commit them to the patch branch if you would rather keep the PR
to application code (they are not part of the patch).

## What changed, file by file

| File | Change |
| --- | --- |
| `src/lib/church.ts` | `weekdayName()`, `dbWeekdayName()`, `weeklyServiceCards()`; the two day-number conventions documented; `PENDING_VERIFICATION.branches.needs` no longer asks for coordinates the church supplied |
| `src/lib/confirmed-programmes.ts` | `ConfirmedProgramme` carries optional `start` / `end` (`HH:MM`) instead of a hand-written `timeNote`; 31st Night `start: "19:20"` with no `end`; Pastor Appreciation and Christmas Day keep 08:20–10:30 |
| `src/lib/programmes.ts` | `confirmedTimeNote()`, `confirmedInstant()` (Ghana = UTC+0, no DST), `programmeGapNotice()`; `programmeFromConfirmed()` now yields real `startsAt` / `endsAt` |
| `src/lib/academy/copy.ts` (new) | `academyIntro()` counted from the database, `ACADEMY_EMPTY_STATE`, `ACADEMY_EMPTY_PROGRESS` |
| `src/lib/branches.ts` (new) | `BRANCHES_EMPTY_STATE` (Sakumono HQ via `SUNDAY_VENUE_FULL`), headquarters badge and caption |
| `src/app/(site)/events/page.tsx` | renders `weeklyServiceCards()`; the guest-ministers notice no longer claims a start time is missing |
| `src/app/(site)/events/[slug]/page.tsx` | confirmed branch prints `confirmed.timeNote`; both right-hand notices come from `programmeGapNotice()` |
| `src/app/(site)/branches/page.tsx` | `dbWeekdayName()` for branch service rows; headquarters map point; empty state; "Headquarters only" badge |
| `src/app/(site)/academy/page.tsx` | `academyIntro(teachings)`; empty state replaces the grid when there are no teachings; the six-lesson banner and claims removed; grids, series grouping and progress aside kept |
| `src/lib/programme-accuracy.test.ts` (new) | 19 tests asserting rendered strings, including guards against the retired copy |
| `src/lib/programmes.test.ts`, `src/lib/assistant/programmes-briefing.test.ts` | fixtures moved from `timeNote` to `start` / `end` |
| `docs/OPERATIONS.md` | 31st Night row now reads "starts 19:20, closing time unconfirmed", with the overlay-vs-database distinction spelled out |
| `scripts/publish-supplied-content.ts` | comment only: the confirmed start lives in the public overlay; this local-PGlite record keeps `starts_at = NULL` |

## Verification actually run

On a fresh `git worktree` of `d6c8c00` with the patch applied (not on the session branch):

| Command | Result |
| --- | --- |
| `git apply --check` | applies cleanly |
| `npx tsc --noEmit` | no errors |
| `npm run test` | 380 tests, **380 pass**, 0 fail |
| `npm run proof:programmes` | **17/17 checks pass** |
| `npm run build` | success, 60 routes |

Rendered proof from `next start` of the patched build versus an unpatched `main` build:

| Surface | `main` | patched |
| --- | --- | --- |
| `/events` weekday labels | `Monday`, `Thursday` | `Sunday`, `Wednesday` |
| `/events/31st-night-service-2026-12-31` — "Further details to be announced" | 6 | 0 |
| same page — "start time has not been supplied" | 2 | 0 |
| same page — "Starts at 7:20 PM" | 0 | 2 |

`/branches` and `/academy` return 500 (`Database not configured`) in this sandbox because there is
no `DATABASE_URL`; the unpatched `main` build returns exactly the same 500, so it is environmental.
Their copy is covered by the unit tests and was verified live in the earlier audit.

## Nothing else moved

No schema change, no migration 010 or 011, no Supabase write, no Vercel setting change, no
production deploy, no merge of PR #22 or #24. Sunday and Wednesday service hours are untouched and
now pinned by tests; no biography, logo, payment, lesson, branch or closing time was invented.

## Open item for the release owner

The hosted `events` row for the 31st Night Service still stores `starts_at = NULL`. The public site
renders the confirmed overlay, so visitors see 7:20 PM, but publishing the clock times into the
database is a separate step and is not part of this patch.
