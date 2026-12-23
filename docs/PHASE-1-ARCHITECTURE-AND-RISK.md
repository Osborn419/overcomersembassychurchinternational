# Phase 1 — architecture and risk assessment

**Phase 1 deliverable. Documentation only.** No application code, schema, migration,
environment variable, database row or deployment was changed to produce this document.
Its companion is [`MASTER-REQUIREMENTS-TRACKER.md`](MASTER-REQUIREMENTS-TRACKER.md); this
document explains the ground the later phases will be built on, and what could go wrong
on the way.

**Baseline:** `main` at `ad2c9ed`.

---

## 1. Method

Read-only inspection of the repository at `ad2c9ed`: the full route tree, every
administrator area, the data layer and migration set (`src/lib/db/schema.ts`, eight
migrations applied), all 37 live tables in the production Supabase project, the
authorisation catalogue, the media pipeline, the assistant, the middleware and headers,
the CI workflows, and the operational documents. Production claims are backed by the
recorded runs listed in the tracker (§1), not by memory.

What was deliberately not done: no schema change, no migration, no data write, no
environment change, no deploy, no purchase, no provider configuration.

---

## 2. Current architecture

### 2.1 Stack and runtime

| Layer | Choice |
|---|---|
| Framework | Next.js 15.5.29, App Router, React 19.3.1, TypeScript |
| Rendering | Server components by default; static where content allows; `force-dynamic` where correctness beats caching (sitemap, events, admin) |
| Styling | Tailwind CSS v4 with design tokens for the navy/gold identity, light/dark/system themes |
| Hosting | Vercel (production alias `https://overcomers-embassy-church.vercel.app`) |
| Database | PostgreSQL on Supabase (project `afgjvlxvcxezjbodyumo`), or embedded PGlite for local and preview work |
| Node | 22 in CI |
| Tests | `node --test` over `src/**/*.test.ts` — 343 tests across 12 files |
| Package manager | npm, lockfile committed |

### 2.2 Route layers

| Layer | Count | Character |
|---|---|---|
| Public `(site)` | 21 route files (17 fixed, 4 dynamic) | Server-rendered, statically cached where possible, indexable |
| Member `portal` + `account` | 14 | Authenticated, `noindex`, session-scoped |
| Admin | 18 route files (dashboard plus 17 areas) | Authenticated, role-gated, `noindex`, audited |
| API | 6 route files | Assistant, admin media (single-request and chunked), dev session (disabled in production), MFA enrolment |

The separation is structural, not cosmetic: the middleware sets `noindex, nofollow` and a
per-request CSP nonce on private areas, and every admin page calls a server-side guard
before it reads anything.

### 2.3 Data layer

A single access module (`src/lib/db`) exposes `query`, `queryOne` and transactions over
two drivers: a `pg` pool against Supabase, or PGlite (WASM Postgres) for local work,
selected by `DB_DRIVER`. PGlite is a single-writer engine and is guarded accordingly.
The same SQL runs in both, which is why the 343 tests exercise the real query paths
rather than a mock — and why a migration bug shows up locally before it reaches
production.

**Migrations are explicit and never automatic.** They live as a named, ordered list in
`src/lib/db/schema.ts` (eight steps, `002_core` … `009_media_upload_sessions`), applied by
`npm run db:migrate` and by nothing else. A production build refuses to open or migrate
the database; that rule is enforced in code and covered by a test. Every new table in
later phases arrives as a new named step, applied to a copy first, with a dump taken
beforehand.

**The 37 tables, by domain**

| Domain | Tables |
|---|---|
| Identity and access | `profiles`, `roles`, `permissions_catalogue`, `sessions`, `owner_recovery_codes` |
| Content | `pages`, `sermons`, `sermon_series`, `teachings`, `announcements`, `service_times`, `ministries`, `branches`, `giving_channels`, `media_links` |
| Programmes | `events`, `event_registrations`, `event_media` |
| Media | `media_assets` (bytes stored in the row), `media_upload_sessions`, `media_upload_chunks` |
| Academy | `quizzes`, `questions`, `attempts`, `attempt_answers`, `teaching_progress`, `monthly_scores`, `achievements`, `recognition_cycles` |
| Pastoral and contact | `prayer_requests`, `testimonies`, `visit_requests`, `contact_messages` |
| Platform | `notifications`, `activity_log`, `settings`, `schema_migrations` |

### 2.4 Authorisation

22 permissions in a catalogue, 8 administrator roles plus `member`, composed from the
catalogue rather than hard-coded per page (`src/lib/rbac.ts`). `super_admin` holds every
permission and is the Head Pastor's protected account. Sensitive permissions are marked
in the catalogue (results, member records, prayer, finance, audit, settings) and the
audit log records their use. Guards run on the server (`requireAdmin(permission)`), so
hiding a button is never the control.

New systems in later phases must extend this catalogue rather than invent parallel
checks: `live.manage`, `promotions.manage`, `promotions.approve`, `assistant.manage`,
`faq.manage`, `testimonies.approve`.

### 2.5 Authentication and recovery

Session cookies with server-side session records, MFA enrolment and an MFA gate for
privileged areas, must-change-password handling, owner recovery codes, and a dev-session
endpoint that is disabled outside development. Password and session material never
appears in logs. This layer is not being redesigned; it is being re-tested at each phase
because everything else depends on it.

### 2.6 Media pipeline

Images and video are validated on the bytes, not the extension, in one module shared by
browser and server (`src/lib/media/limits.ts`). Limits: 6 MB per image, 40 MB per video,
12 photographs per event. Above roughly 4.5 MB, which is where Vercel refuses a request
body before the function runs, the file is split into 3 MB parts, posted one at a time,
and reassembled with a byte-count and checksum check; an incomplete upload saves
nothing. Uploading and deleting are restricted to a Super Administrator with two-step
verification, and a file still referenced by a saved event cannot be deleted.

**The one architectural fact that constrains later phases:** the bytes live in
PostgreSQL, in `media_assets.bytes`. It is simple, transactional and already proven at
5.7 MB. It is also the wrong long-term home for video, and it will meet its limit if
promotions, live recordings and image variants are added on top. This is decision **X3**
in the tracker and risk **R3** below; it must be settled before Phase 5, not after.

### 2.7 Assistant

The route, policy guard, refusal rules, allow-listed links, per-IP rate limit and honest
503 already exist and are verified in production (`configured:false`, no key material).
What does not exist is a provider, an administrator configuration surface, and retrieval
of current published content: `knowledge.ts` is a 177-line module of approved facts
compiled into the bundle. The assistant therefore cannot yet answer from *this week's*
published events or sermons, and cannot be reported as operational.

### 2.8 Search and security headers

Dynamic sitemap of public routes plus published sermons, events and teachings; robots
policy; `noindex` on private areas; site-wide `Organization` and `WebSite` JSON-LD;
per-page titles and descriptions. Middleware sets a nonce-based CSP, `frame-ancestors`
from an explicit allow-list, and `X-Robots-Tag` on private paths. Missing for the media
phase: image sitemap entries, per-page canonical/OG, `VideoObject`, and a watch page per
public video.

### 2.9 Delivery and operations

| Concern | Current state |
|---|---|
| CI | Production smoke (weekly and manual, read-only), upload proof (manual, requires a real session), Windows PowerShell parse/DryRun, TypeScript loader on Windows, 390 px layout and touch targets |
| Release | Merge to `main` → Vercel build → deploy → smoke run |
| Migrations | Explicit step, never in the build, dump taken first |
| Backups | **Supabase Free: no provider backups, no PITR.** Manual encrypted `public`-only export before every schema change and weekly; quarterly restore drill (`docs/OPERATIONS.md` § Backups) |
| Health | Smoke test failure is treated as a page-down alert |
| Content safety | Standing rule: nothing invented; no test content published |

---

## 3. Proposed architecture for the new systems

Everything in this section is a **proposal for review**, not an implemented design. Names
are indicative; the shapes are what matter.

### 3.1 Events and announcements (Phase 2)

Extend, do not replace. `events` gains `featured boolean`, `status` (`draft`,
`scheduled`, `published`, `completed`, `cancelled`) alongside the existing
`is_published`/`content_status` pair, `registration_url`, `stream_url`, `seo_title`,
`seo_description`, and `is_online`. Announcements gain `poster_asset_id` and a nullable
`event_id`; nothing is copied between the two systems, and neither is generated from
the other.

### 3.2 Promotions (Phase 2)

`promotions` — campaign title, description, media references, destination URL, target
event or page, `status` (`draft`, `submitted`, `approved`, `published`, `expired`,
`archived`), `starts_at`, `expires_at`, `created_by`, `approved_by`.
`promotions_placements` — one row per slot a campaign occupies, from a fixed enum of
five slots, with a uniqueness rule that caps a slot to one live campaign. Rendering is
server-side and filtered by clock and status, so an expired campaign cannot be shown by
a stale cache. Approval requires a permission the author does not hold by default.

### 3.3 Live (Phase 3)

`live_streams` — provider (`youtube`, `vimeo`, `custom`), external id or validated URL,
title, description, poster asset, scheduled start and end, visibility, recording link,
`created_by`. **The live badge is derived**, from the schedule window and a provider
status check, never from a stored boolean. A provider that cannot be reached yields
"off air" or "status unavailable", never "live".

### 3.4 Assistant (Phase 4)

Keep the existing route and policy as the only door. Add a provider configuration
(stored as environment secrets, surfaced to administrators as configured/not configured
with a test-connection action), and a retrieval step that assembles context from the
same modules the public pages read — published events, sermons, pages, service times,
giving, help — filtered by publication state and by permission. The model receives
approved text and an allow-list of links; the answer is re-checked before it is returned.
Usage counters and provider errors are recorded in aggregate, without storing visitor
questions beyond the retention needed to debug.

### 3.5 Media and search (Phase 5)

Resolve `X3` first. If media moves to object storage, keep `/media/<id>` as a stable
public route that streams from storage, and add a descriptive slug segment for
crawlability without making ids guessable. Add image variants at upload time, image
sitemap entries for approved assets, per-page canonical/OG, and a watch page per public
sermon or broadcast with `VideoObject` and captions.

### 3.6 Portal, governance and notifications (Phase 6)

Add the new permissions to the catalogue and to the role matrix; extend the audit log to
promotion approval, stream changes, assistant configuration and testimony decisions
without ever recording prayer text or member content. Notifications stay in-app until a
channel is chosen (`X6`); delivery, consent and unsubscribe are then designed together,
not bolted on.

### 3.7 Mobile (Phase 7)

Decision first (`APP1`): the current PWA is a manifest and a service worker, with no push
subscription infrastructure. A store release needs a signing identity, push, deep links
and store assets, and the store accounts must be church-owned (`X7`). Packaging the
website in a webview will not be presented as an app.

---

### 3.8 The Head Pastor's biography (Phase 2d)

The site today is deliberately honest about the gap: About shows his name, title and four
approved portraits, then a panel saying the biography is awaited
(`CHURCH.headPastor.biographyStatus = "pending_verification"`). The preliminary facts now
supplied do not change that on their own — they are unverified and unapproved.

**Proposed model — facts and prose kept apart:**

* `biography_facts` — one row per claim (birth details, schools, grades, Bible school,
  banking career, mentor, building history), each with `state` (`supplied`, `verified`,
  `approved`, `published`), `source`, `verified_by`, `verified_at`, `approved_by`,
  `approved_at`. The register in `docs/reviews/biography/SUPPLIED-FACTS.md` is the paper
  version of this table; the database version is what makes the rule enforceable.
* `biography_sections` — the readable biography: heading, body, order, `state`, and a
  reference to the facts it draws on.
* `biography_revisions` — an immutable snapshot of every approved version, with author,
  approver, timestamp and reason, so an approved change can always be traced and restored.

**Rendering rule:** the public page reads `state = 'published'` only. There is no
"preview" path into production. A correction is a new approval that supersedes the old
snapshot; nothing is edited in place.

**Permissions:** `biography.manage` (content administrators) and `biography.approve`
(the Head Pastor's Super Admin account only). Approval by the author of the draft is
refused in the server action, not merely hidden in the UI.

**Interaction with the assistant:** AI3 may quote published biography text only, must
never state his testimony as fact, and must decline questions about family, former
marriage or private matters with the same honesty it uses elsewhere.

### 3.9 Contact-message delivery (Phase 1b — a live defect)

The audit (`docs/reviews/contact-delivery-audit.md`) found that the platform has storage but
no delivery: `submitContactMessage` writes a row and returns a friendly message, and nothing
reads that row or sends anything. The database confirms it — one message, unread since
16 December, and no column anywhere that could hold a delivery attempt.

**Proposed shape:**

* `contact_messages` keeps the message and gains the workflow fields it was designed for:
  category, read state, assignee, status (`new`, `in_progress`, `responded`, `archived`),
  handler, internal notes, retention date.
* `message_outbox` — one row per notification owed: `state` (`pending`, `sending`, `sent`,
  `failed`, `abandoned`), `attempts`, `next_attempt_at`, `last_error`, `provider_message_id`,
  and a deduplication key per (message, recipient). A provider outage becomes a delay, never
  a loss.
* A delivery runner drains the outbox with exponential backoff; the inbox shows the state of
  every notification so an administrator can see "saved, email failed" rather than nothing.
* `messages.manage` joins the permission catalogue; routing maps a category to recipients
  and never copies pastoral detail to a general list.

**Proposed directions (21 December 2026, awaiting confirmation):** general enquiries to the
official church office, finance notices to authorised finance staff, and confidential pastoral
information under a restricted route (X16). The email provider and a church-controlled sending
domain remain **open** (X15), so until the church approves both, a message is saved and visible in
the inbox rather than lost.

**Sender identity:** the church's Gmail address is a fine *recipient*, but it is a poor
*sender* — mail sent as `gmail.com` from a server fails SPF and lands in spam. A
church-controlled domain with SPF, DKIM and DMARC is part of MSG4 and is decision X15.

### 3.10 Online giving (Phase 2f)

Today: two published MTN MoMo accounts, a safety notice asking donors to match the
registered name, and nothing else. No payment integration, no transaction table, no receipt,
no finance administration area. `finance.view` already exists and is marked sensitive; the
finance role holds it.

**Proposed shape:**

* A provider adapter (`src/lib/payments/<provider>.ts`) that creates a checkout for a
  `donation` row OECI itself has created, and a webhook route that verifies a signature and
  then **independently verifies the transaction** with the provider before anything changes.
* `donations` — OECI reference (unique), provider reference (unique), donor details
  (optional, private), category, amount, currency, method, status
  (`pending`, `paid`, `failed`, `refunded`, `awaiting_reconciliation`), timestamps.
* `payment_events` — append-only: every webhook body hash, verification result, transition,
  and the identity of any administrator who acted. This is both the audit trail and the
  evidence for a dispute.
* `receipts` — unique number, issued timestamp, a frozen snapshot of the fields printed on
  it, so a reprint years later cannot drift from what was sent.
* `reconciliation` — direct MoMo transfers the church confirms by hand, with who confirmed
  it and against which statement line.
* **No card fields exist in OECI's forms.** Hosted checkout only, which keeps OECI out of
  card-data scope entirely.
* Idempotency is enforced in the database (unique provider reference + a state machine),
  not in the handler, so a replay cannot create a second receipt even under concurrency.

**Boundaries already decided:** the church owns the merchant account; settlement goes to a
church account the church approves; receipts carry no tax language without written
confirmation; giving is private by default and no public donor list exists.

**Proposed directions (21 December 2026, awaiting confirmation):** Paystack is the preferred
candidate for **evaluation**, subject to written answers to the nine open questions before any
account exists (X12); settlement to a church-controlled account in the registered name still
needs written confirmation (X13); General Giving only at launch (X14); receipt wording proposed,
with retention still open (X17); Ghanaian payments in GHS only (X18). None of these is an
approval, and none is attributed to the Head Pastor.

## 4. Risk register

Likelihood and impact are High / Medium / Low. Every risk has an owner and a mitigation
that is already reflected in the tracker.

| ID | Risk | L | I | Mitigation | Owner |
|---|---|---|---|---|---|
| R1 | A migration damages live data | M | H | Explicit migrations only, tested on a copy, encrypted dump first, reversible SQL, no destructive statements in the same step as a new one | Platform engineering |
| R2 | Test content reaches the public site | M | H | Draft-first defaults, publication requires date and venue, a labelled-test rule, and a pre-release database sweep in Phase 9 | Church office + engineering |
| R3 | Media stored in PostgreSQL hits a size or bandwidth limit as promotions and recordings are added | M | H | Decide storage (`X3`) before Phase 5; enforce the 6 MB/40 MB ceilings meanwhile; measure table size each phase | Platform engineering |
| R4 | The assistant invents a policy, time or event | M | H | Retrieval only from published rows, allow-listed links, refusal tests, and no "operational" claim until a real production transcript exists | Platform engineering |
| R5 | The assistant leaks member or prayer data | L | H | Permission-filtered retrieval, adversarial prompt suite, no member tables in context, review before enabling | Platform engineering |
| R6 | A live badge lies | M | H | Status derived from schedule and provider, unknown state shown honestly, no manual "force live" flag | Platform engineering |
| R7 | Promotions make the site look like an ad board | M | M | Fixed slots, one live campaign per slot, church imagery only, design review at three widths | Engineering + Head Pastor |
| R8 | New admin areas bypass the permission model | M | H | Extend the catalogue, guard every route and API server-side, run the role matrix per phase | Platform engineering |
| R9 | Scope creep turns Phase 2 into a rewrite | M | M | One PR per system, documented exit criteria, no refactor of working modules without a failing test to justify it | Platform engineering |
| R10 | Search expectations outrun reality | M | M | No ranking promises; measurement only, and only once Search Console is church-owned (`X8`) | Church office + engineering |
| R11 | App-store accounts, fees or review block release | H | M | Documentation and assets first, submission only after written approval (`X7`), no claim of publication before review passes | Church office |
| R12 | The tutorial drifts from the product | M | M | Tutorial last (Phase 8), script reviewed against the live UI, every instruction executed before release | Engineering + narrator |
| R13 | The production smoke test is mistaken for full coverage | M | M | Smoke proves reachability, gating and media integrity; workflow evidence is stated separately per phase | Platform engineering |
| R14 | Credentials or member data leak through logs, screenshots or documentation | L | H | No secrets in the repo or docs, redaction in audit entries, screenshots taken from non-sensitive screens only | Platform engineering |
| R15 | Enhancing the church's own photographs drifts into invention — a brighter wall becomes a different building, a colour shift misrepresents the premises, or a stock/AI image replaces the real one | M | H | Enhance only the genuine file, never add, remove or move an element, keep the original byte-identical, publish only after the Head Pastor approves the before/after sheet, and state measurements rather than adjectives | Platform engineering + Head Pastor |
| R16 | An unverified claim about qualifications, awards or dates is published and later proves wrong | M | H | The S0–S3 ladder, a fact register, and a publication gate that reads only published rows; unverified facts cannot be selected in the editor | Church office + engineering |
| R17 | Private family material — a former spouse, children, a school — reaches the site through well-meaning prose | M | H | Explicit never-publish list, content fields that do not exist for it, and a line-by-line exclusion check signed before publication | Church office + Head Pastor |
| R18 | Contested or legal material is published | L | H | Nothing contested is written without his written approval and a legal review; the register marks such material as out of scope | Head Pastor |
| R19 | Religious experience is presented as established fact, or borrowed for marketing | M | M | First-person attribution, approval of exact wording, and an assistant rule that refuses to assert it | Head Pastor + engineering |
| R20 | A repeated webhook or a retried callback creates a second payment or a second receipt | M | H | Unique provider reference and a state machine in the database; idempotent handlers; receipt numbering issued once | Platform engineering |
| R21 | A donation is treated as paid because the browser came back to a success URL, or because someone screenshotted a transfer | M | H | Redirects are hints only; status changes only from a server-side verification result; direct transfers need an administrator's recorded reconciliation | Platform engineering |
| R22 | OECI drifts into card-data scope by building its own card form | L | H | Hosted checkout or redirect only; no card, CVV, PIN or wallet-credential field exists in any OECI form | Platform engineering |
| R23 | Money is settled to a personal account, or a donor's "proof of payment" screenshot is trusted | M | H | Church-owned merchant account and approved settlement destination (X13); screenshots are never verification | Head Pastor + church office |
| R24 | Refunds and disputes are mishandled, or a donor is left without a record | M | M | Refund and dispute states in the model, an audit row per action, and a receipt that can be reissued | Church office |
| R25 | Contact messages are lost, or silently never notified (the current defect) | H | H | Outbox with retries, delivery state visible in the inbox, alerting on persistent failure, and the MSG10 production proof | Platform engineering |
| R26 | Pastoral-care detail reaches every administrator's inbox | M | H | Category-based routing and permissions; prayer detail never enters the contact pipeline; MSG6 tests prove it | Platform engineering |
| R27 | Notification email is spoofed or lands in spam because it is sent from a personal Gmail address | M | M | Church-controlled sending domain with SPF, DKIM and DMARC (X15); bounce and complaint handling in MSG8 | Platform engineering |

---

## 5. Phase plan, exit criteria and rollback

| Phase | Deliverable | Exit criteria | Rollback |
|---|---|---|---|
| 1 | This document and the tracker | Approved by you; no code changed | Delete the documentation branch |
| 1b | Contact-message reliability | Saved message reaches the inbox and the church mailbox; forced failure retries without loss or duplication; unauthorised read refused; test records removed | Revert the merge; messages already stored stay stored |
| 2 | Events, announcements, promotions | Migrations applied to a copy then production; role matrix passes; one real, approved campaign live; smoke green | Revert the merge; migrations are additive, so old code still runs |
| 2d | The Head Pastor's biography | Every intended fact at S1; his approval at S2 recorded; exclusions checked; About shows approved text and a dedicated page exists; revisions visible | Unpublish; the About panel returns; tables are additive and empty until content exists |
| 2f | Online giving | Sandbox matrix passed; one real small donation, receipt, refund and reconciliation; settlement matched; no test data left | Feature flag off and the published MoMo accounts remain |
| 3 | Live section | Truthful status proven in four states; playback on a real phone | Feature flag off; navigation entry removed |
| 4 | Working assistant | Real provider, real answer, refusal documented, `configured:true` in production | Unset the key; the route returns to an honest 503 |
| 5 | Media and search | Sitemaps and structured data validate; canonicals correct; drafts excluded | Revert sitemap/metadata commits; media URL route stays stable |
| 6 | Portal, FAQ, testimonies, notifications | Every capability audited; testimony policy implemented; role matrix green | Revert the merge; new tables are additive and empty |
| 7 | Mobile | Store review passed, or assets ready and submission approved | Nothing is published until review passes |
| 8 | Tutorial | Every instruction executed against production | Keep the current video until the new one is approved |
| 9 | Final audit | Content register signed; no test content; restore drill recorded | Not applicable — audit only |

Cross-phase rules:

* One system per pull request, with its own tests and its own evidence.
* No phase begins before the previous phase's exit criteria are met and reviewed.
* Any migration ships with a written down-path and a dump reference.
* Production verification is read-only unless a real content item is being created by
  the church office, and then it is labelled and removed.

---

## 6. Assumptions

| # | Assumption | If wrong |
|---|---|---|
| A1 | The church wants the platform to remain on Vercel + Supabase at current tiers | Re-plan hosting, storage and limits before Phase 5 |
| A2 | The Head Pastor's account remains the protected Super Admin, and the two-step gate stays mandatory | Every phase's permission work changes |
| A3 | The official facts in §3 of the directive (name, pastor, motto, location, service times, timezone, email, WhatsApp) are final and complete | Content and assistant answers must be re-grounded |
| A4 | No new official information (history, doctrine, ministries) exists beyond what is already published | Those sections stay administrator-managed and empty rather than invented |
| A5 | YouTube is an acceptable live and recordings host, subject to the church's channel | Provider abstraction in L1 absorbs the change; no purchase assumed |
| A6 | A free-tier AI provider is acceptable for launch | Cost approval needed before Phase 4 |
| A7 | The church owns, or will own, the Play Console and Apple Developer accounts | Mobile phases stop at documentation |
| A8 | The existing narrator is available for re-recording | A substitute voice changes the tutorial plan |
| A9 | Traffic stays within current hosting limits during launch | Performance and cost review before Phase 9 |
| A10 | Media may remain in PostgreSQL until `X3` is decided | No promotions or recordings beyond the current ceilings |
| A11 | The biography facts supplied for drafting are his own account, and he will confirm or correct each before publication | Nothing can rise above S0; no biography is published |
| A12 | Any contested material is out of scope unless he approves it in writing and legal review is arranged | The biography stays to the uncontested account |
| A13 | The proposed vision and mission wording is his to approve, and the recorded aims already quoted remain until he decides | Both statements stay labelled PROPOSED and unreferenced |
| A14 | The church will open and control a merchant account in its own registered name (proposed, X13; written confirmation pending) | No online giving; the published MoMo accounts remain the only method |
| A15 | Paystack supports MTN MoMo, Telecel Cash, AT Money and cards for a Ghanaian church, at rates confirmed in writing (first candidate, X12) | Re-evaluate the shortlist before any integration |
| A16 | The church can control a sending domain for email (or accept a provider's verified sending domain) — open, X15 | Notifications would be sent from a shared domain, with worse deliverability |
| A17 | Authorised finance staff will reconcile direct transfers and hold `finance.view` | Giving records stay incomplete and unreconciled |
| A18 | Gemini Flash-Lite on the currently supported model version has real API access and free-tier headroom for the assistant's expected volume (X1) | Phase 4 stays off; the route keeps returning an honest 503 |

---

## 7. What this phase deliberately did not do

No table was created, altered or dropped. No migration was written or applied. No route,
component, guard or configuration was touched. No environment variable or secret was
read, changed or documented with a value. Nothing was deployed, purchased, configured
with a provider or submitted to a store. The only files added are this document and the
tracker.

---

## 8. What you are being asked to approve

1. The register in the tracker as the definition of the work, including the phase order.
2. The eighteen open decisions in tracker §5 — AI provider, streaming source, media storage,
   FAQ and testimony content, testimony policy, notification channels, store accounts, search
   ownership, biography verification, publication limits, legal review, payment provider,
   merchant account, giving categories, email provider and domain, message routing, receipt
   wording and retention, and international giving. Fourteen carry a proposed direction that
   still needs confirmation; X15 has no proposal at all. None of them is an approval yet.
3. That Phase 2 may begin with the events and announcements changes only, promotions
   following in a separate pull request once the first is reviewed.
