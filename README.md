# Overcomers Embassy Church International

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

Demo sign-in (change these immediately in a real deployment):

| Account | Email | Password |
| --- | --- | --- |
| Super Admin (Head Pastor) | `pastor@overcomersembassy.org` | `Overcomer#2026` |
| Quiz Admin | `quiz@overcomersembassy.org` | `Overcomer#2026` |
| Member | `ama@example.com` | `Overcomer#2026` |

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

## Honesty about unverified information

Addresses, GPS coordinates, service times, biography details, doctrine, ministries, social
accounts, media links, contact details and giving information were **not** supplied with the
brief. Rather than invent them, the site labels them clearly as *awaiting confirmation* and
the admin screens make it hard to mark anything verified until real details are entered.
See `docs/CONTENT-CHECKLIST.md` for the outstanding list.

## Documentation

* `docs/ADMIN-GUIDE.md` — how to run the site, written for non-technical administrators.
* `docs/ARCHITECTURE.md` — stack, security model and the reasoning behind major decisions.
* `docs/OPERATIONS.md` — deployment, backups, migrations and release checks.
* `docs/CONTENT-CHECKLIST.md` — information the church still needs to supply.

## Stack

Next.js 15 (App Router) · React 19 · Tailwind CSS v4 · PostgreSQL (PGlite for local
development, managed Postgres in production) · server-side session auth · zero third-party
trackers.
