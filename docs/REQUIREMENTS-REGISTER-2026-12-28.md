# OECI — Authoritative Requirements Register & Consolidated Implementation Plan

_Date: 2026-12-28 · Main tracking branch: `arena/1aca5278-overcomersembassychurchinterna` (PR #37) · based on `arena/db6a8615-overcomersembassychurchinterna` @ `b26f57c0`_
_This register was authored on `arena/9b9632cd-overcomersembassychurchinterna` (`35573a2`, `544c334`) and is now carried on the implementing branch, where it was reconciled with the branding implementation actually shipped. Current REQ-3/REQ-6 implementation update: `arena/2cf97ea1-overcomersembassychurchinterna` (PR #40), 2026-12-28._
_Supersedes: `docs/MASTER-REQUIREMENTS-TRACKER.md` as the single source of truth for status (its factual baseline is preserved and reconciled here, not discarded)._

## 0. Status vocabulary (used consistently in this register)

| Status | Meaning |
| --- | --- |
| **Live** | Implemented, verified by automated tests and/or evidence, and functioning in the deployed production build (or, where noted, the PR #22 branch awaiting deployment). |
| **Verified locally** | Implemented and passing automated tests on the current branch; not yet redeployed to production. |
| **Partial** | A meaningful subset is implemented; the requirement is not yet complete. |
| **Absent** | No implementation exists in the repository. |
| **Blocked (external)** | Implementation is code-complete or stubbed but cannot become fully functional without an external provider credential, account, or approval that the church must supply. No cost is incurred by the project. |

---

## 1. PR #36 integration — confirmed

**PR #36 was successfully integrated into PR #22's source branch.**

- PR #36 (`53ac16e948650dc954a8b40e6b62569b4c055aa5`, "Harden migration 014: close function execution and creator-role default privileges") was **MERGED** via `gh pr merge 36 --merge` at 2026-12-28T18:21:33Z.
- Merge commit: **`b26f57c093e3579d04743607d7c40aaa327c5f5c`** into `arena/db6a8615-overcomersembassychurchinterna` (the PR #22 source branch).
- Verified: `53ac16e` is an ancestor of the PR #22 source branch; PR #22 remains OPEN against `main`, head advanced `ccf4257..b26f57c`.
- Checks at merge time: 19 passed, 1 skipped, 0 failed.
- **No merge into `main`, no deployment, no production migration, no production secret change.** All standing boundaries respected.

### 1.1 PART 4 public-language reconciliation — merged into the implementing branch

- The PART 4 remediation (`35573a2`) from `arena/9b9632cd-overcomersembassychurchinterna` is **merged into `arena/1aca5278-overcomersembassychurchinterna`** (PR #37) rather than being re-implemented in parallel.
- Seven overlapping files conflicted and were resolved by hand, per page, not by taking one side wholesale:
  - `src/lib/help.ts`, `src/components/site/branch-map.tsx`, `src/app/portal/events/page.tsx` — **PART 4 wording adopted** (member-portal "Not supplied" → "To be announced" ×2; map aria/SVG label "GPS COORDINATES NOT SUPPLIED" → "CHURCH LOCATIONS"; `ifStuck` reworded).
  - `src/app/(site)/events/[slug]/page.tsx` — **hybrid**: PART 4 keeps the venue row visible with "To be announced" (stable layout, honest value); the separate "Programme details" notice was dropped because the row already carries the honest fallback.
  - `src/app/(site)/services/page.tsx`, `src/app/(site)/sermons/page.tsx`, `src/app/(site)/sermons/[slug]/page.tsx` — **implementation kept**: unconfirmed rows and "awaiting" panels are not rendered at all (a published page must read as finished), with PART 4's useful micro-copy blended in where it improved a real next step.
  - `src/lib/church.ts` — PART 4's public-voice rewrites adopted for every notice except `logo`, whose text now records that the mark is vector and icon generation is automated.
- `src/components/ui/index.tsx` auto-merged and carries both changes: PART 4's gold "To be announced" chip + "Announced as soon as it is confirmed" line, and this branch's `EmptyState` with the standalone mark.
- Post-merge verification: `tsc --noEmit` clean, **886/886 tests pass**, `next build` succeeds, 20 public routes and the banned-phrase scan re-run clean, `ALL PAGES CLEAN` on the static accessibility audit.
- One further public-content defect was found while re-reading the merged pages and fixed the same session: the seeder's `day_of_week` convention published the Wednesday midweek service as "Tuesday" (see REQ-15).

---

## 2. Authoritative requirements register

The 19 numbered requirements below are the user's explicit additional requirements. Each is reconciled against the actual repository. Section 3 lists the pre-existing tracker requirements that remain active (requirement 19: "all additional existing requirements and previously recorded OECI decisions").

### REQ-1 — Real payment checkout (Mobile Money + cards), secure verification, receipts, finance reconciliation
- **Acceptance criteria:** Donors can pay via the two approved MTN Mobile Money accounts and via an approved card/hosted-checkout provider; every payment is verified through a signed webhook (no hand-entered provider records); donors receive a receipt; finance records reconcile against provider records; no card data is stored on the platform.
- **Evidence in repo:** `src/lib/ops/finance.ts` implements the finance record model, signed-webhook verification path, receipt logic and reconciliation scaffolding. `providerStatus()` returns `liveCheckoutEnabled: false` — the provider adapter is a **stub with no credentials** (lines ~216–245). The giving page `src/app/(site)/giving/page.tsx` publishes the two approved MTN MoMo accounts with registered names and a safety notice. No live checkout provider is wired.
- **Status:** **Blocked (external)** — MoMo account display is Live; the card/hosted-checkout provider, merchant account, and signing secret are not configured.
- **Remains to make fully functional:** Church-supplied payment-provider merchant account + API key/signing secret; wire the provider adapter to the real signed-webhook endpoint; enable `liveCheckoutEnabled` only after the church approves; receipt delivery wiring; production reconciliation job.
- **Verification:** Automated — provider adapter unit tests with a locally generated secret (already present); signed-webhook integration test. Real-world — a sandbox/test-mode provider transaction end-to-end, receipt issued, reconciliation matches.
- **Cost / credentials:** Payment-provider merchant account and API key (church-owned; no project cost).

### REQ-2 — Google OAuth sign-in, secure account linking, password recovery
- **Acceptance criteria:** Visitors can sign in with Google; accounts can be securely linked; password recovery works.
- **Evidence in repo:** Auth exists at `src/lib/auth/` (`actions.ts`, `guards.ts`, `session.ts`). Email/password auth, MFA and recovery codes are Live (tracker AUTH-1). **Google/OAuth is NOT wired** — grep confirms no `google`/`oauth` import in `src/lib/auth` or `(auth)`.
- **Status:** **Absent / Blocked (external)** — OAuth adapter absent; Google OAuth client ID/secret not configured.
- **Remains:** OAuth adapter implementation; Google OAuth client credentials; account-linking flow; ensure recovery-code and MFA flows remain intact when OAuth is added.
- **Verification:** Automated — OAuth adapter unit tests (mocked token exchange). Real-world — a sandbox Google OAuth sign-in, link/unlink, and recovery flow.
- **Cost / credentials:** Google OAuth client ID + secret (free; church-owned Google account).

### REQ-3 — Animated audio-reactive visualiser on every audio player
- **Acceptance criteria:** Every audio player shows a real, audio-reactive visualiser that animates during playback, pauses correctly when playback stops/seeks, and respects `prefers-reduced-motion`.
- **Evidence in repo:** `src/components/audio/audio-player.tsx` is the shared player for the public audio/sermon surfaces and admin previews. It uses `createAnalyserGraph` from `src/components/audio/visualiser.ts` to connect a real Web Audio `MediaElementAudioSourceNode` → `AnalyserNode` → destination. Playback, pause, ended and seek states drive the canvas; `AudioPlayerForUrl` covers legacy URL-only and admin preview recordings. Reduced-motion users receive a static spectrum with no animation loop, and the canvas remains decorative to assistive technology.
- **Status:** **Verified locally** — the analyser engine and shared-player integration are implemented. Chromium checks passed for playback, pause, seek, mobile layout and reduced motion on the tested public and admin surfaces; this is not a production deployment claim.
- **Remains:** production deployment and real-device visual sign-off; no code-side visualiser gap remains.
- **Verification:** Automated — `src/components/audio/visualiser.test.ts` (6/6) covers spectrum conversion, graph connection and animation gating; browser harnesses covered every tested player surface with no page errors. Real-world — human visual/device sign-off remains.
- **Cost / credentials:** None.

### REQ-4 — Professional standalone OECI logo symbol (search/tabs/app icons)
- **Acceptance criteria:** A professional standalone square logo symbol for search results, browser tabs and app icons — **NOT a rectangular picture of the logo** — kept separate from the full website logo lockup and from social-sharing (OG) artwork.
- **Evidence in repo:** `scripts/build-brand-assets.mjs` generates the whole set byte-deterministically (`npm run brand`) from one geometry block, so no asset is hand-edited. The symbol is the crescent "O" as two flat arcs (`M59.489 87.513A8 25.5 0 1 1 59.489 37.287` / `M60.511 32.487A8 25.5 0 1 1 60.511 82.713`, `stroke-width 10.2`, round caps, ink box **31.2 × 67.2**, aspect 0.464 against the official 0.475). Outputs, all transparent with no tile and no frame:
  - `public/brand/oeci-symbol.svg` (flat gold `#A9833C`), `oeci-symbol-mono.svg` (single ink `#070B16`), `oeci-mark.svg`, `oeci-logo.svg`, `oeci-logo.png`
  - `public/icons/icon-192.png`, `icon-512.png`, `favicon-32/48/96.png`, `logo-mark.svg`
  - `public/icons/apple-touch-icon.png` (gold-soft on `#070B16`, r36) and `maskable-512.png` (gold on `#070B16`, mark at 0.64 for safe-zone padding) — the only two assets that carry a background, because the platform crops them
  - `public/favicon.ico` (3 PNG entries: 16/32/48)
- **Three-asset rule enforced:** (1) standalone symbol = icons/favicons/PWA/manifest; (2) `LogoMark`/`LogoLockup` for in-site use, brand gold `#C8A45C`; (3) `public/og-image.jpg` 1200×630 landscape social artwork — never substituted for an icon, and never used as a page logo.
- **Wiring:** `src/components/brand/logo.tsx` (`MARK_VIEWBOX "44.4 26.4 31.2 67.2"`, `MARK_ASPECT`), `src/lib/assets.ts` (`OFFICIAL_MARK`, `OFFICIAL_LOCKUP`, `ORGANISATION_LOGO`), `src/app/layout.tsx` metadata icons, `public/manifest.webmanifest`, `src/lib/structured-data.ts` (`logo` → `/icons/oeci-logo-512.png`), `public/sw.js` cache (`oeci-v5`).
- **Status:** **Live (Verified locally)** — symbol, icon set, metadata and structured data complete; icongen path (`scripts/build-icons.mjs`) retired in favour of `npm run brand`.
- **Evidence sheet:** `docs/brand/verification.png` (1160×1226) renders the symbol on light and dark, true-size favicons on white and on `#070B16`, 16 px at 6× nearest-neighbour, launcher/maskable icons, the lockup, and the social card; embedded in `docs/BRAND-ASSETS.md` and cross-referenced from `docs/ASSETS.md`.
- **Remains:** human visual sign-off in a real browser tab, search result and install prompt (no browser in this environment — rasterised evidence only). Church-side original artwork (SVG/EPS/AI or 1200px+ raster) would let the reconstructed vector be checked against its source; it is **not** blocking.
- **Verification:** Automated — `npm test` covers asset existence/size/metadata references and mark geometry; `npm run brand` is reproducible (identical md5 on repeat runs). Real-world — asset sheet inspection.
- **Cost / credentials:** None.

### REQ-5 — Professional sermon/audio/video/livestream/media-library experiences
- **Acceptance criteria:** Sermons, audio, video and livestream pages are professional, cohesive experiences; the media library is complete and polished.
- **Evidence in repo:** `src/app/(site)/sermons`, `/audio`, `/live`, sermon detail `[slug]` and the shared `src/components/audio/audio-player.tsx` exist. Chunked, type-sniffed media upload is implemented. Video embed resolution is in `src/lib/video.ts`. The audio-reactive visualiser is delivered under REQ-3; the separate livestream channel gap remains recorded here rather than being hidden by that delivery.
- **Status:** **Partial** — sermon/audio/video library surfaces and the shared analyser player are verified locally; the livestream channel remains a gap.
- **Remains:** Livestream channel/page and production deployment; media-library polish and empty-state professionalism (PART 4) remain applied.
- **Verification:** Automated — page/component tests and the REQ-3 browser checks. Real-world — visual, playback and livestream sign-off (human step).
- **Cost / credentials:** Livestream platform (external; see §5).

### REQ-6 — Media and Promotions Manager, campaign scheduling, placements, publishing approvals
- **Acceptance criteria:** An admin Media & Promotions Manager supports campaign scheduling, placement management and publishing approval workflows.
- **Evidence in repo:** `src/app/admin/promotions/page.tsx`, `src/components/admin/promotion-forms.tsx`, `src/lib/actions/admin-promotions.ts` and `src/lib/promotions/` implement campaign drafting/submission, Africa/Accra schedule input, fixed placement slots, overlap checks, Super Admin approval/rejection and archive controls. Migration `020_media_promotions` adds the campaign/placement tables with RLS. `src/components/site/promotion-placements.tsx` renders only approved, unarchived campaigns inside their active schedule. `src/app/media/[id]/[name]/route.ts` keeps unapproved/scheduled artwork and unpublished audio private, checks every private link type, keeps owned unlinked uploads behind a media-manager preview, and prevents public caching of private previews.
- **Status:** **Verified locally** — the Manager, scheduling, placements, approval-gated publishing and artwork privacy are implemented and exercised against disposable PostgreSQL and Chromium fixtures. Migration 020 and the feature are not applied or deployed in production.
- **Remains:** production migration/release approval and deployment; human admin workflow sign-off. No external credential or paid service is required.
- **Verification:** Automated — promotion store/action/model tests, media-route authorization tests and the 64-check disposable staging rehearsal; browser checks covered campaign/artwork/approval/archive/mobile and scheduled public placements. Real-world — human admin sign-off remains.
- **Cost / credentials:** None.

### REQ-7 — Complete membership, visitor, attendance, ministry, department, finance, church administration
- **Acceptance criteria:** Full admin coverage of membership, visitors, attendance, ministries, departments, finance and general church administration.
- **Evidence in repo:** `src/app/admin/` has academy, activity, administrators, announcements, approvals, attendance, audio, branches, content, events, faq, giving, live, members, messages, pastor, prayer, recognition, reports, results, security, settings. `src/lib/ops/` has attendance, visitors, live, faq, testimonies, finance. Membership/visitor/attendance/finance admin is broadly Live. **Department admin CRUD is recorded as not implemented** (tracker).
- **Status:** **Partial** — most admin surfaces Live; department admin CRUD is the gap.
- **Remains:** Department admin CRUD; close any remaining gaps in ministry/department administration.
- **Verification:** Automated — admin action tests, RBAC permission checks. Real-world — admin walkthrough.
- **Cost / credentials:** None.

### REQ-8 — Offline attendance recording + reliable sync on reconnection
- **Acceptance criteria:** Attendance can be recorded offline; records sync reliably when connectivity returns, with no loss or duplication.
- **Evidence in repo:** `src/lib/attendance/offline-queue.ts` + `offline-sync.ts` with tests (`offline-queue.test.ts`, `offline-sync.test.ts`). Recorded **Live** in the tracker.
- **Status:** **Live (Verified locally)** — offline queue and sync implemented and tested.
- **Remains:** None material; production redeploy of PR #22 to make it live in production.
- **Verification:** Automated — offline-queue/sync tests (present). Real-world — device-offline then reconnect scenario.
- **Cost / credentials:** None.

### REQ-9 — Full notifications centre, preferences, delivery queues, email and SMS
- **Acceptance criteria:** A notifications centre with user preferences, delivery queues, and email + SMS delivery.
- **Evidence in repo:** `src/app/portal/notifications/page.tsx` (centre, list, mark-read). `src/lib/messages/` has `store.ts` (delivery pipeline), `email.ts` (email transport — **not configured, nothing sent today**, decision X15 open), `routing.ts`, `resilience.ts`, `spam.ts`, `types.ts`. SMS gateway is **not implemented** (tracker).
- **Status:** **Partial / Blocked (external)** — centre and queue scaffolding Live; email transport requires an approved provider/sending domain; SMS gateway absent.
- **Remains:** Email provider + sending domain (church decision X15); SMS gateway adapter; user preference controls.
- **Verification:** Automated — message store/routing tests (present). Real-world — a delivered email/SMS in a test environment.
- **Cost / credentials:** Email provider (free-tier available); SMS gateway (cost; church-owned account).

### REQ-10 — Public OECI Church Assistant grounded strictly in approved church info
- **Acceptance criteria:** A public church assistant that answers strictly from approved church information; the most suitable free/low-cost provider is investigated and used.
- **Evidence in repo:** `src/lib/assistant/` — `policy.ts`, `knowledge.ts` (approved facts + an explicit "NOT SUPPLIED — say this rather than inventing" list), `provider.ts` (modular adapter supporting `openai`/`anthropic`, `providerStatus()` reports `configured: false` when no key is present), `feature.ts`. Assistant shell is Live; **AI provider key is Blocked (AI-2)** (tracker).
- **Status:** **Blocked (external)** — assistant shell, grounding policy and provider adapter implemented; no provider key configured.
- **Remains:** Church-supplied free/low-cost AI provider key (e.g. a free-tier OpenAI/Anthropic/Ollama endpoint); wire `providerStatus` to live; keep the grounding/no-invention policy enforced.
- **Verification:** Automated — `assistant.test.ts`, `provider.test.ts`, `knowledge.ts` grounding tests (present). Real-world — assistant Q&A over approved facts only.
- **Cost / credentials:** AI provider API key (free tier available; church-owned).

### REQ-11 — Academy, member learning, AI quiz generation with admin review/approval before publication
- **Acceptance criteria:** The Academy supports member learning; AI generates quizzes; quizzes require admin review/approval before they are published to members.
- **Evidence in repo:** `src/app/admin/academy/` (page, quizzes, teachings). `src/lib/academy/` — `actions.ts`, `quiz-generation.ts` (+ test), `marking.ts` (+ test), `best-scores.ts` (+ test). Academy, leaderboard, results Live. AI quiz generation with admin approval gate is implemented.
- **Status:** **Live (Verified locally)** — quiz generation, marking, approval gating and best-scores implemented and tested.
- **Remains:** None material; depends on REQ-10's provider key for live AI generation.
- **Verification:** Automated — `quiz-generation.test.ts`, `marking.test.ts`, `best-scores.test.ts` (present). Real-world — admin generate → review → publish flow.
- **Cost / credentials:** AI provider key (shared with REQ-10).

### REQ-12 — Pastor biography and leadership administration with Head Pastor approval controls
- **Acceptance criteria:** Pastor biography and leadership administration exist, with the established Head Pastor approval controls.
- **Evidence in repo:** `src/app/admin/pastor/` (`page.tsx`, `[key]`), `src/lib/pastor/` (`source.ts`, `store.ts`, `state.ts`, `public-page.ts`, `source-note.ts` + tests). Head Pastor name/title/portraits Live. Biography workflow and Head Pastor approval controls recorded in tracker §11.
- **Status:** **Live (Verified locally)** — pastor administration and approval controls implemented and tested.
- **Remains:** None material; full approved biography text still awaits church supply (see CONTENT-CHECKLIST), but the workflow and controls are complete.
- **Verification:** Automated — `pastor.test.ts`, `public-page.test.ts` (present). Real-world — admin biography edit + Head Pastor approval flow.
- **Cost / credentials:** None.

### REQ-13 — Programmes, events, calendars, event registration, media publishing and approval workflows
- **Acceptance criteria:** Programmes, events, calendars, event registration, and media publishing/approval workflows all function.
- **Evidence in repo:** Programme/event publishing Live. `src/app/(site)/events/[slug]` + `registerForEvent` in `src/lib/actions/public.ts` (event registration with capacity checks). `src/components/site/programme-calendar.tsx`, `programme-strip.tsx`, `programme-countdown.tsx`. Admin approvals Live. Media publishing approval workflows exist.
- **Status:** **Live (Verified locally)** — programmes, events, calendars, registration and approval workflows implemented and tested.
- **Remains:** None material.
- **Verification:** Automated — programme/event/registration tests (present). Real-world — registration end-to-end.
- **Cost / credentials:** None.

### REQ-14 — Testimonies, private prayer requests, contact inbox, visitor follow-up
- **Acceptance criteria:** Testimonies, private prayer requests, a contact inbox, and visitor follow-up all function.
- **Evidence in repo:** `src/app/admin/testimonies/page.tsx`, `src/app/admin/prayer/page.tsx`, `src/app/admin/messages/` (inbox + `[id]`), `src/lib/ops/visitors.ts` (visitor follow-up), `src/lib/messages/` (inbox + email adapter). Contact + prayer intake Live (tracker). Testimonies admin exists.
- **Status:** **Live (Verified locally)** — testimonies, prayer, contact inbox and visitor follow-up implemented.
- **Remains:** Email delivery of contact notifications gated on REQ-9's email provider.
- **Verification:** Automated — message/visitor/prayer tests (present). Real-world — inbox triage + follow-up walkthrough.
- **Cost / credentials:** Email provider (shared with REQ-9).

### REQ-15 — Branch management, service schedules, international timezone support, multi-language readiness
- **Acceptance criteria:** Branch management, service schedules, international timezone support, and multi-language readiness.
- **Evidence in repo:** `src/app/admin/branches/` (branch management). Service schedules in `src/lib/church.ts` (`WEEKLY_SERVICES`, Africa/Accra). Timezone-correct rendering via `formatInTimezone` across pages; `programme-countdown.tsx` is timezone-correct. Multi-language: the site is single-language (English); no i18n/routing is implemented.
- **Fixed this session (public-content correctness):** the seeder wrote `service_times.day_of_week` with the JavaScript convention (0 = Sunday, 3 = Wednesday) while every renderer reads `dayName()`, which is 1 = Sunday … 7 = Saturday. The confirmed branch schedule therefore published the Sunday service with a blank day and the Wednesday midweek as **"Tuesday"** on `/services`. The seed now writes `1` (Sunday) and `4` (Wednesday), matching `WEEKLY_SERVICES` and `dayName()`, and `/services` no longer emits a stray comma when a stored day is missing. No migration, no schema change — the column stores an integer and its range is unchanged.
- **Status:** **Partial** — branch management, schedules and timezone support Live; multi-language readiness absent.
- **Remains:** International timezone handling is solid for display; multi-language readiness (i18n infrastructure, translation pipeline) is the gap.
- **Verification:** Automated — timezone formatting tests (present). Real-world — cross-timezone schedule/countdown review.
- **Cost / credentials:** Translation (church-supplied; no tool cost).

### REQ-16 — Installable PWA, offline experience, mobile usability, future Android/iOS apps
- **Acceptance criteria:** Installable PWA, offline experience, mobile usability, and a path to future Android/iOS apps.
- **Evidence in repo:** `public/manifest.webmanifest`, `public/sw.js` (service worker), `src/components/site/pwa-register.tsx`, `manifest` referenced in `layout.tsx`. PWA recorded Live (tracker). Service worker caching of `/portal /admin /account /login` must **not** be reintroduced (DESIGN-REQUIREMENT constraint). App store accounts for native apps are **Blocked (MOB-1/2)**.
- **Status:** **Partial / Blocked (external, native)** — PWA installable + offline Live; native app stores not configured.
- **Remains:** Keep PWA install prompt and offline shell; future native apps require app-store accounts (separate, church-owned).
- **Verification:** Automated — PWA/manifest/service-worker tests. Real-world — install + offline load on mobile (human step).
- **Cost / credentials:** App store developer accounts (church-owned; no project cost).

### REQ-17 — Complete reports, exports, audit trails, permissions, security, verified backups and restoration
- **Acceptance criteria:** Reports, exports, audit trails, permissions, security, and verified backups + restoration.
- **Evidence in repo:** `src/app/admin/reports/` (page + export), `src/lib/audit.ts`, `src/lib/rbac.ts` (37 permissions, 8 admin roles + member), security headers, migration 014 hardening (now integrated). Backup runbooks/scripts and remote backup hardening Live (tracker §12a–12e). The coordinated production migration release (including **014_client_role_lockdown** and successors through **020**) remains production-gated; no production ledger was re-read or changed.
- **Status:** **Partial / Blocked (production)** — reports/exports/audit/permissions/security implemented; the coordinated production migration release (014 and pending successors through 020) is a production-gated step (not to be applied now); verified backups live but production evidence/Stage 0 pending.
- **Remains:** Owner-approved production migration release (014 and pending successors through 020), production backup evidence sign-off and restore rehearsal.
- **Verification:** Automated — `rls.test.ts`, `migration-inventory.test.ts`, audit/RBAC tests (present). Real-world — restore rehearsal + backup verification (production, gated).
- **Cost / credentials:** None (production-gated steps only).

### REQ-18 — Professional website branding, favicon/site identity, search visibility, social previews, accessibility, responsive design, performance
- **Acceptance criteria:** Professional branding, favicon/site identity, SEO/search visibility, social previews, accessibility (WCAG 2.2 AA), responsive design, and performance.
- **Evidence in repo:** Navy-gold design system, themes, `src/components/site/json-ld.tsx` (SEO/structured data), favicon/icon assets (see REQ-4), social preview wiring, responsive mobile-first layout, accessibility handling (reduced motion, `aria-hidden` decorative, roles). DESIGN-REQUIREMENT mandates WCAG 2.2 AA and performance budget. PART 4 public-language standard applied this session.
- **Status:** **Live (Verified locally)** — navy-and-gold identity, three-asset logo system (REQ-4), favicons/apple-touch/PWA icons, browser metadata, canonical URLs, Open Graph + Twitter/X cards with the landscape social image, robots/sitemap, JSON-LD structured data, light/dark/system themes, reduced motion, keyboard and screen-reader handling, and a mobile-first responsive layout across every public route.
- **Evidence (this branch):** 20 public routes return 200 with exactly one `h1`, `<html lang="en-GH">`, a skip link, `<main>`, viewport and theme-color metas, a unique title, a canonical URL and JSON-LD whose `logo` resolves to `/icons/oeci-logo-512.png`; a banned-phrase scan over the same 20 routes (`not supplied`, `being prepared`, `not implemented`, `awaiting completion`, `coming soon`, `under construction`, `to be confirmed`, …) returns no matches; `tsc --noEmit` clean, 886/886 tests, `next build` green.
- **Language standard:** the PART 4 public-language standard is implemented across the site — public pages render only confirmed values, and the member portal uses "To be announced" rather than "Not supplied".
- **Remains:** nothing code-side in this requirement. Real-device visual sign-off at 320/375/390/768/1024/1440 px and in a live browser is a human step (no browser in this environment).
- **Verification:** Automated — public-audit/editorial-notes/accessibility tests (present). Real-world — visual + accessibility audit (human step; no headless renderer in sandbox).
- **Cost / credentials:** None.

### REQ-19 — All additional existing requirements and previously recorded OECI decisions
- **Acceptance criteria:** Do not restrict to the 18 numbered items; reconcile every previously recorded OECI requirement and decision.
- **Evidence in repo:** Consolidated from `docs/MASTER-REQUIREMENTS-TRACKER.md` §3.1–3.13 and §12–13, `docs/PROJECT-CONTEXT.md`, `docs/CONTENT-CHECKLIST.md`, `docs/DESIGN-REQUIREMENT.md`, `docs/OPERATIONS.md`. All prior statuses (Live/Verified locally/Partial/Not implemented/Blocked) are preserved and reflected in REQ-1–18 above and in §3 below.
- **Status:** Reconciled — see §3 for the preserved baseline of previously recorded requirements.
- **Remains:** See §4 (gaps) and §6 (sequence).

---

## 3. Previously recorded requirements preserved (baseline, not discarded)

The following pre-existing tracker requirements remain active and are carried forward. They are summarised here so nothing is silently dropped; the authoritative per-requirement detail lives in the tracker and is reconciled in §2.

**Live / Verified locally (already implemented, evidence in tests):**
- Programme & event publishing, announcements, navy-gold design system, themes, mobile homepage, photographs, help centre, SEO/structured data, PWA install, pastor name/title/portraits, services/directions, media upload (chunked, type-sniffed), the shared audio-reactive analyser player (REQ-3), the Media & Promotions Manager with scheduling/placements/approval/privacy (REQ-6), AI assistant shell, email/password auth + MFA + recovery codes, portal/academy/leaderboard/results, MoMo account display, permissions/RBAC/audit, contact + prayer intake, security headers, contact-message reliability, backup runbooks/scripts, offline attendance queue + sync, release gate, production backup script, remote backup hardening.
- Academy, quiz generation/marking/approval, best-scores, pastor administration/approval controls, event registration, testimonies/prayer/visitor follow-up, reports/exports, branch management, timezone-correct schedules/countdowns.

**Blocked (external — church must supply):**
- AI provider key (AI-2 → REQ-10/11), online giving merchant account (GIVE-2/3 → REQ-1), Google OAuth (AUTH-2 → REQ-2), email provider for password reset/message notifications (AUTH-3, MSG-3 → REQ-9/14), SMS gateway (REQ-9), app store accounts (MOB-1/2 → REQ-16), coordinated production migration release including 014 (REQ-17, production-gated), production backup evidence/Stage 0 (REQ-17, production-gated).

**Not implemented (gaps → §4):**
- Livestream channel (REQ-5), department admin CRUD (REQ-7), notifications delivery queues/preferences + SMS (REQ-9), sermon recording uploads workflow (REQ-5), multi-language readiness (REQ-15). **Standalone logo symbol (REQ-4), audio-reactive visualiser (REQ-3) and Media & Promotions Manager (REQ-6) are delivered and verified locally** — closed below, not dropped.

**Production-gated (not to be applied now):**
- Coordinated production migration release (014 and pending successors through 020), deployment to production, production secret/credential changes, any `main` merge.

---

## 4. Remaining implementation gaps (consolidated)

Ordered by the PART 5 priority (security → core church ops → public experiences → payments/auth → media/audio → digital ministry → communications → advanced mobile).

1. **Security / data protection (highest):**
   - Coordinated production migration release, including 014 and successors through 020 — production-gated; prepare and verify locally only.
   - Verified backup + restore rehearsal (production-gated evidence).
   - Keep migration 014 hardening (now integrated) active; no regressions.
2. **Core church operations:**
   - Department admin CRUD (REQ-7).
   - Branch management polish + multi-language readiness infrastructure (REQ-15).
3. **Public experiences:**
   - ~~Standalone OECI logo symbol (REQ-4)~~ — **closed** (standalone symbol, icon set, metadata, manifest, structured data and verification sheet shipped; see REQ-4).
   - ~~Audio-reactive visualiser on every player (REQ-3)~~ — **closed locally**: real AnalyserNode, playback/pause/seek, mobile and reduced-motion checks passed.
   - Livestream channel (REQ-5).
   - ~~Media & Promotions Manager: campaigns, scheduling, placements, publishing approvals (REQ-6)~~ — **closed locally**: approval-gated scheduling, placements and artwork privacy passed disposable database/browser checks; production release remains gated.
4. **Payments & authentication:**
   - Real payment checkout: wire provider adapter to signed webhook, receipts, reconciliation (REQ-1) — blocked on merchant account.
   - Google OAuth + account linking + recovery (REQ-2) — blocked on OAuth client credentials.
5. **Media & audio:** REQ-3 and REQ-6 are closed locally; REQ-5 retains the separate livestream-channel gap above.
6. **Digital ministry:**
   - AI assistant live provider key + grounding enforcement (REQ-10) — blocked on provider key.
   - Academy AI quiz live generation (REQ-11) — depends on REQ-10 key.
7. **Communications:**
   - Notifications: email provider + sending domain (REQ-9, decision X15); SMS gateway adapter; user preferences.
   - Contact-message email delivery (REQ-14) — depends on REQ-9.
8. **Advanced mobile:**
   - PWA offline shell hardening; future native apps gated on app-store accounts (REQ-16).

---

## 5. Genuine external dependencies and costs

| Dependency | Requirement | Cost | Notes |
| --- | --- | --- | --- |
| Payment-provider merchant account + signing secret | REQ-1 | Church-owned account; no project cost | Card/hosted checkout cannot go live without it. |
| Google OAuth client ID + secret | REQ-2 | Free | Church-owned Google account. |
| AI provider API key (free tier) | REQ-10/11 | Free tier available | Church-owned key; no purchases. |
| Email provider + sending domain | REQ-9/14 | Free tier available | Decision X15 open. |
| SMS gateway | REQ-9 | Variable (church-owned account) | No project purchase. |
| Livestream platform | REQ-5 | External platform | Church-owned channel. |
| App store developer accounts | REQ-16 | Church-owned | Native apps only; PWA already works. |
| Official logo (vector/1200px+), approved biography, statement of faith, branch details, sermon recordings, giving account approval, contact details, governance confirmation | REQ-4/12/18, CONTENT-CHECKLIST | Church-supplied content | No cost; no invention. |

**Standing boundary:** No purchases, no new costs, no production changes, no `main` merge, no production secret creation/modification.

---

## 6. Prioritised implementation sequence (consolidated plan)

**Phase A — Security & data protection (protect what exists):**
1. Verify migration 014 hardening is active and tests pass (done — integrated).
2. Prepare (do not apply) the coordinated production migration release, including 014 and successors through 020; run `db:release-check` and the RLS tests locally.
3. Complete backup/restore rehearsal evidence (production-gated; document only).

**Phase B — Core church operations:**
4. Department admin CRUD (REQ-7) with RBAC permissions + tests.
5. Multi-language readiness scaffolding (REQ-15) — i18n infrastructure, no invented translations.

**Phase C — Public experiences:**
6. ~~Standalone OECI logo symbol (REQ-4)~~ — **delivered** on `arena/1aca5278-…`: standalone symbol, icons/favicons/PWA/manifest/metadata/structured data and `docs/brand/verification.png`.
7. ~~Audio-reactive visualiser (REQ-3)~~ — **delivered and verified locally** on PR #40.
8. Livestream channel page (REQ-5) — remains the separate gap.
9. ~~Media & Promotions Manager (REQ-6)~~ — **delivered and verified locally** on PR #40; production migration/deployment remains gated.

**Phase D — Payments & authentication:**
10. Payment checkout wiring (REQ-1) — blocked on merchant account; complete all code + signed-webhook tests so it is ready to enable.
11. Google OAuth (REQ-2) — blocked on client credentials; implement adapter + linking + tests.

**Phase E — Digital ministry:**
12. AI assistant live provider + grounding enforcement (REQ-10) — blocked on provider key.
13. Academy AI quiz live generation (REQ-11) — depends on Phase E step 12.

**Phase F — Communications:**
14. Notifications email provider + sending domain (REQ-9, X15); SMS gateway adapter; preferences.
15. Contact-message email delivery (REQ-14) — depends on Phase F step 14.

**Phase G — Advanced mobile:**
16. PWA offline shell hardening (REQ-16); native-app path documented (gated on app-store accounts).

**Cross-cutting (every phase):** tests, permissions/RBAC, responsive checks, acceptance evidence. PART 4 public-language standard maintained. No production changes.

---

## 7. Exact next execution target

**Current execution update: PR #40 closes REQ-3 and REQ-6 locally.** The shared player now uses a real analyser, and the Media & Promotions Manager supports scheduling, placements, approval-gated publishing, private artwork and scheduled public placements. The final release step is the owner-approved production migration/backup/release procedure — not another implementation pass and not an automatic deployment.

The other register gaps remain exactly as listed above. In particular, the livestream channel, department administration, notifications delivery/SMS and externally credentialed integrations are not silently marked complete by this update.

_Boundaries reaffirmed: no merge to `main`, no deployment, no production migration, no production secret change, no purchases._
