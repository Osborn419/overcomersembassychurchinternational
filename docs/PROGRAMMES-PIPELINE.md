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

## Who may publish, and who must ask first

Only the Super Admin publishes. An Events Administrator prepares the programme — including its
banner, photographs and video — and **submits it for confirmation**; it waits in a queue and is
invisible to the public until the Super Admin approves it.

```
Events Administrator                      Super Admin
──────────────────                        ───────────
create / edit programme                   create / edit programme
attach banner, photos, video              attach banner, photos, video
        │                                        │
        ├── submit  ──► pending ──► /admin/approvals ──► approve ──► public
        │                  │                     └────► reject (reason kept) ──► private
        └── save draft     └── invisible everywhere
```

| State (`approval_status`) | `is_published` | `content_status` | Public? |
|---|---|---|---|
| `draft` | false | placeholder | no |
| `pending` | false | placeholder | no |
| `approved` | true | verified | **yes** |
| `rejected` | false | placeholder | no |

Three independent guards, so one mistake cannot publish something:

1. **The write path** (`saveProgrammeRecord`) refuses `publish` from anyone but the Super Admin,
   with a 403 — it does not quietly downgrade, so a crafted request cannot half-succeed.
2. **The queue** (`approveProgramme`, `rejectProgramme`) requires `events.approve`, and its UPDATE
   carries `AND approval_status = 'pending'`, so a replayed or double request changes nothing.
3. **The read model** requires `is_published`, `content_status = 'verified'` **and**
   `approval_status = 'approved'`.

## Administrator publication

1. An administrator opens `/admin/events` and creates or edits a programme.
2. Saving calls `saveEvent` (`src/lib/actions/admin-extras.ts`), which validates the form and hands
   the write to `saveProgrammeRecord` (`src/lib/admin/programmes.ts`).
3. The Super Admin sees one control, "Publish to the public site"; everyone else sees "Submit to the
   Super Admin for confirmation".
4. Every save, submission, approval, rejection and media change is written to `activity_log`
   (`event.create`, `event.update`, `event.submit`, `event.approve`, `event.reject`, `event.media`),
   visible at `/admin/activity`.
5. Unpublishing sets `is_published = false`. The record is kept; it simply stops being public.

### Changing a programme that is already published

A change to public information is reviewed rather than applied silently. When an Events
Administrator saves a change to an approved programme, the programme is **withdrawn and re-queued**
in one step: the public stops seeing the old wording, and the Super Admin approves the new wording
from the same queue. A programme the Super Admin edits stays live, because they are the approver.

The trade-off is explicit: the church may prefer the old wording to stay up until the change is
approved. That needs a draft/revision copy of each programme (a second table, a second read path) and
is deliberately not part of this change.

## Programme media

Banner (one), photographs (several) and a video (upload or link) live in the existing media pipeline
(`src/lib/media/**`, table `media_assets` + `event_media`). They are prepared in the editor with real
previews and are shown in the confirmation queue exactly as the public page will show them.

The permission is `event.media.manage`, held by the Events Administrator, the Media Administrator and
the Super Admin. It is enforced in `authoriseMediaActor()` — the single gate behind upload, chunk,
complete, abort and delete — and again in `saveEvent` for the form. Hiding a button is never the
control: a direct request without the permission gets `403 {"message":"You do not have permission to
manage programme media."}`, and without a session it gets `401`.

Media is preserved when someone edits other fields: a save that does not carry media information
leaves `event_media` exactly as it was.

## What each reader sees

| Reader | Route / code | Filter |
|---|---|---|
| Confirmation queue (not public) | `/admin/approvals` → `listProgrammesAwaitingConfirmation()` | `approval_status = 'pending'` |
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
| `src/lib/admin/approval-policy.test.ts` | only the Super Admin holds `events.approve`; media is its own permission; a pending or rejected record is hidden by the read model even if it were marked published |
| `scripts/prove-programme-publishing.ts` | 23 checks against a real database: submit, invisible, direct publish refused, self-approval refused, approve, audit, reject, re-queue, edit-of-published withdrawn then approved, media attached and preserved, duplicate suppressed, overlay intact |
| `scripts/shoot-confirmation-workflow.mjs` | the same journey in Chromium as three roles, with 401/403 API attempts and 390 px + desktop screenshots |
| `npm run typecheck`, `npm run build` | the calendar, the editor and the queue compile and prerender |

## Manual check (5 minutes, no database required)

1. `npm run dev`
2. Open `/` — the "In the diary" band shows the next programme with a day count and links to
   `/events/<slug>`.
3. Open `/events` — the same programmes, then the calendar section with marked days.
4. With a database and an administrator session, publish a new programme in `/admin/events`; it
   appears in all three places after revalidation, and disappears from all three when unpublished.
5. With an AI provider key configured, ask the assistant "what is the next programme?" — it answers
   from the published list, or says nothing is published.
