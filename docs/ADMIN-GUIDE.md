# Administrator guide

Plain-language instructions for the people who run the site day to day. No technical
knowledge is assumed. Every screen described here is under `/admin`.

> **Golden rule:** nothing on this website is guessed. If the church has not confirmed an
> address, a service time, a belief statement, a social account or a giving channel, it is
> shown to the public as *awaiting confirmation* rather than invented.

---

## 1. Signing in

1. Go to `/login` and enter your email and password.
2. New administrator accounts are created with a one-time password shown **once** to the
   Head Pastor. You will be asked to choose your own password immediately.
3. If your role has multi-factor authentication available, enrol from
   **Settings → Security** on your own profile.

The portal, the admin area and the public website are one product: your name and
permissions follow you across all three.

### Roles at a glance

| Role | Can do |
| --- | --- |
| **Head Pastor (Super Administrator)** | Everything, including creating/removing administrators, approving monthly winners, publishing recognition, changing settings. |
| **Content Administrator** | Website page wording, announcements. |
| **Media Administrator** | Sermon recordings, official media links. |
| **Quiz Administrator** | Teachings, quizzes, questions, publishing assessments. |
| **Events Administrator** | Events, programmes, registrations. |
| **Membership Administrator** | Member records, status changes. |
| **Finance Administrator** | Giving information once approved. |
| **Pastoral Team** | Prayer requests and pastoral notes. |

Scoped administrators see **only** the menu items their role permits. Typing another
admin URL directly returns a refusal, not the page — permissions are enforced on the
server, never just hidden in the interface.

Things that only the Head Pastor can do:

* Create, re-role or remove an administrator, or reset their password.
* Approve or publish a monthly recognition cycle.
* Change platform settings.
* Read the activity log for sensitive actions.

No one can change their own role, remove their own access, or reset their own password
from these screens — that is deliberate, to prevent lock-outs.

---

## 2. Writing website pages

**Admin → Website content**

1. Pick the page from the list on the left.
2. Edit the title, the short excerpt (used in previews), and the body.
3. Format the body with simple markers, separated by blank lines:

   ```
   ## A heading
   ### A smaller heading
   - a list item
   - another item
   > A quotation
   !note A highlighted callout, e.g. "Awaiting confirmation"
   Ordinary paragraphs are just written normally.
   ```

4. Choose the content status:
   * **Verified** — the Head Pastor or an authorised leader has confirmed this wording.
   * **Working draft** — clearly labelled on the public page so nobody mistakes it for
     settled church doctrine.
5. Save, then use *View live page* to check it.

Never mark a page verified to remove the label when the information is still unconfirmed.

---

## 3. Teachings and quizzes

**Admin → Teachings & quizzes**

A **teaching** is the lesson. A **quiz** is the assessment attached to it. They are
separate so one teaching can be revisited while its assessment changes.

### Publishing a teaching

1. *New teaching* → title, summary, series, level, reading time, scripture references
   and the body (same markers as pages).
2. Save as a draft first, read it through, then tick **Publish**.

### Building a quiz

1. From the teachings list choose *Add quiz* (or *New quiz*).
2. Set the **pass mark**, an optional **time limit**, an optional **attempt limit**, and
   whether question order is shuffled per member (recommended).
3. Add questions one at a time:
   * **Multiple choice (one answer)** — one option per line; give the correct letter.
   * **Multiple choice (several answers)** — correct letters separated by commas.
   * **True or false** — options are created automatically.
4. Always write an **explanation**. It is shown to the member after marking and is where
   most of the learning happens.
5. Tick **Publish** when the quiz is ready. A published quiz appears on the teaching page
   and in the members' Academy.

### How marks are calculated

Marking happens on the server, from the answer key, after submission. The browser never
sends a score, so results cannot be forged. Selecting more than one answer on a
single-answer question scores zero for that question. Partial credit is available for
multi-answer questions. Time limits are enforced against a deadline stored when the
attempt starts.

---

## 4. Members

**Admin → Members**

Search or filter by role and status. From a row you can:

* **Suspend** an account — access stops immediately and all of that member's sessions are
  revoked.
* **Reactivate** an account.
* **Reset a password** — a one-time password is displayed once; the member must change it
  at next sign-in.
* **Remove an administrator** — returns them to an ordinary member.

Super Administrator accounts cannot be edited or suspended from this screen; that requires
a second Super Administrator. Personal data is only visible to roles that need it, and
every visit to this screen is written to the activity log.

Leaderboard consent is the member's own choice. Administrators can see the setting but must
not change it on a member's behalf.

---

## 5. Monthly recognition (the approval workflow)

**Admin → Monthly recognition**

Recognition is a four-step, deliberately human process:

1. **Collecting** — scores build during the month. Members see only their own totals.
2. **Prepare** — at month end, click *Prepare month*. The ranking is calculated and frozen
   as a draft snapshot of the top ten, with the top three flagged.
3. **Approve** (Head Pastor only) — review the list. You may reorder the winners or leave a
   note. Nothing is public yet.
4. **Publish** (Head Pastor only) — write the announcement (at least 20 characters). This
   issues certificates and notifications and posts the results to the public recognition page.

Periods are calculated in the church's reporting timezone (Africa/Accra by default), and
each month resets automatically. Historical cycles stay available. Only members who
consented to public display are named; everyone else appears as "A member of the Embassy".

The page always states that the list celebrates participation in learning and is **not** a
measure of spiritual worth.

---

## 6. Events

**Admin → Events & programmes**

Publishing requires a confirmed date/time and venue — the form refuses otherwise. That is
what stops an unconfirmed programme being announced as final.

* Tick **Requires registration** to show the member sign-up form and draw from capacity.
* Capacity counts guests, so a member bringing three guests uses four seats.
* Unpublished or unconfirmed events appear to the public as "awaiting confirmation" rather
  than as real diary entries.
* **Posters, photographs and video** have their own step-by-step guide:
  [`PUBLISHING-AN-EVENT.md`](PUBLISHING-AN-EVENT.md). It covers file limits, what the
  congregation sees, and what to do when an upload is refused.

---

## 7. Announcements, branches, prayer and reports

**Announcements** — short notices for the public site or members only, plus an importance
flag. Keep them short; long-form content belongs on a page or teaching.

**Branches** — the branch list drives the public map. A branch can only be marked
*verified* once an address and GPS coordinates are supplied; until then it is labelled
pending. Enter coordinates in decimal degrees (for example `5.6037, -0.1870`) — copy them
from a map only after the church has confirmed the site.

**Prayer requests** — visible only to the pastoral team, never published. Write a short
pastoral note where helpful and move the request to *prayed* or *closed*. Do not copy
requests elsewhere. A member's request can be shared only if they gave consent.

**Reports** — aggregated learning, membership and care figures for leadership meetings.
Print or save as PDF with the *Print report* button.

---

## 8. Settings

**Admin → Settings** (Head Pastor only)

* **Reporting timezone** — controls month boundaries and the dates used on certificates.
* **Scoring points** — participation, perfect-score bonus, first-attempt pass bonus and the
  minimum points needed to appear on the leaderboard.
* **Privacy** — whether the monthly recognition page is visible publicly, and whether new
  member registrations are open.

Every change is recorded in the activity log with who changed it and when.

---

## 9. Routine checklist

**Weekly**

- [ ] Read new prayer requests and respond.
- [ ] Publish the latest announcements.
- [ ] Check new member registrations and any contact messages.

**Monthly**

- [ ] Publish the new teaching and its quiz.
- [ ] Prepare the recognition month, then approve and publish it.
- [ ] Review the activity log for anything unexpected.
- [ ] Print the leadership report.
- [ ] Confirm the backup ran (see `docs/OPERATIONS.md`).

**When information is confirmed** (address, service times, beliefs, media accounts, giving)

- [ ] Update the page or branch and change its status to *Verified*.
- [ ] Remove the corresponding placeholder notice.

## Online giving, Google sign-in and password resets (added 2026-12-28)

- **Finance Administrator:** `/admin/giving` now also lists online payments.
  A payment only becomes *verified* (and only then receives a receipt number)
  when the system verifies it with the payment provider — never by hand, and
  never from a donor's screenshot. Use **Reconcile** to re-check a pending
  payment; anything flagged *needs_review* (provider amount ≠ our amount) must
  be checked with the provider before any receipt. **Giving categories** are
  managed from the link on that page. Both CSV exports require "Record and
  reconcile giving" and are logged. Manual Mobile Money recording and
  verification work exactly as before.
- **Membership Administrator:** if a member is locked out, use **Issue password
  reset link** on their row in Members — copy the link immediately and hand it
  to the member directly; it works once and expires in 30 minutes.
- **Members:** Account security shows Google linking and every active session,
  with revoke controls. Google sign-in never changes anyone's role.
- Setup, provider decisions and sandbox instructions:
  `docs/reviews/giving/online-payments-google-implementation.md`.
