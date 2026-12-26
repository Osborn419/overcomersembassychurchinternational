# Phase 1b — contact message reliability: implementation record

**Branch:** `arena/db6a8615-overcomersembassychurchinterna` (based on `main` at `c3660de`)
**Scope:** MSG1–MSG10 only. No events, promotions, live streaming, giving or other feature work.
**State of email:** deliberately unconfigured. Decision **X15** is open; nothing is sent and
nothing claims to be.

---

## 1. What was wrong, and what changed

Before this branch the contact form wrote a row to `contact_messages` and nothing read it. No mail
library existed, no inbox existed, and the visitor was told "Message received" — true of storage,
false of the church.

| Concern | Before | After |
|---|---|---|
| Saving | `INSERT` into `contact_messages` | Same table, plus a reference, a category and a `message.received` event, written **before** anything else is attempted |
| Notification | none | `message_outbox` row per recipient, deduplicated, durable, with attempts and backoff |
| Reading | impossible | `/admin/messages` + `/admin/messages/[id]`, permission-gated |
| Feedback | "Message received. The church office will respond…" | "Your message has been saved… nobody has read it yet", with a reference to quote |
| Failure behaviour | a message could be silently invisible | a mail failure changes only the outbox row; the message is untouched |

### 1a. The hydration warning the new screenshots caught

Review point 1 asked what the red "1 Issue" badge in the screenshots was. It was real, and it was in
the root layout, not in the inbox:

* the new CI check recorded **10 console errors**, every one of them React's *"A tree hydrated but
  some attributes of the server rendered HTML didn't match the client properties"*, and the
  development overlay named two `<script>` elements in `<head>` and `<body>`;
* the differing attribute was `nonce`. Both inline scripts in `src/app/layout.tsx` were rendered with
  `nonce={nonce}` on the server. A browser **hides the `nonce` attribute once a script has been
  parsed** — `getAttribute("nonce")` returns `""` — so the client HTML never agreed with the server
  HTML, and React warned on every page of the site;
* the fix removes the attribute rather than suppressing the warning: the theme bootstrap is a
  constant, so it is now allowed by **SHA-256 hash** in the Content-Security-Policy
  (`src/lib/theme-bootstrap.ts`), and the JSON-LD block — data, not script, and never subject to
  `script-src` — no longer carries a nonce at all. Nothing is marked `suppressHydrationWarning`; the
  nonce remains for every script Next.js generates;
* `src/lib/theme-bootstrap.test.ts` fails if the digest and the script text drift apart, because a
  mismatch there would be silent: the script would simply stop running and the page would flash.

**On `suppressHydrationWarning`.** The attribute still sits on the root `<html>` element in
`src/app/layout.tsx`, where it has been since the theme was built, and it is still needed: the
pre-paint script rewrites `data-theme` on that element before React hydrates, which is exactly what
the attribute is for. What this change did **not** do is add any script-level suppression — no
`<script>` carries the attribute, and no warning is hidden. The fix removes the *cause* (the hidden
`nonce` attribute) rather than the *report*. Removing the root attribute was not attempted: it
would bring the pre-existing `data-theme` warning back, and the theme bootstrap has not been tested
without it.

The screenshots below were re-taken after the fix, in a run that recorded **zero console errors and
zero page errors**.

## 2. Files

**New**

* `src/lib/messages/types.ts` — categories, handling states, permitted transitions, reference format.
* `src/lib/messages/store.ts` — saving, listing, counts, reading, status/assignment/category/notes,
  outbox enqueue/claim/deliver/retry, delivery health, notification text, permission helper.
* `src/lib/messages/routing.ts` — one recipient today (the published church office address); X16
  named recipients replace it here and nowhere else.
* `src/lib/messages/email.ts` — transport interface, honest provider status, and the single function
  a real provider would be wired into (`configuredEmailTransport()`, currently `null` by design).
* `src/lib/messages/app-store.ts` — the narrow driver adapter, so the store is testable.
* `src/lib/actions/messages.ts` — five administrator actions, each guarded by `assertPermission`.
* `src/app/admin/messages/page.tsx`, `src/app/admin/messages/[id]/page.tsx` — the inbox and one message.
* `src/components/admin/message-forms.tsx` — status, assignment, category, note, retry, queue and
  "mark as reviewed" controls.
* `src/lib/messages/store.test.ts`, `src/lib/messages/layout.test.ts`,
  `src/lib/messages/failure-visibility.test.ts` — 41 tests of the message path itself.
* `src/lib/actions/messages.ts` — `acknowledgeWriteFailures()`, so a recorded failure can be
  reviewed rather than accumulating unread.
* `scripts/capture-inbox-screenshots.mjs`, `.github/workflows/inbox-screenshots.yml` — a real
  Chromium job that submits a message, signs in, screenshots the inbox at 390 px and desktop, and
  fails if the message never arrives or the page overflows sideways.
* `src/lib/db/schema.ts` — migration `010_message_delivery`.

**Changed**

* `src/lib/actions/public.ts` — `submitContactMessage` now validates a category, saves first,
  queues second, attempts delivery third (a no-op with no provider), and returns honest wording.
* `src/components/forms/contact-form.tsx` — six categories replace free-text subjects.
* `src/lib/rbac.ts` — `messages.manage` added to the catalogue (Communication, sensitive) and to
  `content_admin`, `membership_admin` and `events_admin`; `rolesWithPermission()` added so the
  assignment picker and the server check share one source of truth.
* `src/app/admin/layout.tsx` — "Contact messages" nav item with an unread badge.
* `src/app/admin/page.tsx` — a delivery alert when a notification has actually failed.
* `docs/MASTER-REQUIREMENTS-TRACKER.md` — MSG statuses; `docs/OPERATIONS.md` — migration 010,
  release order and the queue's behaviour.

## 3. Migration 010 — additive, idempotent, reversible by design

* `contact_messages` gains `reference`, `category`, `assigned_to`, `first_read_at`,
  `responded_at`, `archived_at`, `updated_at`.
* References are **20 hexadecimal characters (80 bits)** from the platform's secure random source,
  with a unique index and a three-attempt retry as the real guarantee. The arithmetic, done
  properly this time: for n references in a space of N values, the chance that some pair matches is
  about n² / 2N. At 20 million messages that is **≈ 51% for 48-bit (12-character) references** —
  the figure an earlier revision of this document gave as "1 in a million" — **certain for 32-bit**
  (eight characters, at a 50% chance from roughly 77,000 messages) and **≈ 1.7 × 10⁻¹⁰, about 1 in
  six billion, at 80 bits**. Legacy 8- and 12-character references are recognised by
  `REFERENCE_PATTERN` and in search; they are never rewritten, because a visitor may already be
  quoting one.
* Backfill: a reference derived from the id, and `category = 'general'` where null. **No other
  column is written.** Sender, wording, status and creation time are untouched.
* Entropy of the backfill, stated honestly: the backfilled reference is the first 20 hex characters
  of a UUIDv4, which is 80 bits of the UUID but only **74 random bits** — the version nibble is
  always `4` (4 fixed bits) and the top two bits of the variant nibble are always `10` (2 fixed
  bits). The 80-bit figure above describes references written by the *application* from
  `crypto.getRandomValues()`; it does not describe backfilled rows. The backfill is kept because it
  is deterministic, needs no extension, and 74 bits is ample for the pre-Phase-1b rows (the
  collision bound is n² / 2^75 — 10,000² / 2⁷⁵ ≈ 2.65 × 10⁻¹⁵ at 10,000 rows, about 1 in
  3.78 × 10¹⁴), with the unique index and
  the writer's retry as the operative guarantee.
* New tables: `contact_message_notes`, `contact_message_events`, `message_outbox` and
  `contact_message_write_failures` (+ indexes).
* Every statement is `IF NOT EXISTS`; re-running it against a populated schema is tested.
* PGlite and PostgreSQL both exercised — the whole test suite runs against PGlite, and the SQL uses
  nothing that differs between them (`FOR UPDATE SKIP LOCKED`, `FILTER`, `ILIKE`, `gen_random_uuid`).

**Rollback:** the migration adds columns, tables and indexes; it drops and rewrites nothing. Rolling
back the code leaves the added schema unused. Nothing in the application deletes a message.

## 4. The genuine 16 December message

It is in the production database, saved before this branch existed. It will be changed by exactly
two things when migration 010 runs: it receives a reference derived from its id, and
`category = 'general'` because the column was null. Its name, address, phone, subject, wording,
status and creation time are not touched, and no code path deletes it.

Its contents are **not** reproduced here, in any log, in any test, or in the screenshots/HTML
evidence — the evidence below was captured against a local development database containing
synthetic messages only. On the live site it will appear in the inbox as the oldest unread message;
the church office opens it first.

## 4a. Delivery semantics, stated precisely

The queue does **not** promise exactly-once email delivery, and nothing in this document should be
read as claiming it.

* **Claiming is at most once.** `claimDue()` moves a row to `sending` inside one atomic statement
  (`FOR UPDATE SKIP LOCKED`), so two workers never hold the same notification.
* **Attempting is at least once.** If the process dies after the provider accepts a message but
  before the row is written as `sent`, the row stays `sending`; `reclaimStale()` returns it to the
  queue after fifteen minutes and it is attempted again. A duplicate email is possible in that
  window.
* **Provider idempotency is passed, not assumed.** The row's `dedupe_key` travels to the transport
  as `idempotencyKey`. A provider that honours it will collapse the duplicate; a provider that does
  not will send twice. Which of those happens is a property of the provider the church chooses under
  X15, and it must be checked against that provider's documentation before any claim is made.
* **The message is never at risk.** Delivery only ever changes outbox rows. The message, its
  sender's details and its handling history are written before the queue exists and are never
  rewritten by a delivery outcome.
* **Secondary writes cannot fail a submission.** After the primary insert, the timeline entry, the
  queue row and the activity-log entry are all best-effort; a failure never becomes an error the
  visitor sees. What happens to the failure is described in §4b.

## 4b. When a secondary write fails, a person is told

A count returned to a caller who does nothing with it is the same as swallowing the failure. So
each failed secondary write is written to `contact_message_write_failures` and shown in the inbox.

| Column | Holds | Never holds |
|---|---|---|
| `kind` | `timeline`, `queue` or `activity` — which write failed | — |
| `detail` | the error's class and code, at most (`PostgresError 23505`) | `error.message`, SQL parameters, anything from the message |
| `reference` | the handle the visitor already has | name, email, phone, subject or body |
| `message_id` | a link to the message | — |
| `resolved_at`, `resolved_by` | that a person reviewed it, and who | — |

* **Distinguishable.** A timeline outage and a queue outage are reported separately, and a timeline
  outage no longer masquerades as a queue outage: `enqueueNotifications()` writes its own "queued"
  timeline entries best-effort and reports *those* failures as `timeline`, while a failure to insert
  the outbox row itself is `queue`. A test asserts that a blocked timeline still queues the
  notification, and that a blocked queue still records a timeline.
* **Visible.** `/admin/messages` shows a warning naming the count, each reference, which write
  failed and its safe detail, with a link to the message and a **Mark as reviewed** button (guarded
  by `messages.manage`). The message's own page repeats it for that message. Reviewing sets
  `resolved_at`; the row is kept, so "this message was saved without its handling history" remains a
  fact the church can check later.
* **Consumed by the action.** `submitContactMessage()` folds its own activity-log failure into the
  same record, and when anything failed it writes one line to the server log: the reference and the
  failing writes by name. No name, email, phone, subject or message text is ever logged.
* **The limitation, stated.** If the database is unavailable for the secondary write, it may be
  unavailable for the failure record too. In that case the failure cannot be persisted: one safe log
  line is written and the record is lost. The message itself is still saved — that is what the
  visitor was told — but an administrator will see nothing in the inbox for it, because there is
  nowhere left to write. This is documented in `docs/OPERATIONS.md`, not hidden here. Making it
  stronger would need a store outside the database (a file, a metrics sink), which is a decision for
  the church, not something to add quietly.

## 5. Permissions — enforced server-side, proven by request

`messages.manage` is checked by `assertPermission()` inside every action (session read from the
database, not from a client flag), by `requireAdmin("messages.manage")` on both pages, and by the
nav item being absent. Hiding the button is not the control.

Evidence captured against the running application (`curl`, real HTTP, local PGlite):

| Caller | Request | Result |
|---|---|---|
| Anonymous | `GET /admin/messages` | `307 → /login?next=%2Fadmin%2Fmessages` |
| Member | `GET /admin/messages` | `307 → /portal?denied=admin` |
| Finance administrator (no `messages.manage`) | `GET /admin/messages` | `307 → /admin?denied=1` |
| Pastoral team (no `messages.manage`) | `GET /admin/messages` | `307 → /admin?denied=1` |
| Super Admin without two-step verification | `GET /admin/messages` | `307 → /account/password?first=1` (seed account still holds a temporary credential; the MFA gate is the next refusal) |
| Content administrator (`messages.manage`) | `GET /admin/messages` | `200` |

Unit tests additionally pin: a member, a finance administrator and `null` are refused
`canManageMessages()`; a super admin without MFA is refused the guard; a member or suspended
administrator cannot be assigned a message; and an arbitrary profile id cannot be attached.

Prayer requests remain in `prayer_requests` with their own visibility rules (`prayer.respond`,
Head Pastor-only tier). The contact inbox never reads that table and offers no pastoral category,
so ordinary contact messages cannot become a weaker path to private pastoral data.

## 6. Tests and checks

| Check | Result |
|---|---|
| `npm test` | **387 tests, 387 pass, 0 fail** (343 before this branch; 44 added) |
| `npx tsc --noEmit` | clean |
| `npm run build` | succeeds; `/admin/messages` and `/admin/messages/[id]` present as dynamic routes |
| Migration re-run | passes (`migrate.test.ts`, updated for 41 tables); the second pass over a populated schema is clean |
| CI inbox job (run `50865517033`) | **PASS** — synthetic message saved with reference `8265C4BC5EF16F5C5409`, listed in the inbox, inbox fits 390 px with no sideways scroll, page states email is not configured, message opens at its own address, delivery panel reports **Pending**; **0 console errors, 0 page errors, 0 failed requests**; six screenshots uploaded as the `inbox-screenshots` artifact (2.5 MB) |

Coverage of the required list, in `src/lib/messages/store.test.ts`:

* submission and persistence, including special characters;
* references, categories, event history;
* unread/status/category/search/date filters;
* status transitions and their timestamps, including refusal of an invalid move;
* assignment eligibility (admin / member / suspended / unassign);
* internal notes never altering the message, and the category correction path;
* outbox creation, deduplication of a repeated enqueue;
* no-provider behaviour (nothing claimed, nothing marked failed);
* failing transport → `failed` + backoff; exhaustion → `abandoned`; message still intact;
* successful transport → `sent`, provider id, reply-to and reference in the email;
* duplicate processing (second claim returns nothing);
* manual retry clearing backoff without inventing a provider;
* backoff schedule values;
* notification text contents, and that it carries no secret;
* permission matrix;
* preservation of an old-shape row across read → in progress → responded → archived;
* idempotent migration with backfill that leaves content untouched;
* a 20-character reference — 80 random bits from the application, 74 from the migration's UUID
  backfill — with 8-, 12- and 20-character forms accepted and nothing else;
* a blocked timeline write: the message is saved, the failure is recorded as `timeline`, and the
  notification is still queued;
* a blocked queue write: the failure is recorded as `queue`, distinctly, and the timeline was
  written;
* an activity-log failure recorded with the error's class and code only, asserted against a hostile
  error whose message quotes the sender's name, email and wording;
* reviewing a failure sets `resolved_at`, clears the warning, keeps the row, and cannot be done
  twice;
* a failure that cannot itself be recorded: the message is still saved, nothing throws, and the one
  log line carries the reference and the kind but no personal data.

`src/lib/messages/failure-visibility.test.ts` is a second **static guardrail**: it checks that the
inbox reads the failure table, names the kind, links to the message, offers the review control, and
that the submission action's log line interpolates the reference and the failing writes but none of
the sender's details.

`src/lib/messages/layout.test.ts` is a **static guardrail**, not visual proof: it asserts the
screens reflow (no `<table>`, no fixed width wider than a phone, responsive grid classes on inbox,
detail and form). Visual verification is listed as outstanding below.

## 7. Rendered evidence

**Screenshots, from a real browser, in CI.** `inbox-screenshots` (workflow
`.github/workflows/inbox-screenshots.yml`, run `50865517033`) does the whole journey in Chromium:
it submits a synthetic message through the public form — the reference shown to the visitor was
`8265C4BC5EF16F5C5409`, twenty characters — signs in as a seeded content administrator, and captures:

* `01-contact-form-390.png` — the public form on a phone;
* `02-contact-confirmation-390.png` — the honest confirmation with its reference;
* `03-inbox-390.png`, `04-inbox-desktop.png` — the inbox with the message present;
* `05-message-390.png`, `06-message-desktop.png` — one message open, delivery panel showing
  **Pending**.

The same run asserts the message reached the inbox, that the inbox does not scroll sideways at
390 px, that it says email is not configured, that the notification is pending, and — since review
point 1 — that the browser logged **no console errors, no page errors and no failed requests**, and
that the development overlay is absent. Its summary line reads:

```
inbox screenshots passed: synthetic reference A77FA48DEEF2, console errors 0, page errors 0
```

Artifacts are downloadable from the Actions run for 14 days; they contain synthetic data only.

Locally, where no browser is available, the pages were also rendered by the application and saved
as HTML with a text extract:

* `evidence-inbox.html` / `evidence-inbox.txt` — the inbox with three synthetic messages, the
  delivery banner, the counters and the nav badge.
* `evidence-message-detail.html` / `evidence-message-detail.txt` — one synthetic message: sender
  details, wording, handling controls, internal note, delivery panel showing **Pending** and the
  reason.
* `evidence-contact-form.html` / `evidence-contact-form.txt` — the public form with the category
  select.
* `evidence-write-failures.html` / `evidence-write-failures.txt` — the inbox **with two synthetic
  write-failure rows present**, showing the warning, both references, which write failed for each,
  and the **Mark as reviewed** control. Captured from the running application while signed in as a
  content administrator; the rows were removed afterwards. Synthetic data only.

These contain synthetic data only. They are evidence that the pages render and what they say; the
CI screenshots above are the visual evidence. **Still outstanding:** the same screenshots taken
against the deployed production inbox, once the migration has run there.

## 8. Production release procedure — not performed, and not to be performed without approval

**Nothing here has been run against production.** Migration 010 is not applied there; a read-only
check confirms `contact_messages` still has exactly one row, still `new`, still created
`2026-12-16 08:20:41 UTC`, and no `reference` column exists yet.

The order is not negotiable. Production **verifies** its migrations rather than applying them, so a
deployment that arrives before the schema step makes every database-backed page fail fast:

1. **Approval.** Written approval from the church (owner) for a production schema change and a
   deployment. Nothing below happens before that.
2. **Backup.** Take the encrypted backup described in `docs/OPERATIONS.md` §Backups and record its
   id. Verify it restores before relying on it.
3. **Preflight, read-only.** Against production, confirm the current state:
   `SELECT count(*) FROM contact_messages;` (expect 1) and
   `SELECT column_name FROM information_schema.columns WHERE table_name = 'contact_messages';`
   (expect no `reference`). Record both.
4. **Schema step, before any traffic reaches the new build:**
   `DATABASE_URL=<production> npm run db:migrate`
   The runner applies `010_message_delivery` atomically and records it by name.
5. **Verify the schema step, read-only:**
   * `SELECT name FROM schema_migrations ORDER BY name;` — `010_message_delivery` present;
   * `SELECT column_name FROM information_schema.columns WHERE table_name = 'contact_messages';` —
     the new columns present;
   * `SELECT to_regclass('public.message_outbox');` — not null;
   * `SELECT id, reference, category, status, created_at FROM contact_messages;` — **one row**, the
     original timestamp unchanged, a 12-character reference added, `category = 'general'`, status
     still `new`. If anything else changed, stop and restore from step 2.
6. **Deploy** the reviewed commit (the host builds; migrations are not part of the build).
7. **Acceptance on production,** in this order:
   * `/admin/messages` as an administrator with `messages.manage`: the 16 December message is
     listed, unread, wording intact;
   * its notification reads **Pending**, and the banner says email is not configured;
   * submit one clearly labelled test message from `/contact`; the reference shown matches a record
     in the inbox; its notification is **Pending**;
   * archive the labelled test message (a state change, not a deletion);
   * try `/admin/messages` signed out and as a member: both are refused.
8. **Record the results** in the tracker. MSG10 only moves to **5** after step 7 has been observed.

**Rollback.** The migration adds columns, tables and indexes and rewrites no existing value. Rolling
back the deployment leaves the new schema unused, and the previous code ignores it. The database
restore in step 2 is the fallback for anything worse.

## 9. Still open

* **X15 — email provider and sending domain.** Until the church approves both, nothing is emailed;
  the queue accumulates and the inbox says so. Wiring a provider changes one function.
* **X16 — named recipients.** Routing goes to the published church office address only; giving
  messages are marked as awaiting the finance route.
* **MSG8** — bounce and complaint handling needs a provider to bounce.
* **MSG9** — retention policy is described but not enforced; no automatic deletion exists and none
  should be added without the church's decision.
* **Scheduled delivery.** With a provider, a cron (or platform scheduler) should call `deliverDue()`;
  today the queue is attempted on submission and by the inbox button.
* **Production screenshots** at 390 px and desktop, after the migration is applied and the branch
  is deployed (the CI job already covers the same screens against a local build).
