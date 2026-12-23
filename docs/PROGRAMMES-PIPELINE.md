# Programme publishing pipeline

One flow, one source of truth, four readers. This document is the authoritative description of how a
programme gets from an administrator to a visitor and to the AI assistant.

## The source of truth

| Layer | What it is | Where |
|---|---|---|
| **Records** | The church's own `events` rows, written by administrators | table `events` (`src/lib/db/schema.ts`) |
| **Confirmed overlay** | Dates the church supplied directly before the admin existed, kept read-only | `src/lib/confirmed-programmes.ts` |
| **Read model** | The single merged list every reader uses | `src/lib/programmes.ts` (`mergeProgrammes`) |

There is **no** separate programme store, no Arena-only list and no seeded duplicate. The overlay is
preserved as-is and wins whenever it collides with a published record, because it carries the
church's own wording.

## Administrator publication

1. An administrator opens `/admin/events` and creates or edits a programme.
2. Saving calls `saveEvent` (`src/lib/actions/admin-extras.ts`), which writes `starts_at`, `ends_at`,
   `venue`, `summary`, `is_published` and, when published, `content_status = 'verified'`.
3. Every save and every media change is written to `activity_log` (`event.create`, `event.update`,
   `event.media`), visible at `/admin/activity`.
4. Unpublishing sets `is_published = false`. The record is kept; it simply stops being public.

## What each reader sees

| Reader | Route / code | Filter |
|---|---|---|
| Public programme list | `/events` | `mergeProgrammes({ events })` |
| Public calendar | `/events#calendar` → `ProgrammeCalendar` | the same list |
| Homepage band and spotlight | `ProgrammeStrip` | the same list |
| Programme detail | `/events/[slug]` | overlay first, then published records |
| AI assistant | `programmeBriefing()` in `/api/assistant` → `buildSystemPrompt(list)` | the same list |
| Sitemap | `src/app/sitemap.ts` | published records |

Because all of them call one function, the visibility rules cannot drift apart:

- `content_status` must be `verified` and a start time must exist — otherwise the row is not a
  programme that can be described honestly;
- unpublished rows never appear (they are excluded by `getEvents()` and again by the read model);
- one programme is listed once: duplicates are removed by slug and by date + normalised title;
- past dates drop out instead of ageing in place;
- a record with no venue or no summary renders an honest line, never a guess.

## Cancellations

There is no `cancelled` column. Today a cancellation is expressed by **unpublishing** the record: it
disappears from the list, the calendar, the homepage and the assistant immediately, and the record
itself is preserved for the audit trail.

If the church wants cancelled programmes to remain visible with a cancellation notice, that is a new
requirement and needs an **additive** migration (`cancelled_at timestamptz NULL`, or a status enum),
a backup, a security review and explicit authorisation — it is not part of this delivery.

## Tests

| Test | What it pins |
|---|---|
| `src/lib/programmes.test.ts` | published/verified visible; draft, unverified and dateless invisible; no duplicate card when a confirmed date is later published; past dates drop out; ordering; honest time lines; the church's civil date; countdown; the assistant receives the same list |
| `src/lib/assistant/programmes-briefing.test.ts` | a programme published in the admin reaches the assistant's system prompt; a draft never does; the static prompt keeps its rules |
| `npm run typecheck`, `npm run build` | the calendar and spotlight compile and prerender |

## Manual check (5 minutes, no database required)

1. `npm run dev`
2. Open `/` — the "In the diary" band shows the next programme with a day count and links to
   `/events/<slug>`.
3. Open `/events` — the same programmes, then the calendar section with marked days.
4. With a database and an administrator session, publish a new programme in `/admin/events`; it
   appears in all three places after revalidation, and disappears from all three when unpublished.
5. With an AI provider key configured, ask the assistant "what is the next programme?" — it answers
   from the published list, or says nothing is published.
