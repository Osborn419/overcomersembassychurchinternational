# Overcomers Embassy Church International

> **Read `docs/ARCHITECTURE.md` and `docs/CONTENT-CHECKLIST.md` first.** Together they record the
> verified church facts, the approved design decisions and the information still awaited from the
> church. Neither depends on any conversation history.


A unified premium website, members' platform, Teaching Academy and installable PWA for
**Overcomers Embassy Church International** — *"We are on top."*
Head Pastor: Prophet Robert Darko Frimpong.

One product, three audiences:

| Area | Route | Who it is for |
| --- | --- | --- |
| Public website | `/` | Visitors, seekers, the wider church family |
| Members' portal | `/portal` | Registered members |
| Administration | `/admin` | Head Pastor and appointed administrators |

## Quick start

```bash
npm install
npm run db:migrate     # create the local database
npm run db:seed        # demo content + demo accounts (development only)
npm run dev            # http://localhost:3000
```

Demo sign-in (development only):

| Account | Email | Password |
| --- | --- | --- |
| Super Admin (demo) | `pastor@overcomersembassy.org` | your local fixture password |
| Quiz Admin | `quiz@overcomersembassy.org` | your local fixture password |
| Member | `ama@example.com` | your local fixture password |

No demo password is published in this repository. Before seeding, set your own
in the git-ignored `.env.development.local`:

```
DEMO_PASSWORD=<choose your own>
```

`npm run db:seed` reads it from there and refuses to run without it — there is no
built-in default, because a shared, committed password is what this arrangement
replaced. The previously published demo password has been retired and is
permanently unusable: `npm run owner:create` still rejects it, even with no
environment configured.

These are **development fixtures only**. Seeding is refused outright when
`NODE_ENV=production`, and that refusal has no override. A real deployment
creates its single protected owner with `npm run owner:create`, which requires a
policy-compliant password and rejects every demo password.

## Checks

```bash
npm run typecheck   # clean TypeScript
npm test            # marking, scoring, period and password policy tests
npm run build       # production build
npm run smoke       # every route answers without a 5xx (needs a running dev server)
```

## What is inside

* **Public site** — home, about, vision/mission/beliefs, pastor profile, ministries, services,
  events and event detail, sermons and sermon detail, media links, branches with an
  interactive map, new-visitor guide, contact, prayer, giving (approval-gated), monthly
  recognition.
* **Members' portal** — dashboard, profile and leaderboard consent, teaching library with
  playback and reading progress, quizzes with server-side marking, results and explanations,
  achievements and printable certificates, monthly ranking, announcements, event
  registration, notifications, prayer requests with privacy controls.
* **Teaching Academy** — teachings and quizzes, single/multi answer and true-false questions,
  time and attempt limits, per-question explanations, draft/publish workflow.
* **Administration** — role-based accounts with granular permissions, member management,
  content editing, event and branch management, prayer care, reports, activity log and
  settings. Monthly recognition runs through a four-step approval workflow that only the
  Head Pastor can complete.
* **PWA** — installable, offline fallback, app manifest and icons.

## Confirmed church facts

These are the values the church has confirmed. They are the single source used by the
database seed and by the public programme overlay, and they must not drift apart:

| Fact | Confirmed value |
| --- | --- |
| Sunday Morning Service | **08:20 – 10:30**, `Africa/Accra` |
| Midweek Service (Wednesday) | **19:20 – 21:00**, `Africa/Accra` |
| Church venue | **JWPW+398, Sakumono, Greater Accra Region, Ghana** (Plus Code `6CQXJWPW+398`, 5.635162, −0.054047) |
| Pastor Appreciation Sunday | **13 December 2026 only** — 6 December was withdrawn and must not be published |
| Christmas Day Programme | 25 December 2026, 08:20 – 10:30 |
| 31st Night Service | 31 December 2026 — **date and venue only**; start time and programme not confirmed |

Seeded in `src/lib/db/seed.ts`, mirrored in `src/lib/confirmed-programmes.ts` for the public
programme strip, and written by `scripts/publish-supplied-content.ts`. A 6-character Plus Code
cannot be resolved without its locality, so "Sakumono" must always travel with the code.

## Publication status

**Publication is authorised for everything the church has supplied.** That covers the church's
location and Plus Code, its service times, the three December programmes, the three sermon
summaries and its own photographs. Nothing supplied is held back for church review, and no
church approval or permission is pending anywhere in this repository.

What is *not* published is information the church has never supplied: the Head Pastor's written
biography, the church's own statement of faith, official social accounts, media links, a contact
phone number and giving details. Those sections are empty because there is nothing truthful to
put in them, not because they are queued for approval. The site says so plainly instead of
inventing content. See `docs/CONTENT-CHECKLIST.md`.

## Documentation

* `docs/ADMIN-GUIDE.md` — how to run the site, written for non-technical administrators.
* `docs/ARCHITECTURE.md` — stack, security model and the reasoning behind major decisions.
* `docs/OPERATIONS.md` — deployment, backups, migrations and release checks.
* `docs/CONTENT-CHECKLIST.md` — information the church still needs to supply.
* `docs/DESIGN-REQUIREMENT.md` — the visual requirement the interface is built to satisfy.
* `docs/ASSETS.md` — which images are published, and why no photograph of a person is.

Design proposals, security investigations and process records are held in a private engineering
archive rather than this repository, so that this repository documents the product rather than its
own assembly. That includes the prayer-privacy design record: it analyses controls that are designed
but not yet built, and publishing a roadmap of unimplemented security is not in the church's interest.

## Stack

Next.js 15 (App Router) · React 19 · Tailwind CSS v4 · PostgreSQL (PGlite for local
development, managed Postgres in production) · server-side session auth · zero third-party
trackers.
