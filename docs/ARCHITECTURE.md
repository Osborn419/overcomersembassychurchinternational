# Architecture & decisions

## Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Framework | Next.js 15 (App Router), React 19 | Server components keep the public site fast on slow connections; one codebase serves the website, members' portal, admin and the PWA. |
| Styling | Tailwind CSS v4 with design tokens in `globals.css` | One place to hold the brand palette and components, so the site and app cannot drift apart. |
| Database | PostgreSQL, accessed through one tiny query interface | PGlite (embedded Postgres) locally, node-postgres against a managed Postgres in production. Identical SQL both ways. **No ORM** — raw parameterised queries are auditable and there is no magic layer to fight. |
| Auth | Opaque session tokens (SHA-256 hashed at rest), httpOnly cookies | No third-party dependency to own or lock the church in; sessions can be revoked centrally on suspension or role change. |
| Validation | zod at every server-action boundary | Anything arriving from a browser is untrusted. |
| Icons/assets | `sharp` build script | No binary tooling needed on the build machine. |

Deliberately **not** used: Drizzle/Prisma (extra abstraction for one database), a hosted auth
provider (the church must own its own accounts), a CMS (the admin area *is* the CMS, so
permissions and activity logging apply to publishing too).

## Where things live

```
src/app/(site)/      public website (SEO-indexed, ISR where safe)
src/app/(auth)/      sign-in and registration
src/app/portal/      members' area (always dynamic, never cached)
src/app/admin/       administration (permission-gated in the layout AND per action)
src/app/offline/     PWA offline fallback
src/lib/db/          schema, migrations, driver, row normalisation, seed
src/lib/auth/        sessions, guards, credential actions
src/lib/academy/     marking, periods, scoring, recognition (pure logic + queries)
src/lib/actions/     server actions, grouped by audience
```

## Security model

* **Scores are never trusted from the browser.** The attempt runner posts question ids and
  selected option ids only; `markAttempt` recomputes the result from the stored answer key.
* **Permissions are checked server-side** by `requirePermission(actor, key)` inside every
  action — the navigation filter is a convenience, not the control.
* **CSP with a per-request nonce** is issued in `src/middleware.ts`; private routes are gated
  there as well, so an unauthenticated request never reaches a portal component.
* **Rate limiting** on sign-in, registration, contact, prayer and event forms.
* **Activity logging** records administrative actions, with prayer content deliberately
  excluded from the log.
* **Dev-only sign-in helper** (`/api/dev/session`) is disabled unless `NODE_ENV` is not
  production *and* `ALLOW_DEV_SESSION=1`; it returns 404 otherwise.
* Secrets live only in environment variables. Nothing is committed.

## Data honesty

Every content table that can contain unconfirmed information carries `content_status`
(`verified` | `placeholder`). The public pages render placeholders as explicit
"awaiting confirmation" notices. This is a product decision, not a technical one: it is how
the site keeps its credibility while information is still being gathered.

## Recognition maths

Per period, per member: `10 × attempts + (20 if a quiz was passed on the first attempt)
+ (50 per perfect score)`, plus each quiz's best percentage as a tie-break input.
Ties resolve by perfect scores → best percentage → earliest submission. The rules are stored
in `settings.scoring.rules` so leadership can tune them without a deploy.

## PWA

`manifest.webmanifest` + a hand-written service worker: network-first for pages, cache-first
for static assets, an `/offline` fallback, and no caching of authenticated responses. This
keeps the door open for a wrapped Android/iOS build later without changing the web code.

## Extensibility

* Branches are first-class rows with their own timezone; nothing assumes a single site.
* Service times, page copy and announcements are data, not hard-coded strings.
* Period logic is timezone-driven, so an international branch cluster can be reported where
  it lives.
* Roles are a fixed, auditable list plus a permission table — adding a role is a data change.
