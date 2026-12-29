# Master requirements & delivery tracker — OECI digital platform

**This is the one authoritative tracker.** It consolidates the registers that were scattered
across earlier documents, and it is updated against the actual tree, not against plans or pull
request descriptions. Where an older document disagrees with this one, this one wins and the older
document is listed in §7 with the reason.

| Field | Value |
|---|---|
| Baseline commit | `main` at `901c5cb73e849ec4dacac1b3bd619108c5b0a36a` (PR #48 merged) |
| Audit date | 2026-12-29 (rechecked against GitHub, Vercel and production Supabase) |
| Application | Next.js 15 App Router, TypeScript, PostgreSQL/Supabase; current quality-gate evidence is linked to PR #49 rather than relying on the historical 474-test count |
| Production | Latest READY production-target deployment: `fdaecabf05ec7a522068685fdbd93cd52f23b34e` (`dpl_3SfftLyeWf5HtfX9A8UPUf3cmwXb`); a newer deployment attempt for `901c5cb` is CANCELED |
| Production database | 63 public base tables; RLS enabled on 63/63; no direct table grants to `anon`, `authenticated` or `PUBLIC`; 19 application migration-ledger entries, including `010` and `012`–`020` |
| Evidence rule | A row is never marked complete because a plan, a task description or a PR says so. Each row cites code, a route, a test or a workflow run |
## 0. Current verified snapshot — 2026-12-29

**This section supersedes older release baselines and status statements below wherever they conflict.**
The detailed historical sections are retained as delivery records, not as fresher production evidence.

| Area | Current verified position |
|---|---|
| GitHub main | `901c5cb73e849ec4dacac1b3bd619108c5b0a36a`; PR #48 (ministries, FAQ and biography draft management) is merged. |
| Production release | Latest READY production-target deployment is `fdaecabf05ec7a522068685fdbd93cd52f23b34e`. The production-target attempt for `901c5cb` is CANCELED; its available build events stop during type-checking and expose no cancellation reason or code error. A separate no-cache **preview-only** build of the exact merged `901c5cb` commit completed READY (`dpl_9T1sfreVUHAtzGbdvZa8otnQGytK`) and its Vercel commit check is green. The visitor-facing production smoke test remains outstanding; no production promotion has been made. |
| PR #49 | Contact-message administrator alerts: open, ready for review, mergeable; head `60ea469d21d0213d776da67405a3c6ae3cfa49f8`. Quality gate, screenshot proof and mobile layout workflows passed; not merged or deployed. |
| Database security | Read-only production checks on 2026-12-29 found 63/63 public base tables with RLS enabled, zero table grants to `anon`, `authenticated` or `PUBLIC`, and 19 rows in `public.schema_migrations`. The ledger includes `010_message_delivery` and every migration from `012_church_operations` through `020_media_promotions`. |
| Attendance / visitor / giving / live / ministries | Production currently has zero attendance sessions and records, zero visitor records/visits/follow-ups, zero giving records, zero live-stream records and zero ministry records. The database is ready; the church has not populated these operational registers with real records yet. |
| FAQ | Six FAQ rows are published in production. |
| Pastor biography | Production has 31 facts in `verified` state and nine biography sections in `supplied` state. No biography section is approved/published. PR #48 adds administration on `main`; its latest code is not yet in the latest READY production deployment. |
| Contact-message notifications | The in-app notification centre exists. PR #49 adds privacy-limited alerts to active authorised message handlers; outbound email is still unconfigured and is not claimed as sent. |

### Priorities from this audit

1. **Controlled production release:** the exact `901c5cb` merge commit now has a READY clean-cache preview; the earlier production-target cancellation remains unexplained. Complete the external visitor-facing smoke test, then obtain the owner's explicit go-ahead before promoting the current `main` build. Do not treat a successful build or merge as a production deployment.
2. **Finish message-handler awareness:** review PR #49 separately; merge and deploy it only after owner approval. Its in-app alert is a no-cost interim path, not a replacement for a configured email service.
3. **Activate the church operations already built:** use the existing attendance, visitor, giving and live-stream administration workflows with real church records. Do not seed demo people, visits, attendance, donations or stream links into production.
4. **Complete ministry data and public leadership content:** use the new ministry editor after its release, but only enter church-confirmed ministry names, leaders and descriptions. The biography must remain unpublished until the Head Pastor approves the exact wording.
5. **Keep external integrations disabled until approved:** email/domain, AI provider key, Google OAuth client, payment merchant account and live-payment approval, SMS gateway, and official streaming-channel link. No paid provider or store account is assumed.

### Interpretation of empty operational tables

Zero rows in an operational table do not by themselves prove a broken feature: these are business records that must originate from real church activity and authorised staff. The acceptance test is a supervised real workflow (for example, open a service attendance session and record a genuine attendance entry), not inserting invented fixtures into production.


---

## 1. Status vocabulary

| State | Meaning |
|---|---|
| **Live** | Working in the latest READY production deployment identified in the 2026-12-29 snapshot (`fdaecab`) and visible on the public or signed-in site |
| **Verified locally** | Implemented, tested (`npm test`), passing CI, and deployable; not yet exercised in production |
| **Partial** | Some of the requirement works; the rest is named in "Remaining work" |
| **Not implemented** | Nothing in the tree |
| **Blocked** | Needs a church decision, a credential, an external account or an approval that engineering cannot supply |

"Production visibility" is stated separately, because a feature can be finished and still not be on
the live site until the next merge and deployment.

---

## 2. Verified baseline (counts from this tree)

| Area | Count | Where |
|---|---|---|
| Public pages | 21 `page.tsx` (17 fixed + 4 dynamic templates) | `src/app/(site)/**` |
| Administrator pages | 20 | `src/app/admin/**` |
| Member/account pages | 14 | `src/app/portal/**`, `src/app/account/**` |
| Auth pages | 2 | `src/app/(auth)/**` |
| API routes | 6 (assistant, media upload/chunk/complete, admin media, health) | `src/app/api/**` |
| Automated tests | **474** across `src/**/*.test.ts` | `npm test -- --test-concurrency=1` |
| CI workflows | 7 (production smoke, upload proof, PowerShell 5.1, Windows TS loader, UI layout, inbox screenshots, programme publishing proof) | `.github/workflows/**` |
| Permissions / roles | 29 permissions, 8 administrator roles + member | `src/lib/rbac.ts` |

---

## 3. Requirement register

### 3.1 Programme, event and announcement publishing (critical — must not be forked)

| ID | Requirement | Status | Evidence | Remaining work / acceptance | Approvals | On production |
|---|---|---|---|---|---|---|
| PROG-1 | Administrators create, edit, publish and unpublish programmes | **Live** | `/admin/events` → `saveEvent` in `src/lib/actions/admin-extras.ts` (`is_published`, `content_status`), audit entries `event.create`/`event.update` | — | — | Yes |
| PROG-2 | Published programmes appear on the public programme section | **Proven end to end** (throwaway database + browser) — CI run `51316061449`, `scripts/prove-programme-publishing.ts` 17/17, `scripts/shoot-programmes.mjs` 18/18 | `/events` reads `mergeProgrammes()` (`src/lib/programmes.ts`) over `getEvents()` (published only); the proof publishes through the admin path and finds the record once in the list | — | — | Yes |
| PROG-3 | A calendar view of the same programmes | **Proven end to end** | `src/components/site/programme-calendar.tsx`, `/events#calendar`; browser proof asserts the published day is marked exactly once and links to the programme page | Grid months come from `monthsWithProgrammes`, days from `programmesOnDate` — the same helpers the proof asserts with; no separate calendar store | — | Yes |
| PROG-4 | The homepage shows the next programme | **Proven end to end** | `src/components/site/programme-strip.tsx` spotlight + countdown, fed by the same merged list; browser proof reads the title, date, time and venue out of the spotlight | — | — | Yes |
| PROG-5 | One programme is listed once (no duplicate cards) | **Proven end to end** | `mergeProgrammes` dedupes by slug and by date+title; `src/lib/programmes.test.ts`; proof check 11 publishes a duplicate of a confirmed programme and the list still holds one entry | — | — | Yes |
| PROG-6 | Unpublished or draft programmes disappear everywhere | **Proven end to end** | `programmeFromEvent` requires `content_status = 'verified'` and a start time; proof checks 2, 2b, 10 and 13 cover draft, unverified and unpublished records across list, calendar, detail, sitemap and briefing | An explicit `cancelled` state is **not** modelled; cancellation is currently expressed by unpublishing | Church must confirm whether cancelled-but-visible programmes are wanted (additive migration, needs backup + approval) | Yes |
| PROG-7 | The AI assistant ("Arena") answers from the same approved programmes | **Briefing proven**; answers **blocked** | `programmeBriefing()` in `src/app/api/assistant/route.ts` → `buildSystemPrompt(list)`; proof check 9 asserts the generated prompt carries the published title, date, time and venue; `src/lib/assistant/programmes-briefing.test.ts` | The provider key is still not configured, so the assistant returns an honest 503 and must not be described as answering programme questions (see AI-2) | AI provider account + key | No |
| PROG-8 | Existing programme records and the church's confirmed overlay are preserved | **Proven end to end** | Overlay `src/lib/confirmed-programmes.ts` is untouched and wins on slug collision (proof checks 11, 12, 15); no schema change; no seed rewrite; the proof deletes only what it created | — | — | Yes (overlay already live) |
| PROG-9 | Only the Super Admin publishes; every other administrator submits for confirmation | **Proven end to end** (database + browser, CI) | `saveProgrammeRecord` refuses `publish` without `events.approve`; `approveProgramme`/`rejectProgramme` in `src/lib/admin/approvals.ts`; queue at `/admin/approvals`. Proof checks 6–13 and the browser journey as two roles | The rule lives in the write path and the queue, not in the form: a direct request gets 403, never a published programme | — | Yes |
| PROG-10 | Who created, submitted, approved and published a programme is recorded, and the decisions are audited | **Proven end to end** | Columns `created_by`, `submitted_by/at`, `reviewed_by/at`, `review_note`, `published_by/at` (migration 011); audit `event.submit`, `event.approve`, `event.reject` in `activity_log`, visible at `/admin/activity`; proof check 13 | — | — | Yes |
| PROG-11 | A programme waiting for confirmation is invisible on every public surface | **Proven end to end** | `programmeFromEvent` requires `approval_status = 'approved'` (legacy rows without a value still show); proof checks 7 and 14 and browser checks on `/events`, `/`, the sitemap and the detail page | — | — | Yes |
| PROG-12 | A change to a published programme is reviewed, not applied silently | **Proven end to end** | An administrator's save of an approved programme sets `approval_status = 'pending'` and `is_published = false` in one step (`saveProgrammeRecord`); the Super Admin's approval republishes the same record — same slug, no duplicate | The trade-off (the old wording comes down while the change waits) is documented in `docs/PROGRAMMES-PIPELINE.md`; keeping the old version live would need a revision copy | — | Yes |
| PROG-13 | Programme media: one banner, several photographs, a video, prepared before submission and shown for approval | **Proven end to end** | Existing media pipeline (`media_assets` + `event_media`), `src/components/admin/event-media.tsx` in the editor with previews, `src/components/admin/approval-forms.tsx` shows the same media to the approver, the public page renders it; browser proof uploads real PNGs and sees them on the public page | Media survives edits to other fields: a save carries no media state unless the editor changed it | — | Yes |
| PROG-14 | Programme media has its own permission, enforced on the server | **Proven end to end** | `event.media.manage` (`src/lib/rbac.ts`) held by Events, Media and Super Admin; `authoriseMediaActor()` in `src/lib/media/guard.ts` gates upload, chunk, complete, abort and delete, and `saveEvent` gates the form; proof checks 401 for no session, 403 for a pastor, 200 for both permitted roles | Reverses the earlier "Super Admin only" media rule — a hidden button is never the control | — | Yes |
| ANN-1 | Announcements with importance, category, audience, publication window | **Live** | `/admin/announcements`, `announcements` table, ticker on the homepage | — | — | Yes |
| ANN-2 | Member-only announcements in the portal | **Live** | `/portal/announcements` | — | — | Yes |

The full flow, including who reads what and the exact tests, is documented in
[`docs/PROGRAMMES-PIPELINE.md`](PROGRAMMES-PIPELINE.md).

### 3.2 Public website, premium navy-and-gold design, homepage and mobile

| ID | Requirement | Status | Evidence | Remaining | On production |
|---|---|---|---|---|---|
| WEB-1 | Navy-and-gold premium visual system, typography (Playfair Display + Inter), tokens | **Live** | `src/app/globals.css`, `src/components/theme/**`, `docs/DESIGN-REQUIREMENT.md` | — | Yes |
| WEB-2 | Multi-theme support with a default | **Live** | `src/lib/theme-bootstrap.ts`, tests | — | Yes |
| WEB-3 | Mobile-first homepage, 390 px verified | **Live** | `ui-layout.yml` run `49315437084` (48×48 launcher, 26 footer links ≥ 44 px, no overflow) | Re-run the layout job after this delivery | Yes |
| WEB-4 | Homepage improvement: next-programme spotlight | **Live** | `programme-strip.tsx` | Owner review of the copy remains welcome | Yes |
| WEB-5 | Photographs published with church permission | **Live** | `src/lib/gallery.ts`, `docs/premium-visual-review/PHOTOGRAPHS.md` | — | Yes |
| WEB-6 | Sermons page and recordings | **Partial** | `/sermons` exists and states honestly that no recording has been uploaded | Church must supply recordings or a livestream channel | Yes (page) |
| WEB-7 | Livestreaming | **Admin workflow implemented and present in the production schema** | `/admin/live`, `/live`, `live_streams`; current production row count is 0 | Needs the church's official YouTube/Facebook/Vimeo channel URL and an actual scheduled stream before the public page can show one | Partial (no stream configured) |
| WEB-8 | Help Centre and tutorial video | **Live** | `/help`, 39 979 349-byte MP4, 77 WebVTT cues, smoke run `49314986988` | — | Yes |
| WEB-9 | SEO: sitemap, robots, JSON-LD, per-page metadata, noindex on private areas | **Live** | `src/app/sitemap.ts`, `robots.ts`, `layout.tsx`, `middleware.ts` | Add the new `/events#calendar` anchor to any campaign links | Yes |
| WEB-10 | Search visibility beyond technical SEO (Search Console, analytics) | **Blocked** | — | Needs church Google account access and DNS/TXT authorisation | No |
| WEB-11 | PWA installability (Android/iOS preparation) | **Live** | `public/manifest.webmanifest`, `public/sw.js`, `src/components/site/pwa-register.tsx` | Store packaging is a separate requirement (MOB-1/MOB-2) | Yes |

### 3.3 Head Pastor biography and leadership content

| ID | Requirement | Status | Evidence | Remaining | Approvals |
|---|---|---|---|---|---|
| PASTOR-1 | Head Pastor's name, title and approved portraits on `/about` and the homepage | **Live** | `src/lib/church.ts`, `src/lib/portraits.ts`, `PastorVisual` | — | Done |
| PASTOR-2 | Written biography, calling, ministry history, personal quotes | **Drafted; publication gated** | Production has 31 verified source facts and nine supplied biography sections; PR #48 adds the editing/approval workflow on `main` | Exact section wording must be reviewed and approved by the Head Pastor; do not publish unapproved or blocked facts | Head Pastor sign-off |
| PASTOR-3 | Head Pastor oversight of recognition/leaderboard publication | **Live** | `recognition.ts`, `governance.ts`, tests | — | Done |

### 3.4 Services, directions and visits

| ID | Requirement | Status | Evidence | On production |
|---|---|---|---|---|
| SVC-1 | Weekly service times (Sunday, midweek) | **Live** | `src/lib/church.ts` (`WEEKLY_SERVICES`), `/services` | Yes |
| SVC-2 | Directions from a Plus Code | **Live** | `/visit`, `/branches`, recovered full Plus Code `6CQXJWPW+398` | Yes |
| SVC-3 | Branch-level addresses and times | **Blocked** | Only what the church confirmed is shown; no branch times were supplied | Yes (honest gap) |

### 3.5 Media: posters, photographs, video

| ID | Requirement | Status | Evidence | Remaining |
|---|---|---|---|---|
| MEDIA-1 | Event poster, up to 12 photographs, video file or link | **Live** | `src/lib/media/**`, `/api/admin/media/**`, upload-proof run `49179513380` | — |
| MEDIA-2 | Large uploads above the 4.5 MB request ceiling | **Live** | Chunked sessions; verified 5.6 MB poster, 5.7 MB video | — |
| MEDIA-3 | Type sniffing and size limits (6 MB image / 40 MB video) | **Live** | `media/store.ts` + 401/403/409 matrix tests | — |
| MEDIA-4 | Super-administrator-only media changes | **Live** | `admin-extras.ts` guard | — |

### 3.6 AI assistant ("Arena AI") across the public site

| ID | Requirement | Status | Evidence | Remaining | Dependencies |
|---|---|---|---|---|---|
| AI-1 | Assistant widget, policy guard, refusal rules, allow-listed links, rate limiting | **Live** | `/api/assistant`, `src/lib/assistant/**`, smoke returns `configured:false` | — | — |
| AI-2 | Answers grounded in approved church information (services, venue, giving, programmes) | **Verified locally**; **blocked on a provider key** | `buildSystemPrompt()`; programme briefing now merged from published records | Connect a model provider | AI account/API key + church decision on provider |
| AI-3 | No fabrication: unknown = "not published yet" + human contact | **Live** | Policy guard + post-filter, `assistant.test.ts` | — | — |

### 3.7 Accounts: Google sign-in and password reset

| ID | Requirement | Status | Evidence | Remaining | Dependencies |
|---|---|---|---|---|---|
| AUTH-1 | Email/password registration, sign-in, sessions, MFA, recovery codes | **Live** | `src/lib/auth/**`, `/login`, `/register`, `/account/security` | — | — |
| AUTH-2 | Google sign-in | **Implemented locally; disabled pending church OAuth configuration** | `src/lib/auth/google*.ts`, Google routes and no-takeover/MFA tests | Church Google Cloud project, consent screen, redirect URI and owner approval before enabling | Church Google Cloud account + approval |
| AUTH-3 | Self-service password reset by email | **Token flow implemented locally; email delivery blocked** | `src/lib/auth/password-reset.ts`, recovery forms/routes and tests | Transactional email provider/domain and owner approval for self-service links | Email service account + domain (SPF/DKIM) |
| AUTH-4 | Owner (Head Pastor) recovery | **Live** | `owner-security.ts`, recovery codes | — | — |

### 3.8 Member portal and Teaching Academy

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| PORTAL-1 | Member dashboard, profile, notifications, prayer, events | **Live** | `src/app/portal/**` (14 pages) |
| PORTAL-2 | Teachings, timed quizzes, server-side marking, attempt limits | **Live** | `src/lib/academy/**`, `/admin/academy` |
| PORTAL-3 | Results, achievements, printable certificates | **Live** | `/portal/results`, `/portal/achievements/[id]` |
| PORTAL-4 | Monthly leaderboard with pastoral approval | **Live** | `/leaderboard`, `src/lib/academy/scoring.ts` |
| PORTAL-5 | Seeded teaching content | **Verified locally** — seeded teachings are marked as demo content; production has none published | `src/lib/db/seed.ts`, `seed-guard.ts` | Church should supply real course content before promotion |

### 3.9 Giving, payments and finance

| ID | Requirement | Status | Evidence | Remaining | Dependencies |
|---|---|---|---|---|---|
| GIVE-1 | Two approved MTN Mobile Money accounts, safety guidance | **Live** | `/giving`, `src/lib/church.ts` | — | — |
| GIVE-2 | Online payment processing, receipts, reconciliation | **Implemented locally; disabled pending merchant/provider approval** | `src/lib/payments/**`, online giving form, migration 018 and provider/service tests | Choose provider, complete merchant/KYC setup, run sandbox checks and obtain owner live approval | Church finance approval + merchant account |
| GIVE-3 | Finance administration screens | **Implemented locally; provider-dependent** | `/admin/giving`, category/payment administration, audited export and tests | Verify the production finance workflow after provider configuration | Depends on GIVE-2 |

### 3.10 Mobile applications

| ID | Requirement | Status | Evidence | Remaining | Dependencies |
|---|---|---|---|---|---|
| MOB-1 | Android application and Play Store release | **Blocked** (PWA is the current answer) | `public/manifest.webmanifest`, service worker, installable | Native wrapper or store build, signing keys, store listing, privacy policy URL | Google Play developer account ($25) + church identity documents |
| MOB-2 | iOS application and App Store release | **Blocked** | As above | Apple Developer Program, review, screenshots | Apple account ($99/yr) + church approval |

### 3.11 Governance, administration and permissions

| ID | Requirement | Status | Evidence |
|---|---|---|---|
| GOV-1 | 22 permissions across 8 administrator roles, server-side guards | **Live** | `src/lib/rbac.ts`, `src/lib/auth/guards.ts`, `governance.test.ts` |
| GOV-2 | Audit trail of sensitive actions | **Live** | `activity_log`, `/admin/activity`, `src/lib/audit.ts` |
| GOV-3 | Super Administrator two-step gate for media | **Live** | `admin-extras.ts`, media tests |
| GOV-4 | Head Pastor oversight of recognition publication | **Live** | `recognition.ts`, portal + admin pages |

### 3.12 Contact, prayer and messaging

| ID | Requirement | Status | Evidence | Remaining |
|---|---|---|---|---|
| MSG-1 | Contact form stores and surfaces messages | **Live** (fixed in Phase 1b, PR #21) | `src/lib/messages/**`, `/admin/messages`, RLS policy docs in `docs/security/contact-message-rls.md` | — |
| MSG-2 | Private prayer requests with privacy controls | **Live** | `/prayer`, `/admin/prayer`, `src/lib/prayer.ts` | — |
| MSG-3 | Email notification of new messages | **Partial/Blocked** | Delivery audit in `docs/reviews/contact-delivery-audit.md` | Needs transactional email service |

### 3.13 Security, backup, monitoring, production acceptance

| ID | Requirement | Status | Evidence | Remaining | Approvals |
|---|---|---|---|---|---|
| SEC-1 | Nonce CSP, frame-ancestors allow-list, HSTS, security headers | **Live** | `src/middleware.ts` | — | — |
| SEC-2 | Row Level Security on production tables | **Verified in production** | Read-only production SQL on 2026-12-29: 63/63 public base tables have RLS enabled; 0 direct table grants to `anon`, `authenticated` or `PUBLIC`; 19 migration-ledger entries include `010` and `012`–`020` | Recheck after future schema changes; the application uses its trusted server-side database connection | — |
| SEC-3 | Verified TLS on the backup path (`verify-full`, CA, no 6543) | **Verified in production backup run** | Encrypted production backup workflow `52533440761` used the pinned Supabase CA and `verify-full` pooler connection | Retain the CA/connection checks for future backups | — |
| SEC-4 | Backup and restore rehearsal | **Verified by production backup restore** | Encrypted backup workflow `52533440761` restored to disposable PostgreSQL 17 and verified; release tag `backup-2026-12-29T13-44-48-782Z` | A local Windows Stage 0 operator rehearsal remains a separate optional check; it is not a prerequisite to the completed remote backup | — |
| SEC-5 | Production smoke and monitoring | **Live** | `production-smoke.yml` (read-only weekly + manual), run `49314986988` | Extend smoke to assert `/events#calendar` and the next-programme spotlight | — |
| SEC-6 | Production acceptance sign-off | **Blocked** | — | Church sign-off after current release review, operational workflow acceptance and GIVE-2 provider/finance decision | Head Pastor / leadership |

---

## 4. Requirements recovered from history, and inferred items

| ID | Requirement | Origin | Status | Note |
|---|---|---|---|---|
| INF-1 | "Premium visual redesign" with a reference design | `docs/DESIGN-REQUIREMENT.md`, PR history | **Live** (delivered as the navy-and-gold system) | The reference was treated as an analysis input, not a template |
| INF-2 | Theme system with multiple palettes | `docs/THEME-SYSTEM-PROPOSAL.md` | **Live** | — |
| INF-3 | Photographer attribution | `docs/IMPLEMENTATION-SCOPE.md` (superseded) | **Closed — not published** | The church confirmed the signature is not a photographer's name; no attribution is invented |
| INF-4 | Sermons page was missing | `docs/STAGE-REPORT-2026-12-04.md` | **Live** | Built in that stage |
| INF-5 | Contrast failures | same | **Live** (fixed) | — |
| INF-6 | Multi-AI collaboration policy | `docs/STAGE-REPORT-2026-12-04.md` addendum | **Process, not product** | Recorded; no user-facing surface |
| INF-7 | Windows/7-Zip operator experience | `docs/OPERATIONS.md` | **Partial** | Copy-pasteable Stage 1–3 runbook; unproven on the target machine |
| INF-8 | Preview deployments must not claim production content | `src/lib/preview-mode.ts` | **Live** | Preview shows an honest notice |

**Uncertain / inferred, not confirmed by the church:**

- A separate "Arena programme list" — **rejected as a design**: the church's programme source is the
  `events` table plus the confirmed overlay. Arena/AI reads that, it does not own a copy.
- Google sign-in and password reset are implemented locally, but the church's OAuth and email accounts remain unconfirmed and unconfigured.
- Online giving is implemented locally behind its configuration gate; the church has not chosen a payment provider.

---

## 5. External dependencies and approvals

| Need | Unblocks | Owner |
|---|---|---|
| Transactional email service + domain records | AUTH-3, MSG-3 | Church office |
| AI model provider key | AI-2 | Church / platform engineering |
| Payment provider merchant account + finance process | GIVE-2, GIVE-3, SEC-6 | Church finance + leadership |
| Google Cloud project for OAuth | AUTH-2 | Church |
| Google Play developer account | MOB-1 | Church |
| Apple Developer Program | MOB-2 | Church |
| Head Pastor's biography, in writing | PASTOR-2 | Head Pastor |
| Production acceptance sign-off after the current app release and operational workflow review | SEC-6 | Head Pastor / leadership |
| Successful Stage 0 run on Windows 11 (local operator rehearsal, separate from the verified remote backup) | SEC-4 | Owner |

---

## 6. What is genuinely working on production today (`fdaecab`)

The latest READY production-target deployment is based on `fdaecabf05ec7a522068685fdbd93cd52f23b34e`.
It follows the earlier programme and whole-platform deliveries and the Supabase lockdown release.
The live database confirms the church-operations schema, 63 RLS-enabled public tables, 19 migration
entries, and no direct table grants to `anon`, `authenticated` or `PUBLIC`.

Operational pages and data structures are not the same as operational activity: attendance,
visitor follow-ups, giving records, live streams and ministries currently have no production rows.
The church must start these workflows with genuine records; no test or demo rows were inserted.

**Not in the latest READY production deployment:** PR #48's ministry administration and its
biography/FAQ workflow changes (merged to `main` at `901c5cb`, but the matching production-target
deployment was canceled); and PR #49's contact-message administrator alerts (still open and
unmerged). A merge is not evidence of a deploy.

## 7. Document map and consolidation

| Document | Role after this tracker |
|---|---|
| `docs/MASTER-REQUIREMENTS-TRACKER.md` (this file) | **Authoritative register** |
| `docs/PROGRAMMES-PIPELINE.md` | Authoritative description of the programme flow |
| `docs/OPERATIONS.md` | Authoritative backup/restore runbook (separate workstream) |
| `docs/PROJECT-CONTEXT.md`, `docs/ARCHITECTURE.md` | Architecture background; status statements superseded by this file |
| `docs/IMPLEMENTATION-SCOPE.md` | **Superseded** (kept for audit; its own header says so) |
| `docs/CONSOLIDATION-PLAN.md`, `docs/CORRECTION-*`, `docs/STAGE-2-*`, `docs/REPOSITORY-COMPARISON-REPORT.md`, `docs/REVIEW-REPORT.md`, `docs/PHASE-1-*`, `docs/PRE-IMPLEMENTATION-REVIEW.md` | Historical records of completed stages; no live requirements |
| `docs/DESIGN-REQUIREMENT.md`, `docs/THEME-SYSTEM-PROPOSAL.md`, `docs/ASSETS*.md`, `docs/premium-visual-review/**` | Design and asset provenance |
| `docs/CONTENT-CHECKLIST.md` | Outstanding content requests — maps to the Blocked rows above |
| `docs/PRODUCTION-VERIFICATION.md`, `docs/STAGE-1-INSPECTION.md`, `docs/security/**` | Evidence for SEC-1…SEC-5 |
| `docs/ADMIN-GUIDE.md`, `docs/PUBLISHING-AN-EVENT.md` | Administrator instructions (still current) |
| `docs/PROGRAMME-PUBLISHING-RELEASE.md` | The focused programme-only release: file list, dependency analysis, release steps |

---

## 8. This delivery — first visible implementation

**Scope:** public homepage and programme experience, reusing the existing publishing system.

| Change | File | Test |
|---|---|---|
| One programme read model (published events + confirmed overlay, deduped, honest fields) | `src/lib/programmes.ts` | `src/lib/programmes.test.ts` (13) |
| Homepage next-programme spotlight with countdown | `src/components/site/programme-strip.tsx` | type check + build + programme tests |
| Calendar view of the same list | `src/components/site/programme-calendar.tsx`, `/events#calendar` | type check + build |
| Assistant reads the published calendar | `src/app/api/assistant/route.ts`, `src/lib/assistant/{knowledge,policy}.ts` | `src/lib/assistant/programmes-briefing.test.ts` (5) |

**Completed acceptance criteria:** single source; no duplicate cards; unpublished/draft programmes
invisible on the homepage, calendar and assistant; honest wording where a time or venue was not
supplied; existing overlay and records preserved; no schema change; 425 tests pass; type check and
production build clean.

**Proven, not just tested:** an administrator publishing one programme once, and that programme
appearing on the homepage spotlight, the `/events` list, the calendar day, the programme page, its
metadata, the sitemap and in the generated assistant briefing — then disappearing from all of them when
unpublished. CI run `51316061449`: `scripts/prove-programme-publishing.ts` 17/17 against a throwaway
PGlite database through the real admin write path, and `scripts/shoot-programmes.mjs` 18/18 in Chromium
at 390 px and 1440 px, with screenshots kept as the `programme-publishing-evidence` artifact. Details in
[`PROGRAMME-DELIVERY-EVIDENCE.md`](PROGRAMME-DELIVERY-EVIDENCE.md).

**Incomplete:** production deployment (focused release prepared in
[`PROGRAMME-PUBLISHING-RELEASE.md`](PROGRAMME-PUBLISHING-RELEASE.md) — verified on `c3660de`, awaiting
owner approval to open and merge it); explicit cancellation state (additive migration, needs backup
evidence); owner review of the new homepage copy; the assistant answering visitors, which stays blocked
on a provider key.

---

## 9. Next phases — revised 2026-12-29

1. **Production release readiness:** investigate why the deployment for `901c5cb` was canceled, run the current preflight and production smoke checks, then obtain explicit owner approval before promoting it. PR #49 remains a separate review/merge/deploy decision.
2. **Contact-message handling:** review PR #49's in-app notifications. Email remains blocked on an owner-approved provider and sending-domain configuration.
3. **Operational adoption:** train authorised staff on attendance, visitors, finance reconciliation, reports and live-stream administration; enter only genuine church activity.
4. **Content:** enter confirmed ministry information, supply official streaming links and sermon recordings, and obtain Head Pastor approval for biography wording.
5. **External integrations:** configure AI, email, Google OAuth, payment processing and SMS only after the church selects/approves providers and supplies credentials. Keep all live payment paths disabled until merchant and finance approval.
6. **Help Centre:** update the staff-facing guide and tutorial for the current operations, finance, programme-approval and content-review workflows.
7. **Mobile stores:** remain on the installable PWA until the church approves developer accounts and their costs.

---

## 10. This delivery — church operations, live section, giving ledger (migration 012)

**Scope:** the whole-platform church-operations handoff, now present in the production code lineage.
The 2026-12-29 production ledger confirms migration 012 was applied; the latest READY deployment
contains the earlier integrated delivery. Current per-feature production data counts are recorded in §0.

### 10.1 What was built

| Area | Status | Where | Notes |
|---|---|---|---|
| Attendance registers (Sunday, Wednesday, programmes, other) | **Verified locally** | `/admin/attendance`, `/admin/attendance/[id]`, `/admin/attendance/[id]/print`, `src/lib/ops/attendance.ts`, `src/lib/actions/ops.ts` | Members check in from their account; guests are recorded by name and never become member rows. A repeat check-in updates the status instead of creating a second line (partial unique index). Corrections demand a reason and are audited with the previous value. Monthly summary computed from the registers. |
| Visitor / first-time guest register | **Verified locally** | `/admin/visitors`, `src/lib/ops/visitors.ts` | Separate from members. Consent is explicit; a visitor without consent can only be closed. Conversion links the member account that already registered with the same email — the page never creates an account. Duplicate guard on name + date + phone. |
| Live section | **Verified locally** | `/admin/live`, `/live`, `src/lib/ops/live.ts` | Admin sets schedule and provider link; state is *derived*, never decorative. After the scheduled end the page stops saying LIVE NOW on its own. Only https links on YouTube/Facebook/Vimeo are embedded; a stream cannot go live without a link. |
| Public FAQ | **Verified locally** | `/admin/faq`, `/faq`, `src/lib/ops/faq.ts` | Written and published by an administrator only; drafts are invisible. JSON-LD is built from published rows only. |
| Testimonies | **Verified locally** | `/admin/testimonies`, `/testimonies`, `src/lib/ops/testimonies.ts`, `src/lib/actions/testimony.ts` | Public submission with explicit consent, honeypot and rate limit. Publishing requires *both* consent and pastoral approval; private stays pastoral-only; the public query filters on both. Migration widens the legacy table rather than forking it. |
| Giving ledger and reconciliation | **Verified locally** | `/admin/giving`, `/admin/giving/export`, `src/lib/ops/finance.ts` | Integer pesewas. Mobile Money entries require a transaction reference, are de-duplicated on it, and read `recorded` — never `verified` — until a finance officer verifies against the statement. Receipt numbers `OECI-YYYYMMDD-NNNN`. CSV export is `finance.manage` only and writes an audit entry. |
| Provider adapters (MoMo + cards) | **Implemented locally; activation blocked** | `src/lib/payments/**`, `providerStatus()` and `verifyWebhookSignature()` in `src/lib/ops/finance.ts` | Paystack, Flutterwave and labelled mock adapters, signed-webhook verification and reconciliation tests are present. **No merchant account or credentials are configured.** Checkout remains disabled by default; live mode additionally requires the owner’s `PAYMENTS_LIVE_ENABLED=1` approval. |
| Reports | **Verified locally** | `/admin/reports`, `/admin/reports/export`, `src/lib/reports.ts` | One shared builder supplies the page and CSV with identical per-block authorization and date ranges. Attendance, visitors, prayer and giving use separate access rules; unauthorized blocks and private prayer/donor details are omitted. |
| Permissions and roles | **Verified locally** | `src/lib/rbac.ts` | Seven new permissions — `attendance.manage`, `visitors.manage`, `live.manage`, `faq.manage`, `testimonies.review`, `finance.manage` — granted by role, not by page visibility. Every server action re-checks the permission server-side. |
| Weekday label bug | **Fixed** | `src/lib/church.ts` (`dayName`), `/services`, `/events`, `/branches`, about panel, assistant knowledge | Stored days are 1-based; several call sites indexed a zero-based array, so the Sunday service rendered as "Monday". One helper is now the only conversion; `ops.test.ts` asserts Sunday→Sunday and Wednesday→Wednesday. |
| Assistant enable flag | **Adopted from PR #27** | `src/lib/assistant/feature.ts`, `src/app/api/assistant/route.ts`, `(site)/layout.tsx` | The public assistant stays behind its own switch instead of riding on the presence of a provider key. Merged, not re-implemented. |
| Contact inbox | **Already on this branch, byte-identical to PR #29** | `src/lib/messages/**`, `/admin/messages`, `/admin/messages/[id]` | Verified with `git diff HEAD FETCH_HEAD` — the release branch contains no inbox change this branch lacks. PR #29 is therefore superseded; it needs no merge and no second inbox exists. |

### 10.2 Migration 012 — `012_church_operations`

Additive and idempotent. New tables: `attendance_sessions`, `attendance_records`,
`visitor_records`, `live_streams`, `faqs`, `giving_records`. It **widens the existing
`testimonies` table** from migration 003 (`ADD COLUMN IF NOT EXISTS`, `title` relaxed to nullable,
status backfilled by what each row already says) instead of creating a competing table, so no
existing testimony is orphaned. RLS is enabled on every new table and the Supabase roles are revoked
inside a `pg_roles` guard so the step also runs on PGlite.

Verified by applying `ensureMigrated()` against a fresh PGlite database: **exit 0**. Production
ledger confirms `012_church_operations` was applied on 2026-12-29. The production RLS inventory
shows the new and existing public tables locked down; see §0.

### 10.3 Still open after this delivery

| Item | Why it is open |
|---|---|
| Notifications centre (in-app, preferences, delivery queues) | The in-app centre is present at `/portal/notifications`. PR #49 adds new-contact alerts for active authorised message handlers; it is open and not yet merged. Delivery preferences and outbound email/SMS still need separate implementation/configuration. |
| Media & Promotions Manager (campaigns, placement slots, approval) | **Admin workflow present in production** (`/admin/promotions`); production schema is applied. Campaign and placement tables currently have 0 rows, so actual campaign content still needs approved church material. |
| Member profile administration | Attendance self-view is read-only; profile administration remains a separate staff workflow. |
| AI sermon quiz generator review UI | The generator (PR #26) is merged on `main`; the review-before-publish screen needs a pass against the new admin nav. |
| Assistant answers in production | Provider key not supplied. The assistant reports `configured:false`. |
| Online giving | No merchant account. The integrated implementation is disabled by default; no live checkout or production payment is claimed. |
| SMS | No Ghanaian gateway or credits. No adapter was invented. |
| Production deployment | Owner approval required. Preview only. |

### 10.4 Boundaries honoured

At the time of the original delivery, no production migration/deploy/merge, new spending, provider
sign-up, real payment or message send was performed by that pass. The current production migration
and deployment state is recorded in §0. This audit used aggregate, read-only database queries only;
no message contents were read and no production rows were inserted, updated or deleted.

---

## 11. Head Pastor biography — implemented, awaiting the Head Pastor's approval

**Status: built end to end; publication is gated by design.** The biography is no longer "awaited". The
source material supplied earlier (`docs/reviews/biography/SUPPLIED-FACTS.md`, 31 facts BF-01…BF-31) is
now a database-backed register with a real workflow, a public page and an editor.

| Requirement | Status | Where | Notes |
|---|---|---|---|
| Complete structured biography from the supplied material | **Drafted but unpublished** (nine production sections) | `src/lib/pastor/source.ts`, biography facts and sections in production | Written only from supplied facts. No date of birth, no exam grades, no unnamed institution, no third-party name in the prose. His testimony is reported in the third person — no quotation has been written for him. |
| Dedicated public page | **Built** | `/about/pastor` | Renders published sections only; `noindex` until something is published; Person JSON-LD; linked from `/about` and listed in the sitemap. |
| Biography editing and section ordering | **Built** | `/admin/pastor`, `/admin/pastor/[key]` | Heading, kind, wording, facts each section relies on; move up/down swaps with the neighbour rather than trusting a typed order. |
| Draft → verified → approved → published workflow | **Built** | `src/lib/pastor/state.ts`, `src/lib/actions/pastor.ts` | One step at a time, enforced on the server. Verification needs `biography.manage`; approval and publication need `biography.approve`, which only the Super Admin holds. |
| Revision history and restore | **Built** | `pastor_biography_revisions` (migration 013) | A snapshot is written before every edit and before a restore. Restoring returns the section to `supplied`, so withdrawn wording cannot be silently re-published. |
| Personal facts kept separate from approved wording | **Built** | `pastor_biography_facts` | Each fact carries its own state, a block flag and a publication note. A section citing a blocked fact **cannot be published** — the refusal names the facts. |
| Vision, mission, ministry emphasis workflows | **Built** | Sections of kind `vision`, `mission`, `emphasis`, `aspiration`, `testimony` | The proposed vision and mission statements are drafts that say they are proposed. Reconciliation with the recorded aims (BF-31) is recorded as an outstanding decision. |
| SEO | **Built** | `/about/pastor` metadata | Title, description, canonical, OpenGraph, Person structured data; indexed only once wording is published. |

**What is deliberately not done:** nothing is published in production. The Head Pastor must approve the
exact wording; until he does, `/about/pastor` says the biography is in review and offers the office as
a route to ask. In this preview database seven sections have been walked through the workflow so the
page can be seen working; the three that cite blocked facts (education, the call, the founding) remain
in draft, which is the rule doing its job.

---

## 12. Reconciled status of every original requirement

This is the honest position after the consolidated implementation passes, including what is **not** built
or not externally activated. A requirement is only marked done when the code, a route and a test exist;
provider-dependent features must also remain disabled until their owner requirements are met.

| # | Original requirement | Status | Evidence / gap |
|---|---|---|---|
| 1 | Membership workspace, profiles, status, search, filters | **Done** | `/admin/members`, existing since earlier releases |
| 2 | Visitor register and follow-up | **Done** | `/admin/visitors`, migration 012 |
| 3 | Attendance, admin entry, guests, corrections with audit | **Done** | `/admin/attendance`, print view, migration 012 |
| 4 | Ministry and department management | **Partial** | PR #48 adds `/admin/ministries` CRUD on `main`; it is not in the latest READY production deployment and the production ministries table currently has 0 rows. Department/leader data still needs church confirmation. |
| 5 | Member self-service attendance | **Done (read-only)** | `/portal/attendance` shows a member's own record; editing stays with the office, audited |
| 6 | Safe offline attendance synchronisation | **Built and tested locally** | Durable per-member queue, bounded retry/attention states and idempotent own-attendance sync; not enabled as a production claim |
| 7 | Finance administration, MoMo reconciliation, receipts | **Done** | `/admin/giving`, receipts, verification, CSV |
| 8 | Online giving architecture | **Built locally; provider-gated** | Paystack/Flutterwave/mock adapters, signed verification, receipts and reconciliation tests; no merchant account, so checkout remains disabled and `liveCheckoutEnabled:false` by default |
| 9 | Media and Promotions Manager with scheduling and approval | **Live admin workflow; no campaigns entered yet** | `/admin/promotions`, campaign/placement store and actions, migration 020, approval controls and scheduled public placements; production route and schema are present, with 0 campaign/placement rows |
| 10 | Sermon library, recording archive | **Partial** | `/sermons` + stream recordings on `/live`; no upload of a recording file, no captions pipeline beyond the Help video |
| 11 | Live streaming | **Done (admin-managed)** | `/admin/live` + `/live`, derived states; waits on an official channel link |
| 12 | Public Church Assistant | **Blocked (provider key)** | Endpoint returns `configured:false`; enable flag from PR #27 merged |
| 13 | AI sermon quiz generator with admin review | **Partial** | Generator merged on `main` (#26); the review screen has not been re-checked against the new admin nav |
| 14 | Notifications centre | **Done (in-app); staff alert enhancement pending** | `/portal/notifications`; PR #49 adds safe contact-message alerts for authorised active handlers, but remains open/unmerged. Delivery preferences and external channels remain open. |
| 15 | Email adapter | **Built, unconfigured** | `src/lib/messages/email.ts`; no provider credential, so nothing is sent |
| 16 | SMS adapter | **Not built** | No Ghanaian gateway or credits; nothing invented |
| 17 | FAQ | **Live** | `/admin/faq`, `/faq`; production read-only count confirms six published FAQ rows. PR #48 also improves draft-reset/review handling on `main`, not yet deployed. |
| 18 | Consent-based testimony moderation | **Done** | `/admin/testimonies`, `/testimonies`, consent + pastoral approval enforced |
| 19 | Reports with date filters and CSV | **Done** | `/admin/reports` (range filter) + `/admin/reports/export` (CSV), per-block permissions |
| 20 | Google sign-in | **Built locally; OAuth-gated** | Google authorization-code flow, no-takeover linking, MFA handling and tests; needs an OAuth client and consent-screen verification from the church's Google account |
| 21 | Self-service password reset | **Token flow built; email delivery blocked** | Hashed single-use reset tokens, recovery forms and tests; requires working outbound email before links can be delivered |
| 22 | PWA improvements and store preparation | **Partial** | Installable PWA, offline fallback, no private caching; no store packages (no developer accounts) |
| 23 | Security, RLS, permissions, backups | **Verified in production** | 63/63 public tables have RLS enabled; 0 direct table grants to `anon`, `authenticated` or `PUBLIC`; production migration ledger has 19 entries including `010` and `012`–`020`; encrypted production backup/restore evidence is held in the private `oeci-backups` repository. |
| 24 | SEO and final quality audit | **Done / ongoing** | Canonicals, sitemap (incl. `/live`, `/faq`, `/testimonies`, `/about/pastor`), noindex on private routes; final audit repeats after any further work |
| 25 | Tutorial and Help Centre updated after completion | **Partial** | `/help` exists with the 5:18 video; it has not been extended for the new operations screens |
| 26 | Head Pastor biography | **Drafted, publication gated** | Production holds 31 verified facts and nine supplied biography sections; no section is published. PR #48 adds the administration workflow on `main`, pending production release and Head Pastor approval. |

### Genuine external blockers (nothing else is blocked)

1. **Payment provider / merchant account** — online giving and card giving.
2. **AI provider key** — the Church Assistant answering visitors.
3. **Email provider credential** — password reset, message notifications.
4. **SMS gateway and credits** — SMS notifications.
5. **Google OAuth client** — Google sign-in.
6. **An official streaming channel** — the Live section works, but there is nothing to stream until the
   church supplies its YouTube/Facebook link.
7. **App store developer accounts** — store packages.
8. **The Head Pastor's written approval** — publication of the biography, and branch details, sermon
   recordings and the statement of faith, all of which remain unsupplied.

## 12e. The operations repository, restore preparation and read-back proof

**Why a second repository.** GitHub will only manually dispatch a workflow that exists on
a repository's default branch. The backup workflow lived on this feature branch, so it was
unrunnable until PR #22 merged — and the backup has to exist *before* the merge. `ops/backup-repo/`
is the complete private repository to push: its default branch holds the approved
workflow, its protected `production-backup` environment holds the secrets, and its private
releases hold the archives. The public repository no longer carries either workflow.

**Reviewed-commit enforcement.** `approved-commits.txt` lists full 40-character SHAs. The
guard job refuses a branch, a tag, a short SHA or an unlisted commit, and the backup job
re-checks `git rev-parse HEAD` after checkout. `src/lib/backup/ops-repository.ts` and its
tests cover the parsing and the workflow invariants.

**Restore preparation.** `src/lib/backup/restore-prep.ts` creates `anon`, `authenticated`
and `service_role` (NOLOGIN, no password, `service_role` BYPASSRLS, the client roles not)
before `pg_restore --exit-on-error`, then reads them back and refuses the run if any is
missing or has the wrong attributes. `--no-acl` is never used. Seven tests, including two
against a real PGlite database.

**Project identity.** `assertOeciProject` pins the pooler username
(`postgres.afgjvlxvcxezjbodyumo`), the database (`postgres`), the pooler host shape, port
5432 and `verify-full`; `assertLedgerIncludes` pins the migration history. Another
Supabase project is refused, as is a direct (non-pooler) host.

**Read-back proof.** A release that exists is not an archive that is intact. After publish
the asset is downloaded again, re-hashed and compared with the verified digest and size,
and the checksum asset must agree (`verifyReadBack`). The rule for `verify-only` is
corrected: it checks the connection, identity, ledger and TLS and needs neither a
destination nor a publishing token; `full` checks every destination requirement before
the dump begins.

## 12d. Backup hardening: authenticated encryption, fail-closed destinations

The remote backup no longer uses unauthenticated AES-CBC. `src/lib/backup/archive.ts`
implements encrypt-then-MAC: AES-256-CBC for confidentiality, HMAC-SHA256 over the magic,
salt, IV and ciphertext for authenticity, with the two keys derived independently from
the passphrase (scrypt N=2^15, then HKDF with distinct labels). The archive is
authenticated **before** anything is decrypted or restored; a modified header,
ciphertext, tag, a truncated file or a wrong passphrase is refused. Nine tests modify
real bytes on disk and prove each refusal.

`src/lib/backup/production-connection.ts` centralises the connection rules: every
production call (probe, dump, source catalog) uses `PGSSLMODE=verify-full` with
`PGSSLROOTCERT` pinned to the bundled Supabase CA, the transaction pooler and a URL
without `verify-full` are refused before a socket opens, and the local restore target is
a separate environment with TLS disabled and no password. Ten tests cover the rules.

Fail-closed publishing: `BACKUP_TARGET` is required and never inferred from
`GITHUB_REPOSITORY`; the destination is read back from the API and must report
`private: true` or nothing is uploaded; only `github-release` is offered, because S3 and
SFTP have no end-to-end authentication or read-back verification and a half-working
adapter is worse than an absent one.

Operational correctness: both dump and restore exit codes are checked, streams carry
error handlers, the checksum is a streaming SHA-256, the working directory is
`RUNNER_TEMP` (the same one the workflow empties), `dropdb` failure is reported as a
warning instead of a success, and the archive, certificate, report and manifest are
removed with a positive check. `src/lib/backup/workflow.test.ts` (10 tests) asserts the
safety envelope itself: manual dispatch only, protected environment, typed confirmation,
concurrency, no archive in artifacts, only working adapters offered, and that the
evidence script contains no writing statement.

## 12c. Remote backup, and the corrected key strategy

**Remote backup (no load on the owner's PC).** `.github/workflows/production-backup.yml`
is manual-dispatch only and sits behind the protected `production-backup` environment,
which the preflight job additionally proves has a required reviewer. It dumps through the
verified Session Pooler on 5432 with `verify-full`, pipes the dump straight into
**AES-256-CBC with HMAC-SHA256 over the header and the ciphertext** (encrypt-then-MAC in
`src/lib/backup/archive.ts`: scrypt N=2^15,r=8,p=1 into a master key, then HKDF-SHA256 into
separate encryption and authentication keys; decryption authenticates before it decrypts),
checksums the ciphertext with a streaming SHA-256, restores it into a disposable PostgreSQL
17, and compares tables, row counts, row digests, grants, policies, RLS, constraints,
sequences and the migration ledger before publishing. Nothing touches the owner's computer;
the archive is never
a CI artifact (artifacts expire). `src/lib/backup/remote.ts` holds the catalog query,
the comparison and the report; `scripts/backup/remote-backup.ts` is the runner CLI;
`src/lib/backup/remote.test.ts` (6 tests) proves a lost table, a changed count, changed
content and a restore that widens grants are all caught, that a small or unencrypted
archive fails, and that no connection string reaches the report. Setup for three storage
adapters — private GitHub release (default, no new account), S3-compatible bucket, SFTP
— is in `docs/runbooks/remote-backup.md`. **Completed 2026-12-29:** the private GitHub release
path was selected and used; workflow `52533440761` completed an encrypted backup, restored it
to disposable PostgreSQL 17, verified the restored database, and published release tag
`backup-2026-12-29T13-44-48-782Z`. The private `oeci-backups` repository holds the evidence.

> Corrected here, 2026-12-27. This section previously said the dump is encrypted with
> `openssl enc -pbkdf2 -iter 600000`. It is not, and it must not be: `openssl enc` provides
> no authentication tag, so a modified archive cannot be detected before it is restored. The
> implemented construction is the encrypt-then-MAC format above, and `src/lib/backup/archive.test.ts`
> proves that a single changed byte anywhere in the file is refused. Both workflow copies
> (`production-backup.yml` here and the operations repository's) now start the disposable
> PostgreSQL 17 the CLI restores into; the operations copy previously installed only a client
> and so could never have completed a `full` run.

**Corrected key strategy.** The project already holds both new-format keys
(`publishable` and `secret`) beside the legacy `anon`/`service_role` JWTs, so the earlier
"rotate the JWT secret" advice is withdrawn: retire the legacy keys first (reversible),
rotate the signing secret last (permanent). Section 1b of
`docs/security/incident-containment.md` explains the difference between a publishable
key (public by design, RLS-governed, rotatable handle) and a secret key (bypasses RLS,
never leaves the server).

**Verified inventory (read-only, connectors):** no Edge Functions exist, no Vercel cron
jobs are defined, no Vercel webhooks exist, and no `SUPABASE_*`/anon/service-role
variable exists in any Vercel environment. Auth/GoTrue is configured for localhost with
no SMTP and no providers, and `audit_log_disable_postgres: true` means auth audit rows
are not a usable evidence source.

## 12b. The Data API exposure: containment and the admin check

**Historical exposure baseline (2026-12-03; remediated on 2026-12-29 — see §0).** At the time,
the production audit found all 37 public relations readable and writable by the
Supabase `anon` and `authenticated` roles, with row level security off. Migration
`014_client_role_lockdown` was then prepared but unapplied; it is now recorded in the
production ledger, and the current read-only inventory confirms 63/63 tables have RLS enabled
and no direct table grants to those client roles.

**Does the site need the Data API?** No, and that is now a test rather than a claim
(`src/lib/security/data-api-free.test.ts`): no `@supabase/*` package, no `/rest/v1/`
call, no `NEXT_PUBLIC_SUPABASE_*` or key variable anywhere in the source or tracked
env file, no JWT-shaped string in `src/`, `public/`, `config/` or the built client
bundles, and CSP `connect-src 'self'`. The only Supabase host in the policy is
`media-src` — Storage, not PostgREST.

Delivered this branch:

- `docs/security/incident-containment.md` — the recommendation (rotate the JWT secret
  and keys, disable the Data API or expose an empty schema, then apply 014), with
  exact impact, risks and recovery for each option, the evidence to collect and what
  it can and cannot prove, a containment checklist, and the things not to do.
- `npm run security:exposure` — a read-only evidence snapshot: identity, ledger,
  per-table RLS and client-role privileges, policies, role attributes, default
  privileges and per-table row counts (never content), with a SHA-256 of its own body.
  A role that does not exist yields null and a note, never a false all-clear.
- `/admin/security` ("Data exposure", `settings.manage`) — the same measurement
  against the live database, so the answer is checkable after the release instead of
  assumed: it reads "not contained" today and "contained" once 014 lands, and a
  database whose roles cannot be measured says so.

At the time of the original exposure investigation, nothing was disabled, revoked or changed in production. The later production lockdown is recorded in §0.

## 12a. Offline attendance and the release gate (this branch)

**Historical release-gate design.** The pending-migration checks below describe the pre-release baseline. The complete migration set was subsequently applied to production on 2026-12-29; use §0 for the current ledger and security status.


**Offline self check-in — built.** `src/lib/attendance/offline-queue.ts` queues a
member's own check-in on the device (localStorage, with an in-memory fallback), sends it
when the connection returns, and never drops one silently: a full queue refuses new
items, a failed batch keeps its items with an attempt count, and an item that keeps
failing is marked for attention rather than discarded. The key is one per member per
gathering, and `attendance_records_member_once` on `(session_id, profile_id)` makes a
replay a no-op, so a retry after a timeout that actually succeeded cannot double-record.
`src/lib/actions/attendance-sync.ts` is the server side: own attendance only, sessions
from the last 14 days only, `ON CONFLICT DO NOTHING`, and a per-item outcome of
recorded / duplicate / rejected. 17 tests (12 for the queue, 5 against the real schema).

**Release gate — built.** `npm run db:release-check` is read-only and answers GO or
NO-GO for the complete pending set through `020_media_promotions`: the
ledger, unknown entries, Supabase roles, testimony preconditions and client-role exposure.
The procedure is `docs/runbooks/migration-release-010-014.md`.

**Production backup — built.** `scripts/backup-production.ps1` is one command: dump and
encrypt in a single stream, checksum, encryption proof, restore into a disposable
cluster, comparison, cleanup, signed report. Configurable destination, session-pooler
default, verify-full TLS, hidden prompts. Proven in CI by a real end-to-end drill and
by Windows PowerShell 5.1 failure-path tests.

---

## 13. Historical staging rehearsal and migration readiness

**Historical status:** this rehearsal preceded the production migration release. The live production ledger and RLS state as of 2026-12-29 supersede the pre-release baseline below; see §0.

- Evidence pack: `docs/reviews/staging/STAGING-REHEARSAL.md` (**64/64 checks** from the final single run).
- Consolidated code validation: **1038/1038 regression tests**, typecheck and production build passed locally
  on 2026-12-28. These results do not claim a push, deployment or production migration.
- Inventory and order: `docs/reviews/staging/MIGRATION-INVENTORY.md`, pinned by
  `src/lib/db/migration-inventory.test.ts` so it cannot go stale silently.
- Recorded production baseline (read-only on 2026-12-03, not a fresh production read): `002…009` + `011`
  applied, **36 tables**; `010`, `012`, `013`, `014`, `015`, `016`, `017`, `018`, `019` and `020` are pending
  relative to that recorded baseline. The consolidated rehearsal rebuilt that state table for table and applied the
  ten pending migrations, ending at **62 application tables and 19 ledger rows**. Re-read the live
  ledger before any real release.
- Fresh install, upgrade, re-run, constraints, synthetic seeds, RLS, roles, permissions and a
  `pg_dump`/`pg_restore` round trip all passed; the restore matched the source on rows, policies,
  grants, constraints, RLS flags and migration history.
- **Finding, now fixed by migration 014:** with the schema at 013, 34 tables — `profiles`,
  `sessions`, `owner_recovery_codes`, `giving_records` among them — were still readable through
  Supabase's `anon`/`authenticated` roles, because only the tables whose own migration closed them
  were protected. `014_client_role_lockdown` revokes the whole schema from those roles, withdraws
  the matching default privileges and enables row level security everywhere. The application
  connects as the table owner and is unaffected.
- Migration numbering is coordinated across workstreams: audio/media uses 015, payments PR #39 uses 018,
  this remediation uses `019_service_and_visitor_integration`, and the Media & Promotions Manager adds
  `020_media_promotions`. The consolidated array retains 016 and 017 before 018, places 018 immediately
  before 019, and keeps 020 after 019. No number is reused or renumbered; the coordinated chain is
  **015 → 018 → 019 → 020**, and the consolidated disposable rehearsal passed 64/64 checks.
- At the time of this rehearsal: no production migration or backup claim was made and no new paid service was introduced. The production backup and migrations were subsequently completed on 2026-12-29; see §0.

## 14. Current operations, publication and report remediation

- Public visit requests remain expected visits, not attendance or member profiles. The staff handoff is
  row-locked and transactional; staff supply the actual visit date, repeat submissions are idempotent, and
  returning visitors can record a return visit without creating another member profile.
- Follow-up consent and contact preference are validated together in the form, application and migration
  019. Spam traps run after rate limiting and before any write or audit entry.
- Academy attempts and results expose only approved questions in stored order, and public content reads
  require verified publication. Drafts, unverified quizzes and answer keys remain inaccessible.
- Reports use one authorization-aware builder for the page and CSV. `reports.view` opens the page but does
  not grant every block: attendance uses `attendance.manage`, visitors use `visitors.manage`, prayer uses
  its visibility rules, and giving is aggregate-only under `finance.view`.
- The final consolidated disposable PostgreSQL run passed **64/64**, including migration upgrade/re-run,
  legacy-row safeguards, consent constraints, RLS denial and identical backup/restore fingerprints. It
  covered **19 migrations and 62 application tables** on that branch. At the time of that rehearsal the
  migrations were pending; production application was completed on 2026-12-29 and is confirmed by §0.
