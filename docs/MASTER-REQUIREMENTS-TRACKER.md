# Master requirements tracker — OECI digital platform

**Status of this document:** Phase 1 deliverable. Documentation only. No application
code, schema, migration, environment variable or deployment was changed to produce it.

**Baseline:** `main` at `ad2c9ed` (the commit merging PR #20), read on the day of
writing. Every statement below describes that tree and the live deployment it serves,
not an earlier state.

**How to read it**

| Column | Meaning |
|---|---|
| **ID** | Stable identifier. Phases cite these, commits cite these. |
| **Status** | One of the six states in §2. Never inferred from a screenshot. |
| **Owner** | Who must do the work or grant the approval. "Platform engineering" is the coding work; "Church office" means a real person at OECI; "Head Pastor" means pastoral sign-off. |
| **Required work** | What has to change, in concrete terms. |
| **Depends on** | What must be true first. |
| **Affected components** | The files, tables, routes and workflows that will move. |
| **Tests** | What must exist and pass before the status can rise. |
| **Acceptance evidence** | What will be shown as proof — the same standard for every row. |

---

## 1. Baseline: what already exists and is verified

This section exists so no phase rebuilds working software. Each row is confirmed
against the tree at `ad2c9ed`.

| Area | State | Where it lives |
|---|---|---|
| Public site — 21 route files (17 fixed pages plus 4 dynamic templates): home, about, services, sermons (+detail), events (+detail), academy (+teaching, attempt, result), branches, ministries, prayer, giving, contact, visit, help, leaderboard, legal (privacy, terms) | Working | `src/app/(site)/**` |
| Member portal — 14 routes: portal, academy, teachings, results, achievements (+certificate), leaderboard, events, announcements, notifications, prayer, profile; account password/security | Working | `src/app/portal/**`, `src/app/account/**` |
| Administration — 18 route files (dashboard plus 17 areas): events, announcements, content pages, ministries/branches, members, administrators, academy teachings and quizzes, results, recognition, prayer care, reports, activity log, settings | Working | `src/app/admin/**` |
| Authentication: sessions, MFA enrolment and gate, owner recovery codes, must-change-password, dev-session disabled in production | Working | `src/lib/auth/**`, `sessions`, `profiles` |
| Authorisation: 22 permissions, 8 administrator roles + member, server-side guards | Working | `src/lib/rbac.ts`, `src/lib/auth/guards.ts` |
| Audit trail of sensitive actions | Working | `activity_log`, `src/lib/audit.ts` |
| Event media: poster, up to 12 photographs, video file or link; chunked upload above the 4.5 MB request ceiling; type sniffing; 6 MB image / 40 MB video; super-admin + two-step gate; 401/403/409 matrix | Working | `src/lib/media/**`, `/api/admin/media/**` |
| Announcements as a system separate from events (importance, category, audience, publish/expiry) | Working | `announcements`, `/admin/announcements`, `/portal/announcements` |
| Teaching Academy: lessons, timed quizzes, server-side marking, attempt limits, results, achievements, printable certificates, monthly leaderboard with pastoral approval | Working | `src/lib/academy/**`, `src/app/portal/**` |
| Head Pastor profile on `/about`: name, title, four approved portraits, and an honest "awaiting confirmation" panel where the biography belongs — no invented biography | Working as designed; biography awaited | `src/app/(site)/about/page.tsx`, `src/lib/church.ts` (`headPastor.biographyStatus`), `src/lib/portraits.ts` |
| AI assistant *shell*: widget, policy guard, refusal rules, allow-listed links, per-IP rate limit, honest 503 when unconfigured | Working, no provider | `src/components/site/assistant/**`, `src/app/api/assistant/route.ts`, `src/lib/assistant/**` |
| SEO: dynamic XML sitemap of public pages, robots policy, `noindex` on private areas, site-wide `Organization` + `WebSite` JSON-LD, per-page titles and descriptions | Partial — see S1–S4 | `src/app/sitemap.ts`, `src/app/robots.ts`, `src/middleware.ts`, `src/app/layout.tsx` |
| Security headers: nonce-based CSP, frame-ancestors allow-list, HSTS via host | Working | `src/middleware.ts` |
| Tutorial video and Help Centre: 39 979 349-byte MP4, poster, thumbnail, 77 WebVTT cues | Working and verified live | `public/media/**`, `src/lib/help.ts` |
| Tests: 343 across 12 files; type check and production build clean | Working | `npm test`, `npx tsc --noEmit`, `npx next build` |
| CI: production smoke (read-only, weekly + manual), upload proof (manual, needs a real session), Windows PowerShell 5.1 parse/DryRun, TypeScript loader on Windows, 390 px layout and touch targets | Working | `.github/workflows/**` |

**Production evidence already on file** (these are references, not claims):

| Reference | What it proves |
|---|---|
| Smoke run `49314986988` | Live site: 9/9 pages 200 with expected content, `/portal` and `/admin` 307, `POST /api/admin/media` 401 and `/upload` 401 for an anonymous visitor, `/api/assistant` 200 `configured:false` with no key material, tutorial 39 979 349 bytes with byte ranges, a 206 seek, captions, SHA-256 equal to the committed file, H.264 1080-line decode |
| Upload proof run `49179513380` | 5.6 MB poster, two photographs and a 5.7 MB video uploaded through the real admin UI against production, saved, reloaded, shown on the public page; temporary content removed afterwards |
| Layout run `49315437084` | 390 px: launcher 48×48, 26 footer links ≥ 44 px, no overflow, no broken images, no console errors, desktop unchanged |
| Database snapshot, production | 1 real published event, 0 test events, 0 media assets, 0 event media, 0 upload sessions or chunks, 2 profiles, 4 live sessions (both church accounts) |

---

## 2. Status vocabulary

1. **Not started** — nothing in the tree.
2. **In progress** — partial implementation, not yet usable end to end.
3. **Implemented in source** — code exists, nothing proven.
4. **Passed local tests** — automated tests and type check pass locally.
5. **Verified in production** — exercised against the live deployment with evidence attached.
6. **Blocked by an external dependency** — cannot proceed without a decision, account, credential or third party.

A row may carry two states where the honest answer is mixed, e.g. *4 local, 2 admin UI*.
Status never rises on the strength of a build or a screenshot alone.

---

## 3. Requirement register

### Phase 1b — contact message reliability (MSG series)

**A live defect, not a future feature.** A visitor submits the contact form, is told
"Message received", and the church never sees the message. The full investigation is in
[`docs/reviews/contact-delivery-audit.md`](reviews/contact-delivery-audit.md); the short
version is that messages are written to `contact_messages` and nothing reads them, and no
email code exists anywhere in the repository. One message has sat unread since 16 December.

**On merge, Phase 1b starts before any other implementation work**, and the message already in
that table is handed to the church office as a real enquiry. It is never deleted as test data;
the only records removed at the end of MSG10 are the ones created by the acceptance test itself.

| ID | Requirement | Status | Owner | Required work | Depends on | Affected components | Tests | Acceptance evidence |
|---|---|---|---|---|---|---|---|---|
| MSG1 | Audit the whole contact pipeline | **4** | Platform engineering | Trace form → action → validation → database → email → inbox → logs → production configuration, and say exactly where it breaks | — | `contact-form.tsx`, `src/lib/actions/public.ts`, `contact_messages`, all 37 tables | Repo-wide search for mail libraries; read path check; production row query | Audit written with file and line references, plus the production row (§3 of the audit) |
| MSG2 | Message record and status model | **4** | Platform engineering | Extend `contact_messages` with category, read/unread, assignment, in-progress, responded, archived, handler, internal notes and a retention field; existing rows stay valid | MSG1 | `contact_messages`, migration, admin forms | Migration on a copy; old rows readable; status transitions tested | A message moved through every state, with who did it recorded |
| MSG3 | Administrator inbox | **4** | Platform engineering | `/admin/messages`: list, unread count, filters by date, category, status, handler; search; detail view; assignment; internal notes | MSG2, G1 | new admin area, navigation, queries | 401 for anonymous, 403 without the permission, tenant isolation | Inbox in production showing a real message end to end |
| MSG4 | Email provider and sender identity | **3 / 6** | Platform engineering + Church office | Choose a provider and a church-controlled sending domain with SPF, DKIM and DMARC; the recipient stays `overcomersembassychurch@gmail.com` until another is approved | X15 | env secrets, provider module | Test send from the real domain; header check; spam-folder check | A message received in the church mailbox, with headers |
| MSG5 | Database-backed outbox with retries | **4** | Platform engineering | `message_outbox`: pending / sending / sent / failed / abandoned, attempts, next attempt, last error; a worker or scheduled route drains it with backoff | MSG2, MSG4 | new table, delivery runner, admin indicators | Temporary provider failure; retry; no loss; no duplicate send | Forced outage, then delivery after recovery, one email only |
| MSG6 | Routing and permissions | **4 / 6** | Platform engineering | Route by category to the right recipients; pastoral detail never goes to a general list; new permission `messages.manage`; administrators see only what their role allows | MSG3, G1 | `rbac.ts`, outbox routing | Role matrix across inbox and email routing | A pastoral-category message that never reaches a general administrator |
| MSG7 | Visitor acknowledgement | **4** | Platform engineering | Confirm the message is **saved**, not that it was delivered to a person; optional acknowledgement email with the reference | MSG5 | form copy, email template | Wording review; send failure does not lose the message | A submitter receives the acknowledgement, and the message is still in the inbox |
| MSG8 | Bounce handling and alerting | **3 / 6** | Platform engineering | Record provider errors and bounces; retry temporary failures; surface persistent failure in the inbox and to the administrator; allow a manual resend | MSG5 | outbox, inbox, alerts | Bounce simulation; repeated failure alert; resend without duplicate | A bounced notification visible and resent |
| MSG9 | Privacy, retention and abuse control | **3** | Platform engineering | Keep contact separate from prayer; rate limit (exists, 4/hour/IP); spam guard; retention and deletion rules; no message text in logs | MSG2 | actions, schema, logs | Rate limit test; log inspection shows no body text | Retention job and a clean log sample |
| MSG10 | Production acceptance | **1** | Platform engineering + Church office | Submit a labelled test message on production; verify row, inbox, church email, acknowledgement; break delivery and prove retry without loss or duplication; prove an unauthorised user cannot read it; remove the test records | MSG3–MSG9 | production | The nine-step checklist in the audit §5 | A run id plus screenshots, and a database check that no test row remains |

**Phase 1b implementation (this branch).** The code, migration and tests are in the tree:
migration `010_message_delivery` (`contact_messages` columns, `contact_message_notes`,
`contact_message_events`, `message_outbox`, `contact_message_write_failures`), `src/lib/messages/*`,
`/admin/messages` and `/admin/messages/[id]`, the `messages.manage` permission, the rewritten
visitor submission path and 44 new tests.

Two properties are worth stating precisely, because earlier revisions overstated them:

* a reference is **20 hexadecimal characters (80 bits)** — at 20 million messages the birthday
  bound is about 1 in six billion, where 48 bits would have reached roughly 51% and 32 bits was
  certain; 8- and 12-character references from earlier revisions are still accepted, never
  rewritten;
* a failed **secondary** write (handling history, queue row, activity log) never fails a submission,
  is recorded in `contact_message_write_failures` with the error's class and code only, and is shown
  in the inbox with a **Mark as reviewed** control. Where the database itself is unavailable the
  record cannot be persisted; one safe log line remains, and that limitation is documented. Evidence — permission matrix, rendered pages, test and build results, and the
release runbook — is in
[`docs/reviews/contact-delivery/IMPLEMENTATION.md`](contact-delivery/IMPLEMENTATION.md).
Nothing claims production verification: MSG10 stays **1** until the migration is applied and a
real submission is confirmed on the live site.

### Phase 2 — public content and publishing architecture

| ID | Requirement | Status | Owner | Required work | Depends on | Affected components | Tests | Acceptance evidence |
|---|---|---|---|---|---|---|---|---|
| E1 | Event lifecycle and fields | **3** | Platform engineering | Add `featured`, `cancelled`/`completed` states, external registration and streaming URLs, per-event SEO title/description, online-or-physical venue; migrate existing rows safely | — | migration `events`, `EventForm`, `/admin/events`, `/events`, `/events/[slug]` | Migration up/down against a copy; state transitions tested; no event published without date and venue | Prod smoke still 200 on `/events`; a real event created, cancelled and hidden; screenshots at 390 px and 1440 px |
| E2 | Events separated from posts | **5** | — | Keep as is; only the linkage (A2) is added | — | — | Existing tests keep passing | Merge review of PR #20; smoke |
| E3 | Events calendar | **1** | Platform engineering | Month and list views assembled from published events, timezone-correct (Africa/Accra), no client-side date drift | E1 | `/events`, new calendar component | Date-boundary tests; DST-free zone check; 390 px | Calendar renders 3 months of fixture data correctly, then real data |
| E4 | Event detail page completion | **2** | Platform engineering | Registration block, streaming link, gallery and poster already exist — add related events, share previews, structured data | E1, S3 | `/events/[slug]` | Rich-results validation; anonymous registration attempt | Live page walk-through on a real event |
| E5 | Homepage event placement | **2** | Platform engineering + Church office | Featured-event slot driven by E1, with a real event chosen by the church | E1 | `src/app/(site)/page.tsx` | Empty state; one event; several | Screenshot on production after a real event is featured |
| A1 | Announcement media and workflow | **3** | Platform engineering | Poster/image on an announcement using the existing media pipeline; keep audience, category, publish and expiry | Media pipeline (exists) | `announcements`, `/admin/announcements`, `/portal/announcements` | Upload gate tests (401/403); expiry hiding | Real notice posted, seen by members only, then expired |
| A2 | Announcement referencing an event | **1** | Platform engineering | Nullable `event_id` and a "related event" card; never copies event fields | E1 | `announcements`, admin form, public notice | FK behaviour on cancelled events; no duplication | Notice pointing at a real event, both views correct |
| A3 | Public announcements area, distinct from events | **2** | Platform engineering + Church office | Public listing for published, non-expired announcements with their own taxonomy | A1 | `/announcements` (new) or section on `/`; navigation | Drafts and members-only notices never appear publicly | Production page showing only approved notices |
| A4 | Clear separation in the administrator dashboard | **2** | Platform engineering | Sidebar grouping, distinct icons and empty states for Events vs Announcements vs Promotions | A1, P1 | `/admin` layout | Manual walk-through with each role | Screenshots per role |
| P1 | Media & Promotions Manager — data model and uploads | **1** | Platform engineering | `promotions` and `promotions_placements` tables, reuse media assets and chunked upload, campaign title/description | Media pipeline | new tables, admin area, `/api/admin/promotions/**` | Upload and permission tests mirroring the media suite | A promo drafted with a real poster and video |
| P2 | Placements and scheduling | **1** | Platform engineering | Five approved slots (homepage hero, homepage featured, events page, event detail, help/academy), start and expiry, deterministic expiry sweep | P1 | home, `/events`, `/events/[slug]`, `/help` | Clock-based tests; expired never renders; slot caps | A campaign live in one slot, expired in another |
| P3 | Approval workflow and permissions | **1** | Platform engineering | Draft → submitted → approved → published; new permissions `promotions.manage`, `promotions.approve`; server enforcement | P1, G1 | `rbac.ts`, admin UI, API | 401/403 matrix per role; approver ≠ author rule if required | Role matrix run against production with a real account |
| P4 | Responsive variants, compression, preview | **1** | Platform engineering | Aspect-ratio presets, generated sizes, video posters, lazy loading, desktop/mobile preview | P1 | image pipeline, admin preview | Lighthouse; byte-size checks; 390 px | Before/after bundle and LCP figures |
| P5 | Guardrails against an advertising look | **2** | Platform engineering | One hero promotion maximum, restrained type, church imagery only, no third-party ad slots | P2 | design tokens, placements | Visual review at 390/768/1440 | Design review sign-off, screenshot set |

### Visual quality — V-series (runs beside Phase 2, gated on the Head Pastor's approval)

Raised by the Prophet: the church exterior photograph, which shows the building with a car
parked in front, reads too dark. This is a genuine OECI photograph, not a stock or generated
image, and it must stay that way — the work is exposure, colour and clarity on the original,
never a replacement scene.

**Affected asset (verified):** `public/images/people/church-premises.webp` — 74 186 bytes,
719 × 1055 px, WebP, registered as gallery slot `premises` in `src/lib/gallery.ts` and
rendered by `src/components/site/gallery-grid.tsx` in the homepage church-life grid
(4:3 cell, `object-cover`, two columns below 640 px, about 169 px wide on a 390 px phone).

| ID | Requirement | Status | Owner | Required work | Depends on | Affected components | Tests | Acceptance evidence |
|---|---|---|---|---|---|---|---|---|
| V1 | Confirm the photograph in question is the right one | **5** | Platform engineering | Trail the asset from the gallery slot to the rendered page and check the content against the Prophet's description | — | `src/lib/gallery.ts`, `gallery-grid.tsx`, `public/images/people/church-premises.webp` | File is the only `church-premises` asset; slot points at it; content shows the building, forecourt and car | Recorded in `docs/reviews/exterior/README.md` §1 |
| V2 | Professional enhancement of the exterior photograph | **3** | Platform engineering | Shadow and black-point lift, gentle exposure, colour-noise damping, midtone chroma, local contrast and edge-masked sharpening — applied to the genuine file only | V1 | candidate in `docs/reviews/exterior/` | Aspect ratio and dimensions unchanged; no new highlight clipping; scene elements identical | Before/after sheet plus luminance measurements: mean 0.217 → 0.368, median 0.192 → 0.350, shadow share 36.3% → 0.3% |
| V3 | Preserve the real scene and the original file | **4** | Platform engineering | No generative fill, no crop, no upscaling, no element added, moved or removed; original kept byte-identical at its current path | V2 | `public/images/people/church-premises.webp` (unchanged) | Visual comparison of every element — building, car, bin, people, sign, neighbour's house, light beam; byte-for-byte check that the original is untouched | `git status` shows no change to the asset; the sheet shows the same scene |
| V4 | Approval before anything is published | **2** | Head Pastor (Prophet) | Review the sheet and the candidate; approve, ask for a further pass, or decline | V2, V3 | this folder | — | Visual assessment by the reviewer **positive (21 Dec 2026)**; the Prophet's formal written approval is still required before any swap, and is the last open gate |
| V5 | Replace the live asset, with the original retained | **1** | Platform engineering | Two steps, in order: archive the original to `docs/reviews/exterior/church-premises-original.webp` and verify its SHA-256 (`88397eeb…`); then copy the candidate over the same public path and file name — no code change, because dimensions and the gallery registration do not change | V4 | `public/images/people/church-premises.webp`, this folder | Original archived and hash re-checked; candidate bytes match the approved file | Real mobile (390 px) and desktop screenshots of the rendered page after the swap, plus the archived original, attached to the implementation PR |
| V6 | Mobile, desktop and loading performance | **3** | Platform engineering | Verify the rendered cell at 169 px and 320 px; confirm `next/image` serves the right variant; keep the file small | V2 | `gallery-grid.tsx`, `next.config.ts` | Measured bytes per variant; no layout shift; LCP unchanged or better | Variant byte sizes and a Lighthouse/field comparison after V5 |
| V7 | Remove or archive the candidate if declined | **1** | Platform engineering | If the church prefers the original, keep this folder as the record and leave the site untouched | V4 | this folder | — | Decision noted; no asset change |

**Why V2 sits at "3 — implemented in source" and not higher:** a candidate exists and has
been measured, but it is not the website asset, so there is nothing in production to
verify. It cannot reach 4 or 5 until V4 approves it and V5 applies it.

**Approval path.** Prophet/Head Pastor reviews `docs/reviews/exterior/before-after-church-premises.jpg`
and `church-premises-enhanced-candidate.webp` → written yes on the PR → V5 swaps the file at
the same path → layout job and smoke test run → real phone screenshot attached. If declined,
the original stays and nothing else happens.

### Phase 2d — the Head Pastor's biography (B-series)

The Founder and Head Pastor, Prophet Robert Darko Frimpong, should have a public biography:
a respectful profile on About and, where the architecture supports it, a dedicated page.
The church has now supplied preliminary material for drafting — **none of it verified, none
of it approved** — and the working register lives in
[`docs/reviews/biography/SUPPLIED-FACTS.md`](reviews/biography/SUPPLIED-FACTS.md).

**The four states every biography fact must carry** (the core of this series):

| State | Meaning | On the public site? |
|---|---|---|
| S0 | Supplied for drafting, unchecked | No |
| S1 | Verified with the Head Pastor or the record that settles it | No |
| S2 | Approved by him, exact wording | No |
| S3 | Published, with the approving revision recorded | Yes |

The website renders S3 only. A correction is a new S2 approval that supersedes the old
one; published text is never silently edited. Testimony about his calling is first person,
attributed, and never presented as verified fact.

| ID | Requirement | Status | Owner | Required work | Depends on | Affected components | Tests | Acceptance evidence |
|---|---|---|---|---|---|---|---|---|
| B1 | Fact register and verification | **2** | Church office + Platform engineering | Lift each supplied fact from S0 to S1: confirm with the Head Pastor or the record named; leave blocked facts (Bible school name and dates, tertiary institution and programme, birth details if he declines them, building timeline) out of any draft | — (register exists) | `docs/reviews/biography/SUPPLIED-FACTS.md`, church office records | Every intended fact has an S1 note; blocked facts listed and absent from drafts | Register with S1 against each intended fact, signed by the church office |
| B2 | Biography content model and editor | **1** | Platform engineering | A structured biography — sections, order, draft/published state — not one text box; the existing About prose stays untouched | B1 | new tables, `/admin/biography`, `about/page.tsx` | Draft previews; nothing renders while unapproved; ordering persists | Sections created, reordered and previewed at 390 px and 1440 px |
| B3 | Revision history | **1** | Platform engineering | Snapshot every approved version with author, approver, timestamp and reason; expose the diff; allow restoring an earlier approved version | B2 | `biography_revisions`, `activity_log` | History is append-only; restore reproduces the earlier approved text exactly | Two revisions listed, one restored, both visible with approvers |
| B4 | Review and approval workflow | **1** | Platform engineering + Head Pastor | draft → submitted → approved → published; new permission `biography.approve` held by the Head Pastor's Super Admin account; an author cannot approve their own draft | B2, G1 | `rbac.ts`, admin UI, API | 401/403 matrix; publish blocked without approval; unpublish immediate | One real approval recorded by the Head Pastor on a real draft |
| B5 | Public profile on About | **2** | Platform engineering | Replace the "awaiting confirmation" panel with approved content when it exists; keep name, title and the approved portraits as they are | B4 | `src/app/(site)/about/page.tsx`, `src/lib/church.ts` | Only S3 renders; the empty-state panel survives when nothing is published | About page correct in production, with and without published content |
| B6 | Dedicated biography page | **1** | Platform engineering | `/about/pastor` with sections, anchors, portrait, share metadata; linked from About and the About menu; added to the sitemap | B5, S3 | new route, nav config, `sitemap.ts` | 200 and indexable when published; 404 or redirect when not; drafts excluded from the sitemap | Page live, linked, in the sitemap, previewed on a phone |
| B7 | Portrait and additional photographs | **3** | Church office + Platform engineering | Keep the approved portraits already in use; add a further photograph only with written authorisation, recorded as provenance | B5 | `src/lib/portraits.ts` (exists), media pipeline | No stock or generated likeness; provenance recorded per image | Any new image carries written authorisation |
| B8 | Proposed vision and mission statements | **2** | Head Pastor | Keep the proposed wording labelled PROPOSED and unreferenced by the site; on approval, reconcile it with the recorded aims already quoted rather than duplicating them | B4 | `src/lib/vision.ts`, `docs/reviews/biography/SUPPLIED-FACTS.md` §7 | The site cannot render the proposed text while it is unapproved | Written approval, then one source of truth for vision and mission |
| B9 | Testimony wording | **2** | Head Pastor | First person, attributed, no dates or witnesses implied, never used as marketing or stated as fact by the assistant | B1, AI4 | biography content, `src/lib/assistant/policy.ts` | Assistant refuses to assert it; wording approved verbatim | Approved wording recorded on the PR |
| B10 | Privacy and legal guardrails | **3** | Church office + Platform engineering | Enforce the never-publish list — former spouse, contested allegations, court and family matters, children and their schools, unverified qualifications and milestones — in the review checklist and in the content model | B1 | content model, review checklist | Line-by-line exclusion check recorded; no family or child detail in any build | Signed checklist against a real draft |
| B11 | Publication gate | **2** | Platform engineering | Nothing incomplete or unapproved is published; the About panel remains until then; unpublish takes effect immediately | B4 | About page, admin | Unapproved and incomplete drafts never render; unpublish verified | A biography published, then unpublished, both verified |
| B12 | Biography SEO and sharing | **1** | Platform engineering | Canonical, Open Graph and `Person`/`Organization` structured data; descriptive headings and anchors | B6, S3 | metadata, JSON-LD | Rich-results and social-preview check; headings are real headings | Validation screenshots and a working share card |

**Why B1 and B8 sit at 2 and B7 at 3:** a register and a proposed wording exist on paper,
and the approved portraits already render — but nothing biographical is verified, approved
or published, and no biography code exists yet.

### Phase 2f — online giving (GIV series)

The Giving page today publishes the church's two approved MTN Mobile Money accounts and
nothing else (`GIVING_ACCOUNTS` in `src/lib/church.ts`, rendered by
`src/app/(site)/giving/page.tsx`, with `giving_channels` available for administrator-entered
methods). There is no payment integration, no transaction record, no receipt, and no finance
area in the administration. The working paper is
[`docs/reviews/giving/payment-provider-evaluation.md`](reviews/giving/payment-provider-evaluation.md).

**Two boundaries that do not move:** the church owns the merchant account and approves the
settlement destination; and no receipt is ever described as tax-deductible without a written
confirmation from the church's advisers.

| ID | Requirement | Status | Owner | Required work | Depends on | Affected components | Tests | Acceptance evidence |
|---|---|---|---|---|---|---|---|---|
| GIV1 | Provider evaluation and decision | **2** | Church office + Platform engineering | Compare Paystack, Hubtel and Flutterwave against the ten hard requirements; get the nine open questions answered in writing; record the decision | X12 | `docs/reviews/giving/payment-provider-evaluation.md` | Sandbox matrix: success, pending, failure, timeout, duplicate webhook, refund, forged webhook | A signed decision note naming the provider and its answers |
| GIV2 | Church-owned merchant account and settlement | **1 / 6** | Head Pastor + Church office | Open the account in the church's registered name; approve the settlement destination in writing; never settle to a personal wallet | X13 | provider dashboard, no code | KYC and settlement confirmed by the provider | Provider confirmation that the account is the church's |
| GIV3 | Giving data model | **1** | Platform engineering | `donations` (own reference, donor details optional, category, amount, currency, method, status), `payment_events` (every webhook and verification, append-only), `receipts` (number, issued at, snapshot), `reconciliation` decisions; unique constraints that make repeats harmless | GIV1 | migration, new tables | Idempotency under duplicate callbacks; unique receipt numbering | A duplicate callback that changes nothing |
| GIV4 | Public giving flow | **1** | Platform engineering | Amount presets and custom amount, category, GHS display, method choice, review screen before confirmation, hosted checkout handoff, result page for success / pending / failed | GIV1, GIV3 | `/giving`, new components, provider adapter | Amount validation; currency display; abandoned checkout; mobile 390 px | The full journey on a phone, recorded |
| GIV5 | Server-side verification and webhooks | **1** | Platform engineering | Verify every transaction with the provider before marking it paid; verify webhook signatures; reject forged or replayed callbacks; never trust the return URL | GIV3 | webhook route, adapter | Forged signature rejected; redirect-only does not mark paid; replay is a no-op | Test-mode proofs for each case |
| GIV6 | Receipts | **1** | Platform engineering | Unique numbering; PDF generation; email delivery from the outbox; retrieve and resend by reference; snapshot of the fields at issue | GIV3, MSG5 | receipts, email templates, portal route | PDF content check; resend does not duplicate the payment; no tax language | A real receipt, emailed and downloadable |
| GIV7 | Direct MoMo and reconciliation | **2** | Church office + Platform engineering | Keep both published accounts; explain that a direct transfer needs reconciliation; acknowledgement is "pending verification", never a receipt; an administrator confirms against the statement with an audit record | GIV3 | `/giving`, `/admin/giving`, reconciliation table | No receipt for an unverified transfer; decision recorded with who and when | A direct transfer reconciled by an authorised administrator |
| GIV8 | Administration giving area | **1** | Platform engineering | `/admin/giving`: transactions with filters, statuses, references, receipts, resend, reconciliation queue, refunds and disputes, exports, audit view | GIV3, G1 | new admin area, exports | Permission matrix; export content check; no donor data in logs | A finance administrator working a real (small) donation |
| GIV9 | Permissions and donor privacy | **2** | Platform engineering | `finance.view` exists and is sensitive; add `giving.manage` and `giving.export`; giving private by default; no public donor list without a separate decision | G1 | `rbac.ts`, admin guards | 401/403 across every giving endpoint; anonymous cannot read a donation | Role matrix run in production |
| GIV10 | Production acceptance | **1** | Church office + Platform engineering | One small real donation end to end, its receipt, one refund, one reconciliation, one abandoned payment, then the evidence pack | GIV1–GIV9 | production, provider dashboard | The whole matrix, with provider references matched | Provider settlement line matched to OECI records; no test data left |

### Phase 3 — live video

| ID | Requirement | Status | Owner | Required work | Depends on | Affected components | Tests | Acceptance evidence |
|---|---|---|---|---|---|---|---|---|
| L1 | Stream records and configuration | **1** | Platform engineering | `live_streams` table: provider, external id or URL, title, description, scheduled start/end, poster asset, visibility, recording link | Provider decision (X2) | new table, `/admin/live` | URL validation; provider allow-list reuse | A real Sunday scheduled by the church office |
| L2 | Public Live section with truthful status | **1** | Platform engineering | `/live` plus navigation and homepage entry; states derived from schedule *and* provider, never from a stored "is live" flag alone | L1 | `/live`, nav, home | Status matrix: live, upcoming, off air, recording, unknown; clock skew | Status verified during a real broadcast and again off air |
| L3 | Playback and embedding | **1** | Platform engineering | Embed through the existing video allow-list; no arbitrary frames; mobile-first player | L1 | `src/lib/video.ts`, `/live` | Invalid URL, removed stream, blocked embed | Playback on a real phone |
| L4 | Fallback and error states | **1** | Platform engineering | Off-air poster, "starts at" message, recording link, retry, honest copy | L2 | `/live` | Forced provider failure | Screenshots of each state |
| L5 | Navigation and discovery | **1** | Platform engineering | Live in primary nav, homepage band, sitemap entry, structured data for broadcasts | L2 | nav config, `sitemap.ts`, JSON-LD | Link integrity tests | Production crawl shows `/live`, drafts excluded |

### Phase 4 — AI assistant

| ID | Requirement | Status | Owner | Required work | Depends on | Affected components | Tests | Acceptance evidence |
|---|---|---|---|---|---|---|---|---|
| AI1 | Real provider connection | **2 / 6** | Platform engineering + Head Pastor approval | Choose provider (free-tier Gemini Flash-Lite via the existing OpenAI-compatible path is proposed), store key server-side only, set model, verify a live response | Approval X1; key provisioning | `src/lib/assistant/provider.ts`, Vercel env | A real question answered end to end | Non-simulated answer in production with `configured:true` |
| AI2 | Administrator configuration screen | **1** | Platform engineering | `/admin/assistant`: provider, model, knowledge sources, availability test, last-check result, disable switch; never displays the key | AI1, G1 | admin area, settings | Role gates; key never rendered; disable stops traffic | Screenshot of configured state; API returns 503 when disabled |
| AI3 | Knowledge retrieval from published content | **2** | Platform engineering | Query published events, sermons, pages, service times, giving and help at request time; assemble context per question; respect drafts and permissions | AI1 | `src/lib/assistant/knowledge.ts`, `content.ts` | Draft events never quoted; cancelled events excluded; citations resolve | Questions matched against real published rows, with the row ids recorded |
| AI4 | Privacy and refusal boundaries | **4** | Platform engineering | Extend the existing policy: no member data, no private prayer, no admin-only content, no invented policy | AI3 | `src/lib/assistant/policy.ts` | Adversarial prompt suite; regex and semantic cases | 15 adversarial prompts refused with the recorded transcript |
| AI5 | Rate limits, timeouts, abuse protection, monitoring | **2** | Platform engineering | Per-IP and global buckets exist; add timeouts, provider error mapping, usage counters, an operator-visible health signal | AI1 | `src/lib/ratelimit.ts`, provider, `/admin/assistant` | Load test at the configured ceiling; timeout path | Metrics page; a deliberate outage handled gracefully |
| AI6 | Production verification | **1** | Platform engineering + Head Pastor | A written transcript of real questions against the live site, including one it must decline | AI1–AI5 | production | Read-only scripted checks in the smoke suite | Run id plus transcript attached to the PR |

### Phase 5 — search visibility for images and video

| ID | Requirement | Status | Owner | Required work | Depends on | Affected components | Tests | Acceptance evidence |
|---|---|---|---|---|---|---|---|---|
| S1 | Image SEO and sitemap | **2** | Platform engineering | Image sitemap entries for approved media, descriptive alt/caption fields surfaced in admin, responsive variants, stable descriptive URLs alongside the unguessable id | E1, A1 | `sitemap.ts`, media route, admin media fields | Sitemap validates; alt present on every public image | Google Search Console report (church-owned account) |
| S2 | Video watch pages and `VideoObject` | **2** | Platform engineering | Dedicated watch page per public sermon/broadcast with description, captions where available, and `VideoObject` JSON-LD | S3, L2 | `/sermons/[slug]`, `/media/**` | Rich Results test passes; captions referenced correctly | Validation screenshots; eligible URLs listed |
| S3 | Canonical, Open Graph and Twitter metadata per page | **2** | Platform engineering | Detail pages currently return title and description only; add canonical, OG and Twitter cards with real imagery | — | all `generateMetadata` | Snapshot tests per route; no duplicate canonicals | Share preview checked on a real event, sermon and page |
| S4 | Indexing hygiene | **4** | Platform engineering | Keep drafts, portal, admin and unapproved media out of the index; extend to promotions and live drafts | P2, L2 | middleware, robots, sitemap | Draft URL returns noindex; sitemap omits it | Production fetch of a draft URL |
| S5 | Honest measurement | **1 / 6** | Church office | Search Console and Bing verification, sitemap submission, a monthly indexability report; no ranking promises | S1–S4, church-owned accounts | none in code | Manual checklist | First coverage report |

### Phase 6 — members' portal, administration and governance

| ID | Requirement | Status | Owner | Required work | Depends on | Affected components | Tests | Acceptance evidence |
|---|---|---|---|---|---|---|---|---|
| F1 | Public FAQ | **1** | Church office content + Platform engineering | `/faq` built from approved Q&A (services, giving, visiting, academy), administrator-managed, searchable, linked from nav and help | Content approval X4 | new route, admin content type | Empty-state; no invented answers | Production page with approved content and a named approver |
| T1 | Testimony moderation | **1** | Head Pastor + Platform engineering | Pastoral policy first, then a moderation queue and publishing rules (consent, anonymity, no identifying detail) | Approval X5 | `testimonies`, `/admin/prayer`, public surface | Consent enforcement; unauthorised publication blocked | A testimony approved through the queue, or an explicit decision not to publish any |
| N1 | Notification delivery | **2** | Platform engineering | In-app notifications exist; add email and/or push only after a provider decision | X6 | `notifications`, new worker | Delivery failure handling; unsubscribe | A real member receiving a real notice |
| M1 | Portal completeness audit | **2** | Platform engineering | Verify every listed capability against the directive: profile, progress, results, certificates, leaderboard, events, announcements, prayer privacy; close the gaps found | — | `src/app/portal/**` | Checklist per capability | Written audit with a pass/fail per item |
| G1 | Permission model for new features | **1** | Platform engineering | Add `live.manage`, `promotions.manage`, `promotions.approve`, `assistant.manage`, `faq.manage`, `testimonies.approve`; assign to roles; Super Admin retains all | P1, L1, AI2 | `rbac.ts`, guards | Role matrix across every new endpoint | Matrix run against production with real accounts |
| G2 | Audit logging for new actions | **1** | Platform engineering | Log promotion approval, stream changes, assistant configuration, FAQ and testimony decisions — without recording confidential content | G1 | `activity_log`, `audit.ts` | Presence and absence tests | Log entries for each action, with no prayer or member text |
| G3 | Owner authority and recovery | **5** | — | Keep as is; re-verify after each phase | — | auth | Existing tests | Re-run of the MFA and recovery suite on the release commit |

### Phase 7 — mobile application

| ID | Requirement | Status | Owner | Required work | Depends on | Affected components | Tests | Acceptance evidence |
|---|---|---|---|---|---|---|---|---|
| APP1 | PWA versus store decision | **2** | Platform engineering | Audit the current PWA (manifest, service worker, offline behaviour, installability) and recommend wrapper versus native | — | `public/manifest.webmanifest`, `public/sw.js` | Lighthouse PWA audit; real install on Android and iOS | Written recommendation with measurements |
| APP2 | Push notification infrastructure | **1** | Platform engineering | Web push subscriptions, provider (no purchase for the standard protocol), consent, per-topic preferences | N1, APP1 | new tables, worker | Permission-denied path; delivery on a real device | A consented device receiving a real notice |
| APP3 | Android release | **1 / 6** | Church (account owner) + Platform engineering | Signing key, store listing, screenshots, privacy policy URL, internal then closed testing, production track | X7 approval, church-owned Play Console | app project | Real-device test matrix | Play Console review passed and the app publicly listed |
| APP4 | iOS release | **1 / 6** | Church (account owner) + Platform engineering | Apple Developer programme, certificates, TestFlight, review notes, privacy nutrition labels | X7 approval, church-owned Apple account | app project | TestFlight on real devices | App Store approval and public listing |
| APP5 | Store assets and documentation | **1** | Church office + Platform engineering | Icon and splash from the official logo, screenshots, descriptions, release notes, support URLs | APP1 | `docs/mobile/**` | Review against each store's checklist | Asset pack approved by the church |
| APP6 | Deep links and offline behaviour | **1** | Platform engineering | Universal/app links for events, sermons, live and academy; cached shell; graceful offline states | APP3, APP4 | app project, site headers | Link matrix; airplane-mode walk-through | Recorded device session |

### Phase 8 — tutorial and help (last)

| ID | Requirement | Status | Owner | Required work | Depends on | Affected components | Tests | Acceptance evidence |
|---|---|---|---|---|---|---|---|---|
| H1 | Re-record plan | **2** | Platform engineering + narrator | Chapter-by-chapter script matching the finished product, keeping the existing narrator and valid material | P1, L1, AI1, S1 | `docs/reviews/tutorial-revision-plan.md` | Script review against the live UI | Approved script |
| H2 | Re-record and produce | **1** | Media team | Record the real interface: live centre, events versus announcements, promotions, assistant, portal, admin, mobile | H1, Phases 2–6 | `public/media/**` | Frame-by-frame fact check | Final video, captions, chapters, thumbnail |
| H3 | Help Centre and guides | **2** | Platform engineering | Update help articles, `docs/ADMIN-GUIDE.md` and `docs/PUBLISHING-AN-EVENT.md` to match the product | H2 | `src/lib/help.ts`, `docs/**` | Link integrity; instruction walk-through | Every instruction executed on production without deviation |

### Phase 9 — final quality and production audit

| ID | Requirement | Status | Owner | Required work | Depends on | Affected components | Tests | Acceptance evidence |
|---|---|---|---|---|---|---|---|---|
| Q1 | Functional, security, accessibility, performance audit | **1** | Platform engineering | Full pass: role matrix, upload gates, WCAG 2.2 AA (keyboard, contrast, focus, targets ≥ 44 px), Core Web Vitals on 4G mobile | all phases | whole app | Recorded audit checklist | Report with per-item pass/fail and measurements |
| Q2 | Content genuineness audit | **1** | Church office + Head Pastor | Every published item traced to a supplied fact; zero test events, streams, promotions or testimonials; consent records for photographs | all content phases | production data | Database queries plus a page-by-page read | Signed content register |
| Q3 | Deployment health and rollback rehearsal | **1** | Platform engineering | Smoke plus upload proof on the release commit, a restore drill from backup, and a rehearsed rollback | Q1 | CI, Supabase, Vercel | Documented drill | Run ids and a dated drill record |

### Cross-cutting

| ID | Requirement | Status | Owner | Notes |
|---|---|---|---|---|
| X1 | Product and provider approvals | **2** | Head Pastor | See §5. Nothing is purchased, configured or submitted without a written yes. |
| X2 | Data protection and backups before each migration | **4** | Platform engineering | Daily provider backups plus an encrypted dump before every schema change; quarterly restore drill (`docs/OPERATIONS.md`). |
| X3 | Secrets hygiene | **5** | Platform engineering | Only `.env.example` is tracked; keys server-side; scans run in review; no credential in documentation. |
| X4 | No fabricated content | **5** | Church office | Standing rule: nothing invented, including biographies, doctrine, events, media or testimonials. |
| X5 | Evidence discipline | **5** | Platform engineering | Source, local tests and production verification are recorded separately, as in §1 and the phase reviews. |

---

## 4. Requirement-to-phase map

| Phase | Requirement IDs |
|---|---|
| 1 (this PR) | Documentation, register, architecture and risk assessment |
| 1b | MSG1–MSG10 — contact-message reliability: a live defect, fixed before new features |
| 2 | E1, E3, E4, E5, A1, A2, A3, A4, P1–P5, G1 (partial); V-series runs beside it, gated on V4 |
| 2d | B1–B12 — the Head Pastor's biography, parallel to 2a–2c and gated on B4; must finish before Phase 8 |
| 2f | GIV1–GIV10 — online giving, gated on X12 (provider) and X13 (merchant account) |
| 3 | L1–L5 |
| 4 | AI1–AI6 |
| 5 | S1–S5 |
| 6 | F1, T1, N1, M1, G1 (rest), G2, G3 |
| 7 | APP1–APP6 |
| 8 | H1–H3 |
| 9 | Q1–Q3 |

Order is deliberate. **Message delivery comes first (1b) because it is not a feature but a
fault**: people have already written to the church and been ignored, and no new feature should
be built on top of that. Then publishing systems, which generate the content the live section,
the assistant and the search work all depend on; giving after promotions, because it needs the
media pipeline, an approved merchant account and a finance permission model that already
exists; the assistant before media SEO (so its citations point at pages that exist); the
biography once its facts are verified and approved (so the assistant can answer about the
Pastor from approved text); the tutorial
last (so it cannot
document a product that has not shipped).

---

### Everything the directive asks for, and where it lives

A preservation check, so no requirement is dropped when the register grows:

| Directive subject | Tracked as |
|---|---|
| Live video and streaming — Live section, LIVE NOW / UPCOMING / OFF AIR / WATCH RECORDING, administrator-managed streams, playback | L1–L5 |
| Working AI assistant — real provider, secure configuration, grounded answers, honest unknowns, no private data | AI1–AI6 |
| Separate publishing systems — events distinct from announcements, announcements reference events without duplicating them | E1–E5, A1–A4, E2 |
| Media and Promotions Manager — banners, posters, placements, scheduling, approval, responsive previews, distinct from events and announcements | P1–P5, G1 |
| Search visibility — image and video SEO, metadata and filenames, sitemaps, public video pages, captions, social previews, structured data, licensed media only | S1–S5 |
| Mobile applications — Android and iOS, store preparation, free downloads, church-controlled accounts, signing and release | APP1–APP6, X7 |
| Members' portal and administration — academy, quizzes, results, achievements, certificates, registration, notifications, prayer privacy, permissions, reports, audit, recovery | M1, G1–G3, N1, T1 |
| Help Centre and tutorial — keep the current tutorial until the platform is finished, then re-record and update captions, chapters, poster and guides | H1–H3 |
| Church exterior photograph — genuine photograph enhanced, original kept, nothing replaced before approval, real mobile and desktop screenshots after the swap | V1–V7 |
| **Online giving** — one-time giving, categories, custom amount, GHS, Mobile Money and cards, review screen, secure checkout, references, success/pending/failed, receipts by email, reconciliation of direct MoMo, finance dashboard | **GIV1–GIV10** |
| **Contact messages and administrator inbox** — audit of the live failure, reliable storage, inbox with workflow, email delivery with retries, acknowledgement, privacy, production proof | **MSG1–MSG10** |
| **Head Pastor's biography** — official profile and dedicated page, proposed vision and mission, privacy, approval, revision history | **B1–B12** |

## 5. Open decisions, with proposed directions awaiting confirmation

The last column records **recommendations made during the project discussion of 21 December
2026**. They are *proposed directions* that shape the plan while waiting for the confirmation
each one needs — from the Head Pastor, the church office, finance, or a provider's written
terms. **They are not formal approvals, and nothing here is attributed to the Head Pastor
unless he has confirmed it personally.** A proposal is not permission: no account is opened, no
paid billing enabled, no service purchased, no credential configured and no settlement detail
changed on the strength of one.

Two proposals are narrower than they may look. **Paystack is the preferred candidate for
evaluation**, not an approved or activated provider, and the **receipt wording is proposed**,
with retention still requiring finance and adviser approval.

| # | Open decision | Why it blocks | Default if you say nothing | Proposed direction, 21 Dec 2026 — awaiting confirmation |
|---|---|---|---|---|
| X1 | **AI provider** — free-tier Gemini Flash-Lite through the existing OpenAI-compatible client, or something else | No key, no assistant. Phase 4 stops | Nothing configured; assistant stays honestly off | **Proposed, gated.** Gemini Flash-Lite on the currently supported model version. Real API access and free-tier eligibility must be **tested** before implementation; no paid billing without approval. |
| X2 | **Live streaming source** — the church's existing YouTube channel, or a paid host such as Mux/Vimeo | Determines L1's provider field and embedding | YouTube Live assumed; no purchase | **Proposed, gated.** The official OECI YouTube channel, **conditional on confirmed church ownership and access**. No paid streaming host for now. |
| X3 | **Media storage** — today image and video bytes live in PostgreSQL (`media_assets.bytes`); at 40 MB per video this does not scale | A decision on Supabase Storage (or a host) affects P1, L1, S1 | Continue as is, with a size ceiling, until the decision | **Proposed.** Plan object storage before expanding large video and promotional-media uploads; evaluate existing infrastructure and cost before choosing a provider. |
| X4 | **FAQ and testimony content** — who writes and approves it | F1 and T1 cannot invent answers | Both remain unbuilt until approved | **Proposed.** The church office may prepare factual FAQs and the Head Pastor approves them. Testimonies are submitted by their authors and reviewed. |
| X5 | **Testimony policy** — publish approved testimonies, or keep them private to pastoral care | Determines whether T1 builds a public surface at all | Nothing public | **Proposed.** Public only with explicit consent and pastoral approval; otherwise private. |
| X6 | **Notification channels** — email, web push, or both; which provider | N1 and APP2 need a channel decision | In-app only | **Proposed.** In-app and email initially; web push considered with the mobile app. Email depends on X15. |
| X7 | **Mobile accounts and fees** — Play Console (one-off) and Apple Developer (annual) must be church-owned; no purchase without your approval | APP3 and APP4 are blocked | Documentation and assets only; no submission | **Proposed.** All store accounts belong to the church and are managed by an authorised adult representative. No purchases without approval. |
| X8 | **Search Console / Bing ownership** — church-owned verification | S5 is measurement, not code | Unverified; no ranking claims made | **Proposed.** Google Search Console and Bing Webmaster accounts church-controlled. |
| X9 | **Biography verification** — who confirms the missing details (Bible school name and dates, tertiary institution and programme, current study, building timeline), and by when | B1 cannot reach S1 without it; nothing can be drafted | Nothing drafted from the unconfirmed facts | **Proposed.** Prophet Robert confirms his biography; the church office assists with factual verification. |
| X10 | **What he wants public** — birth date, school grades, family background, the demolished building, naming his spiritual father | A respectful biography may carry less than the register | The register's minimum is used; nothing extra published | **Proposed.** Only personal information he explicitly approves may be published. |
| X11 | **Legal review** — whether any contested material is contemplated at all | Anything contested needs legal review before it is written | No contested material published | **Proposed.** No contested marital or legal material in the public biography. |
| X12 | **Payment provider** — Paystack, Hubtel or Flutterwave, chosen on the written answers to the nine questions in the evaluation paper | No account, no checkout, no money. GIV1–GIV10 stop | Nothing integrated; the two MoMo accounts remain the only way to give | **Proposed, gated.** Paystack as the **preferred candidate for evaluation** — not an approved or activated provider — subject to written confirmation of church eligibility, fees, settlement, refunds and disputes. **No account to be created at this stage.** |
| X13 | **Merchant account and settlement destination** — the account must be in the church's registered name, and the church must approve where money lands | Settlement to a personal wallet would be a governance failure, not a convenience | No live payments | **Proposed, blocked.** Settlement to an approved church-controlled account in the church's registered name. The merchant account and settlement destination **still require written confirmation** from the church. |
| X14 | **Giving categories** — general offering, tithe, missions, building fund, special programmes, or a shorter list | Categories appear on receipts and in reports | Only "General offering" until approved | **Proposed.** General Giving initially; other categories await pastoral and finance approval. |
| X15 | **Email provider and sending domain** — a provider and a church-controlled domain with SPF, DKIM and DMARC; the recipient stays the church Gmail until changed | MSG4 needs it; without it notifications stay unsent | Messages saved and visible in the inbox, no email | **Open.** The email provider and the sending domain **remain open** — nothing has been chosen. Phase 1b sends nothing until the church approves both. |
| X16 | **Notification recipients and routing** — which address or addresses hear about which category, and who handles pastoral-category messages | Determines MSG6 and protects privacy | Only the church office address, general categories only | **Proposed.** General enquiries to the official church office; finance notifications to authorised finance staff; confidential pastoral information under restricted routing. |
| X17 | **Receipt wording, numbering and retention** — including an explicit statement that no tax claim is made unless the church's advisers confirm one | GIV6 cannot issue a receipt without it | No receipts issued | **Proposed, partly open.** The receipt wording is **proposed**: OECI wording, unique numbering, no tax-deductibility claims. Retention requires finance and adviser approval. |
| X18 | **International giving** — whether cards from outside Ghana are enabled at launch, and in which currency | Affects GIV4 and the provider configuration | Ghana only (GHS) at launch | **Proposed.** Ghanaian payments in GHS only at launch. |

---

## 6. How completion is judged

For every row in §3, a status may rise only when the matching evidence exists:

* **3 → 4** — automated tests exist and pass, and the type check and production build are clean.
* **4 → 5** — a read-only production check, a real content item or a recorded device session proves it on the live site, with a run id, screenshot or transcript.
* **Blocked** — the external decision is named, and the row says what would unblock it.

No row is marked complete because a page exists, a build is green or a screenshot looks
right. No test event, fake stream, demonstration promotion or invented testimony is ever
published as OECI content.

---

*Companion document: [`PHASE-1-ARCHITECTURE-AND-RISK.md`](PHASE-1-ARCHITECTURE-AND-RISK.md).*
