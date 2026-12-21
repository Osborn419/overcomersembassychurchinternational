# Contact messages — where they actually go (audit, December 2026)

**The report:** a visitor sends a message through the website and it never reaches the
church's inbox or email.

**The finding: nothing is lost in transit. There is no transit.** The message is saved to
the database and then nothing happens — no email is sent, and no administrator screen ever
reads it. The visitor is told "Message received", which is true only in the narrow sense
that a row was written.

This document is the evidence for requirement **MSG1**. It changed nothing: no code, no
data, no configuration.

**Proposed direction, 21 December 2026 — awaiting confirmation:** Phase 1b to be the first
implementation priority once this documentation set is merged, with the genuine message already
in the table handed to the church office and never deleted as test data. General enquiries to
the official church office, finance notifications to authorised finance staff, and confidential
pastoral information under a restricted route (X16). The email provider and a church-controlled
sending domain **remain open** (X15); until the church approves both, a submitted message is
saved and visible in the inbox rather than discarded. It is a read-only investigation of `main` at `ad2c9ed` and of the
production database.

---

## 1. The chain, end to end

| Step | What exists | Evidence | Verdict |
|---|---|---|---|
| Public form | 7 subjects, name, email, phone, message, submit | `src/components/forms/contact-form.tsx` | Present |
| Submission | Server action, not a fetch to an API route | `submitContactMessage` in `src/lib/actions/public.ts` | Present |
| Validation | Name ≥ 2 characters, valid email, message ≥ 10 characters, field-level errors | same file, lines 103–109 | Present |
| Abuse control | Rate limit 4 per hour per hashed IP | `throttle("contact", 4, 60 * 60)` | Present |
| Persistence | `INSERT INTO contact_messages … RETURNING id` | same file, line 111 | Present — this is where it ends |
| Email delivery | **Nothing.** No mail library in `package.json`, no provider module, no SMTP configuration, no email environment variable anywhere in the repository | repo-wide search for `resend`, `nodemailer`, `smtp`, `sendgrid`, `postmark`, `mailgun`, `sendMail`, `sendEmail` — zero hits outside `node_modules` | **Missing** |
| Administrator inbox | **Nothing reads `contact_messages`.** It is written in exactly one place and read in none | repo-wide search: 2 hits, the `INSERT` and the table definition | **Missing** |
| Notification of staff | `notifications` rows are created only for academy, recognition and account events — never for a contact message | `INSERT INTO notifications` in `src/lib/academy/actions.ts`, `recognition.ts`, `src/lib/actions/public.ts` (prayer/event), `src/lib/auth/actions.ts` | **Missing** |
| Sender acknowledgement | The form says "Message received. The church office will respond as soon as possible." and shows an 8-character reference | `src/lib/actions/public.ts`, lines 114–118 | Present, but it is a UI statement, not evidence of delivery |
| Delivery records | No table, column or log records an attempt, a result or a failure | schema inspection of all 37 tables | **Missing** |

## 2. The table that proves it

`contact_messages` has the right shape for storage and nothing for a workflow:

```
id, full_name, email, phone, subject, message,
status text NOT NULL DEFAULT 'new',
handled_by uuid REFERENCES profiles(id),
created_at
```

`status` and `handled_by` are never written after the insert, and never read anywhere.
They are furniture in a room nobody enters.

## 3. Production evidence

Read-only query against the live database (`afgjvlxvcxezjbodyumo`), December 2026:

| Measure | Value |
|---|---|
| Rows in `contact_messages` | **1** |
| Created | 2026-12-16 08:20:41 UTC |
| Subject | "General enquiry" |
| Message length | 20 characters |
| `status` | `new` |
| `handled_by` | `NULL` — never handled |
| Tables or rows recording an email attempt | **none exist** |

One submitted message, stored, never read, never answered, never emailed. That is the
reported symptom exactly. There is no evidence that any email has ever been sent, and
there is no mechanism by which one could have been.

**What must not be claimed:** that email "sometimes fails". It has never been attempted.
Any earlier statement that messages were being delivered would have been an assumption.

## 4. Why it looks like it works

The form returns `ok: true` and a friendly sentence as soon as the insert succeeds. That is
honest about *storage* and silent about *delivery* — and a reader will always take it to
mean "someone will see this". The gap is invisible from the visitor's side, which is why
it has gone unnoticed: the site never had a place where the message would appear, so no
one could see the absence.

## 5. What a fix has to contain

The audit fixes the shape of the work; the tracker carries it as **MSG1–MSG10**.

1. **Store first, then notify.** The message is already stored before anything else happens;
   that ordering must survive the fix.
2. **A database-backed outbox.** A notification attempt is a row with a state
   (`pending`, `sending`, `sent`, `failed`, `abandoned`), an attempt counter and a
   `next_attempt_at`, so a provider outage delays a message instead of losing it.
3. **A real inbox.** Read/unread, assignment, in-progress, responded, archived, category,
   search, internal notes, and a record of who handled what — all permissioned.
4. **A real email provider**, configured with a domain the church controls, so messages are
   not sent from a personal Gmail account and do not land in spam.
5. **Honest acknowledgements.** The visitor is thanked for a *saved* message; a separate,
   optional acknowledgement email says the church has received it. Neither claims delivery
   to a human.
6. **Retries and alerting.** Temporary failures retry with backoff; persistent failures
   raise a visible alert in the admin inbox rather than dying quietly.
7. **Privacy separation.** A pastoral-care message must not be copied to every
   administrator's mailbox. Routing follows category and permission, and prayer details
   never enter the contact pipeline at all.
8. **Production proof**, not a success toast: submit, find the row, find it in the inbox,
   receive the email, receive the acknowledgement, break the provider deliberately, watch it
   retry without loss or duplication, confirm a non-administrator cannot read it, then
   remove the test records.

## 6. Immediate handling of the one stored message

The single row is a real submission sitting unread since December. It is not test content
in the sense the project has used that phrase, so it must **not** be deleted as cleanup.
It should be read by the church office (via the inbox once built, or directly by an
authorised person before then) and answered. Deleting it would repeat the fault the audit
has just found.

## 7. Scope boundary for this PR

No email provider was configured, no dependency installed, no message sent, no table
altered, and no production behaviour changed. The decisions this audit depends on — the
provider, the church domain, the routing rules — are **X15–X16** in the tracker and are
yours to approve.
