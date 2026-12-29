# Stage 1 — Inspection report

> **CORRECTION (2026-12-06) — two statements below are now wrong.** This is a dated
> record kept for audit history. **Church permission to publish the supplied content and
> photographs is CONFIRMED** — it is not outstanding, and nothing is waiting on church
> verification or approval. Where this file says a domain, media account or other item is
> "awaiting church", read that as "the church has not supplied it yet": a missing detail,
> not a pending approval. Photography is cleared for publication and the current gate is
> operational only. Current records: `docs/ASSETS.md`,
> `docs/premium-visual-review/PHOTOGRAPHS.md`.

Date: 2026-12-03 · Repository: `Osborn419/overcomersembassychurchinternational`
Branch: `arena/56f524f6-overcomersembassychurchinterna` (branched from `main` @ `64cf544`)
Status: **read-only inspection — no application files modified in this stage.**

---

## 1. Existing technical architecture

The repository is no longer an empty scaffold: it holds a working Next.js 15 application built
during the earlier phase of this engagement, with the public site, members' portal,
administration area, Teaching Academy and PWA already implemented. `main` still contains only
the initial commit; all work sits uncommitted on the working branch.

**Verified state at inspection time**

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` | clean |
| Production build | `npm run build` | succeeds, 54 app routes + 2 route handlers |
| Route smoke test | `npm run smoke` | 20 public + 11 member + 16 admin routes → no 5xx |
| Business-rule tests | `npm test` | 12/12 pass (marking, partial credit, spoof resistance, shuffle, scoring, ties, periods, password policy) |
| Codebase size | — | 123 TypeScript files, ~17.6k lines |
| Runtime | Node v22.22.3, npm 10.9.8 | local dev server on `0.0.0.0:3000` |

**Stack actually in place**

- Next.js **15.5.29** (App Router, React 19.3.1), server actions, TypeScript 5.7.3 strict.
- Tailwind CSS **v4** with brand tokens in `src/app/globals.css`; self-hosted Inter +
  Playfair Display (`@fontsource-variable`, no external font fetch).
- Database: PostgreSQL through a single `Queryable` interface with **two drivers** — PGlite
  (embedded WASM Postgres) for local/preview, `node-postgres` pool when `DATABASE_URL` is set.
  Raw parameterised SQL only; no ORM.
- Migrations: idempotent, versioned steps in `src/lib/db/schema.ts`, applied on boot by
  `ensureMigrated()` and by `npm run db:migrate`.
- Auth: opaque 32-byte session tokens, SHA-256 hashed at rest in `sessions`, delivered as an
  httpOnly / SameSite=Lax cookie (`oeci_session`), 14 days with "remember", otherwise 8 hours.
  Scrypt password hashing. Central revocation (`revokeAllSessions`) on suspend, role change or
  password reset.
- RBAC: 9 roles + 22-permission catalogue, enforced by `requirePermission()` in every server
  action, plus navigation filtering and a middleware gate for private routes.
- TOTP MFA: secret generation, verification, enrolment endpoint (`/api/mfa/enrol`) and portal
  panel; currently **optional** and not required for administrators.
- Security: per-request nonce CSP in `src/middleware.ts`, HSTS-adjacent header set, in-memory
  rate limiting, activity logging, zod validation at action boundaries.
- PWA: `manifest.webmanifest`, hand-written `public/sw.js` (network-first pages, cache-first
  static, `/offline` fallback, authenticated responses not cached), generated icons.
- Hosting: **not configured** — no `vercel.json`, no CI workflow, no production environment.

**Database objects (32 tables)**: `profiles, roles, permissions_catalogue, sessions, settings,
activity_log, branches, service_times, ministries, pages, testimonies, teachings, quizzes,
questions, attempts, attempt_answers, monthly_scores, recognition_cycles, achievements,
sermon_series, sermons, media_links, events, event_registrations, announcements, notifications,
visit_requests, prayer_requests, giving_channels, contact_messages, teaching_progress,
schema_migrations`.

**Integrations**: none active. No email provider, no media storage, no push service, no payment
provider, no error monitoring. Official media links and giving details are placeholder rows that
refuse to publish until marked verified.

---

## 2. Recommended architecture

Keep the current shape and harden it. It satisfies the brief (one product, shared backend,
mobile-ready) with the fewest moving parts that the church can own.

```
Browser / installed PWA ─┐
Future Flutter/RN app ───┼─ HTTPS ─▶ Next.js on Vercel (SSR + server actions)
                         │              │
                         │              ├─▶ PostgreSQL (Supabase, church-owned project)
                         │              ├─▶ Object storage (media, certificates)
                         │              ├─▶ Transactional email
                         │              └─▶ Web Push (VAPID) → FCM later
```

| Concern | Selection | Justification |
| --- | --- | --- |
| Web framework | **Next.js 15 + TypeScript** (keep) | Already implemented and tested; SSR keeps the first paint fast on Ghanaian mobile data; API routes give the future mobile app a stable JSON surface. |
| Database | **PostgreSQL on Supabase** (recommended) or any managed Postgres | Relational fits permissions, attempts and scoring exactly. Supabase adds row-level security, storage, daily backups and a dashboard non-technical staff can read. The schema is plain Postgres, so leaving Supabase later is a `pg_dump`. |
| ORM | **none** — raw parameterised SQL (keep) | Already proven by the test suite; nothing to reverse-engineer during an audit or a security review. |
| Auth | **in-house sessions** (keep) | Church owns the accounts; no per-seat billing; no vendor lock-in. Cost: we must build password reset (gap G1). |
| Media | **Supabase Storage** or Cloudflare R2 + YouTube embeds | Sermons are large; storage must be cheap and CDN-backed. YouTube/Vimeo embeds cover the public archive without paying for egress. |
| Hosting | **Vercel** | Native Next.js runtime, preview deployments per branch, free TLS, instant rollback. Alternative: church-owned VPS with `npm start` behind Caddy (more control, more maintenance). |
| Email | **Resend** or Postmark | Password reset, notifications, contact replies. Both support a church-owned sending domain. |
| Push | **Web Push (VAPID)** now, FCM/APNs when a native app ships | Works for the installed PWA without app-store work. |
| Monitoring | **Sentry** (errors + performance), Vercel Analytics | Without it, production failures are invisible to the team. |
| Payments | **not activated** | Blocked on church-supplied and approved arrangements (brief, Stage 8). |

**Rejected:** Drizzle/Prisma (abstraction with no payoff on one database); Auth0/Clerk (per-MAU
cost, data outside church control); Firebase-only backend (weak relational integrity for
attempts and scoring); WordPress/Wix (cannot meet the quiz-integrity or RBAC requirements).

---

## 3. Required integrations

| # | Integration | Needed for | Status |
| --- | --- | --- | --- |
| 1 | Managed PostgreSQL connection string | Production data | **awaiting owner approval** |
| 2 | Supabase Storage bucket (or R2) | Sermon audio/video, certificate PDFs, images | not configured |
| 3 | Transactional email (Resend/Postmark) + verified sending domain | Password reset, notifications, contact replies | not configured |
| 4 | Web Push VAPID keys | Announcement and recognition push | not configured |
| 5 | Sentry DSN + Vercel Analytics | Error and performance monitoring | not configured |
| 6 | Domain + DNS (church-owned) | Public identity, canonical URLs | **awaiting church** |
| 7 | Official media accounts (YouTube, Facebook, Instagram, TikTok, podcast) | Media library | **awaiting church** |
| 8 | Giving arrangements + written approval | Online giving | **blocked until supplied** |
| 9 | Payment gateway (Paystack/Flutterwave — Ghana-appropriate) | Card/mobile-money giving | **blocked; do not integrate yet** |
| 10 | Daily backup + PITR on the database | Recovery | to be enabled with the database |

> **Correction (2026-12-03).** The project runs on **Supabase Free**, which has no automated backups
> and no PITR. Row 10 and the "daily backups + PITR" remarks elsewhere in this document describe the
> intended target, not the current state. The procedure that actually exists is the manual encrypted
> export and restore drill in `docs/OPERATIONS.md` § Backups, which exports schema `public` only and
> must never be described as a full-project backup.

---

## 4. Database design

32 tables, UUID primary keys, `timestamptz` everywhere, monetary data deliberately absent.

**Identity & access** — `profiles` (email + generated `email_normalised`, scrypt hash, role,
status, branch, `leaderboard_consent`, `display_name`, `mfa_secret`, `mfa_enabled`,
`must_change_password`), `roles`, `permissions_catalogue`, `sessions` (hashed token, IP hash,
user agent, expiry), `activity_log` (actor, action, entity, summary, metadata).

**Content** — `pages` (jsonb blocks + `content_status`), `branches`, `service_times`,
`ministries`, `testimonies`, `sermon_series`, `sermons`, `media_links`, `events`,
`announcements`. Every publishable table that can hold unverified facts carries
`content_status ∈ {verified, placeholder}`, which is what drives the public "awaiting
confirmation" notices.

**Academy** — `teachings`, `quizzes` (pass mark, time limit, attempt limit, shuffle, publish),
`questions` (type, jsonb options, correct key, explanation, points), `attempts`
(`question_order`, `deadline_at`, `attempt_no`, `period`, `score_percent`, `passed`, status),
`attempt_answers`, `teaching_progress`.

**Recognition** — `monthly_scores` (per profile per period), `recognition_cycles`
(`collecting → pending_approval → approved → published`, winner snapshot, announcement,
approver), `achievements` (certificates).

**Engagement** — `notifications`, `event_registrations`, `prayer_requests`
(`visibility ∈ {pastoral_team, private}`, `consent_publish`, pastoral note),
`visit_requests`, `contact_messages`, `giving_channels`, `settings` (jsonb).

Key invariants: a unique attempt per (profile, quiz, attempt_no); one score row per
(profile, period); one cycle per period; one registration per (event, profile).

---

## 5. Authentication and authorization

**Session model.** No JWT. A 256-bit random token is stored only as a SHA-256 hash; the cookie
is httpOnly, SameSite=Lax, `Secure` in production. Every request re-reads the profile, so
suspending an account takes effect immediately and `revokeAllSessions` ends all devices.

**Roles.** `super_admin` (Head Pastor), `content_admin`, `media_admin`, `quiz_admin`,
`events_admin`, `membership_admin`, `finance_admin`, `pastoral_team`, `member`.

**Enforcement layers**

1. Middleware gate for `/portal/*` and `/admin/*` (coarse, redirect only).
2. Server-side `requirePermission(actor, key)` inside every server action — the authoritative
   control.
3. Hard rules in code: only `super_admin` may create/remove/re-role administrators, reset
   credentials, approve or publish a recognition cycle, or change settings. No account may
   change its own role, remove its own access, or reset its own password; `super_admin`
   accounts cannot be edited from the admin screens by non-super-admins.
4. UI filtering is cosmetic only.

**Gap to close (in Stage 7 of the plan).** Today enforcement is application-level. The brief
requires database-level enforcement too. Recommended: enable **RLS** on Supabase or, to stay
provider-neutral, issue a second, least-privileged database role for the app and move
administrative writes behind explicit privilege checks; plus `SECURITY DEFINER` functions for
the scoring and recognition transitions so no client path can write `monthly_scores`,
`attempts.score_percent` or `recognition_cycles.status` directly.

**MFA.** TOTP verified server-side with a ±1 window. Recommendation: **require** MFA for
`super_admin` before production go-live, optional for other admins, available to members.

---

## 6. Development phases

| Stage | Scope | State |
| --- | --- | --- |
| 0 | Brief, brand direction, placeholder policy | done |
| 1 | Inspection (this document) | done |
| 2 | Architecture, schema, data layer, auth, RBAC | **done** |
| 3 | Public website (12 pages + sermon/event detail) | **done**, awaiting church content |
| 4 | Member platform (11 portal routes, progress, notifications) | **done**, missing password reset |
| 5 | Teaching Academy + server-side quiz engine | **done**, tested |
| 6 | Scoring + monthly recognition + approval workflow | **done**, missing weekly ranking view |
| 7 | Administration & security hardening (RLS, MFA enforcement, email verification) | **partial** |
| 8 | Prayer, devotionals, testimonies, live service, giving, push | **partial** — prayer done; devotionals, testimonies UI, live, giving and push outstanding |
| 9 | Automated tests + accessibility/performance pass | **partial** — 12 business-rule tests; no E2E |
| 10 | Production configuration, backups, monitoring, runbooks | **not started** (blocked on approvals) |

Proposed next increments, in order: **G1 password reset → G2 database-level enforcement → G3
devotionals/testimonies/live-service → G4 push + email notifications → G5 E2E + accessibility
sweep → G6 production cutover.**

---

## 7. Security risks

| # | Risk | Severity | Mitigation |
| --- | --- | --- | --- |
| S1 | **No password reset flow** — a locked-out member or administrator cannot recover; the only route is an admin-issued temporary password | High | Build a time-limited, single-use reset token by email before launch |
| S2 | **No database-level authorisation** (RLS absent) | High | RLS or least-privileged role + definer functions for scoring/recognition |
| S3 | **Demo seed credentials** exist in the codebase and the local DB — **seeding is now refused when `NODE_ENV=production`, with no override** (`src/lib/db/seed-guard.ts`); the demo password is also rejected by `owner:create` | High | Never run `db:seed` in production; rotate every demo password; add a startup guard that refuses the seed when `NODE_ENV=production` |
| S4 | **MFA optional for administrators** | High | Force TOTP enrolment for `super_admin` |
| S5 | **Rate limiting is in-memory** — resets on deploy and is per-instance | Medium | Move to Postgres- or Redis-backed counters |
| S6 | **PGlite is single-process**; two processes corrupt the data directory (observed during this session) | Medium | Local only; production must use managed Postgres; add a lock file |
| S7 | **No email verification on registration** — throwaway addresses can enter the portal | Medium | Double opt-in on sign-up |
| S8 | **No monitoring** — production errors are invisible | Medium | Sentry + uptime checks before go-live |
| S9 | **Backups untested**; PGlite has no PITR | Medium | Managed Postgres with daily backups + quarterly restore drill |
| S10 | **CSP currently allows the preview host in `frame-ancestors`** | Low | Restrict to the production domain at cutover |
| S11 | **Service worker** cached pages under `/admin` and `/portal` only — **fixed**: `/account`, `/login`, `/register` are excluded, responses marked `no-store`/`noindex` are never cached, and the cache version was bumped so old entries are purged | Low | Already network-first for navigations; add an explicit authenticated-route bypass and verify at Stage 9 |
| S12 | **No file-upload pipeline**, so media must be added by URL | Low | Signed uploads to storage with type/size validation |
| S13 | Dependency drift / no lockfile review process | Low | `npm ci`, `npm audit` in CI, Renovate |
| S14 | **Personal data in logs** — prayer content deliberately excluded from `activity_log`; verify no member PII leaks into monitoring payloads | Medium | Scrub Sentry payloads; review log statements |

Verified strengths worth keeping: server-side marking (browser never sends a score), single
choice with multiple selections scoring zero, per-attempt deadlines stored at start, answer
keys never included in attempt payloads, rate-limited sign-in, registration and public forms, nonce CSP, hashed
session tokens, central revocation, and an explicit "do not invent church facts" content model.

---

## 8. Infrastructure estimate

Assumes one congregation plus branches, ~500–5,000 members, ~10k monthly page views,
~200 GB of sermon media in year one.

| Item | Recommendation | Indicative monthly |
| --- | --- | --- |
| Vercel | Pro (team seats, analytics, previews) | $20 |
| Supabase | Pro (8 GB DB, daily backups, PITR add-on) | $25–45 |
| Object storage | Supabase Storage or R2, ~200 GB incl. egress | $5–20 |
| Transactional email | Resend 50k emails/mo | $0–20 |
| Sentry | Team tier | $0–26 |
| Domain | Church-owned `.org` | ~$1.5 |
| Web Push | VAPID keys, no vendor cost | $0 |
| **Total** | | **≈ $50–110 / month** (≈ GH₵600–1,300) |

Free-tier equivalents can carry launch traffic at $0–20/month if the church accepts reduced
backup retention. Estimated build effort for the remaining work: **6–9 focused days** (G1 1 day,
G2 2 days, G3 1.5 days, G4 1 day, G5 1.5 days, G6 1 day), excluding church content.

---

## Approval requested

1. **Database** — create a church-owned Supabase project (or supply any managed Postgres
   connection string) so the app leaves PGlite. *No project will be created without written
   approval.*
2. **Hosting** — deploy the application to Vercel under the church's account and map the domain.
3. **Secrets** — set `DATABASE_URL`, `NEXT_PUBLIC_SITE_URL`, email and VAPID keys in the host's
   environment settings. No secret will be committed to the repository.
4. **Order of work** — confirm the suggested sequence G1 → G6, or reprioritise.
5. **Content** — supply the items in `docs/CONTENT-CHECKLIST.md`; several public pages cannot
   be marked verified without them.
6. **Payments** — confirm that giving stays informational until arrangements are approved.

---

## 8. Phase 1 remediation record (branch `arena/56f524f6-…`)

Scope: steps 1.1–1.6 only. Each item states what changed **and the evidence that
supports the claim**. Nothing here is claimed as complete without a test or a
recorded observation.

| Step | Change | Evidence |
| --- | --- | --- |
| 1.1 | `ensureBootstrapped()` deleted; nothing on the login/register path migrates or seeds. `seedIfEmpty()` removed entirely. | `auth/actions.ts` imports neither `seed` nor `migrate`; test *"the login path no longer bootstraps or seeds"* |
| 1.2 | `src/lib/db/seed-guard.ts` refuses seeding when `NODE_ENV=production`, with **no override**; `seedAll()` calls it first. Seed script no longer prints the demo password. | `NODE_ENV=production npm run db:seed` → exit 1, message points at `owner:create`; test *"demo seeding is refused…"*; `NODE_ENV=production` correctness confirmed separately |
| 1.3 | `npm run owner:create` (`scripts/create-owner.ts`) — interactive, single owner, policy-checked password, rejects the demo credential, verifies the stored hash, audits the creation. | Created an owner in a disposable DB, then re-ran: refused *"A protected owner is already designated"*; demo password refused; **plaintext password never stored** |
| 1.4 | `src/lib/governance.ts`: one protected owner in `settings`, `assertNotProtectedOwner()` guards role change, removal and password reset. `super_admin` removed from `ASSIGNABLE_ROLES` and from both admin dropdowns. | Unit test *"governance: owner is unique, protected…"* (rejects second designation, rejects demotion, refuses setup-complete without MFA); test *"super_admin is not an assignable administrator role"* |
| 1.5 | Migration `005_content_integrity` unpublishes `beliefs`, replaces the Lausanne text with a neutral pending notice, marks it `pending`. Public page renders the pending notice when unpublished. Seed no longer writes Lausanne content. | Test *"migration 005 withdraws…"*; live `/about` contains 0 occurrences of "Lausanne"; `pages.is_published = false` |
| 1.6 | `must_change_password` enforced: guard in `requireActor`/`requireAdmin`/`requireSuperAdmin`, `assertPermission`, plus an edge backstop in `middleware.ts`; flag carried on the actor. | Temporary-credential account: `/admin`, `/portal`, `/admin/prayer` → `307 /account/password?first=1`; `/account/password` → `200`. Seeded admin accounts behaved identically before their first password change. |

Additional defects fixed in the same pass:

* **Prayer privacy was not enforced.** `/admin/prayer` returned every request to
  any holder of `prayer.respond`. Now filtered in SQL (`src/lib/prayer.ts`),
  owner-only by role (not a grantable permission), and every private read is
  audited without the prayer text. Evidence: non-owner pastor sees the
  pastoral-team request but not the private one; owner sees both; audit rows
  created, `prayer text leaked into audit log: 0`.
* **Recognition ignored its own setting** (`recognition.minimumPoints` was
  written but never read). `loadRecognitionThreshold()` now drives eligibility
  and the admin page displays the live value.
* **Pages seeded as published regardless of status** — publication is now
  gated on `content_status = 'verified'`.
* **Database TLS did not verify certificates** (`rejectUnauthorized: false`
  was the default). Verification is now on; opt-out is an explicit
  `DB_SSL_NO_VERIFY=true` for local containers.
* **`transaction()` could be a no-op on Postgres** (BEGIN/COMMIT issued
  through the pool, not a reserved client). Now uses `pool.connect()`.

Still open, unchanged by Phase 1 — do not treat as done:

* S1 password recovery (deferred to Phase 2 by decision), S2 database-level
  authorisation, S4 mandatory MFA for the owner (tracked by
  `governance.ownerSetupComplete`), S5 in-memory rate limiting, S7 email
  verification, S8 monitoring, S9 backup/restore drill, S12 upload pipeline,
  S13 dependency review.
* Owner MFA enforcement is **not** part of Phase 1; the readiness flag exists
  and cannot be set without MFA, but no route forces enrolment yet.
