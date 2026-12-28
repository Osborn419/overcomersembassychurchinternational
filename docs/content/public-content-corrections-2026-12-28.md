# Public content corrections — 28 December 2026

Five owner-directed corrections to the public site. Each is applied through the
shared content modules, so the public pages, the Church Assistant and the
metadata all follow the same source of truth.

## 1. Privacy page

The public notice opened with a working-document warning ("This is a working
platform document … should receive appropriate legal review"). That warning is
removed; the page now reads as a finished page.

- The privacy information itself is unchanged.
- Nothing claims the notice has been legally reviewed. That reminder lives here,
  in this internal document, not on the public page.

**Owner action:** the notice has still not been reviewed by a qualified legal
professional. Arrange that review when convenient; no public statement is made
either way.

## 2. One current location, and a global vision

The church currently operates from **one** location: Sakumono, in the Tema
Metropolitan Assembly area of the Greater Accra Region, Ghana.

- `/branches` is titled **Our Current Location**. It shows the verified location
  and map, and no longer implies multiple existing branches or counts locations.
- A separate **Our Global Vision** section carries the owner-approved wording:
  "Overcomers Embassy Church International is currently established in Ghana,
  with a vision to establish branches across Ghana and around the world in the
  future. As the church grows, new locations will be announced when they are
  officially established."
- Navigation labels, page metadata and the footer now say **Our Location**.
- The Church Assistant's location description matches.

**Future branches are still supported.** The admin capability to add branches is
unchanged: `/admin/branches` still creates, edits and publishes branches, and the
public page lists any genuinely published additional location. The page is not
hard-coded to a single branch; it simply does not claim branches that have not
been established.

## 3. Postal address

No official postal address has been supplied, so none is published and no P.O.
Box is invented.

- Empty postal-address fields and public "not supplied" placeholders for the
  church's own location are not shown.
- The verified physical location (the Plus Code and map) and the existing
  contact details remain.
- The data model is unchanged: `branches.address_line` and
  `CHURCH.contact.postalAddress` still accept an official postal address when the
  church supplies one.

## 4. Vision statement — third aim

The third aim is published as **"To bring hope to the hopeless."**

- The public "Awaiting his confirmation" badge for this aim is removed.
- The original recorded phrase, "To make the hopeless hope", is preserved in
  `src/lib/vision.ts` as the source of record.
- The approved wording is used consistently on the public site and in the Church
  Assistant's knowledge base.
- The other two aims are unchanged. No mission statement is manufactured and no
  additional doctrine is invented.

`visionPublicWording()` is the single helper that decides what a visitor reads:
the approved rephrasing where one exists, otherwise the recorded phrase.

## 5. Validation

TypeScript, the full test suite and the production build are run for this change,
and the public smoke test asserts the new wording, the location page, and the
absence of the privacy warning.

**Owner actions remaining**

1. Supply an official postal address if the church has one.
2. Supply a street address or verified GPS coordinates, if the Plus Code is to be
   supplemented.
3. Arrange legal review of the privacy notice.
4. Confirm the ministry medium wording and whether a mission statement exists.

## 6. Editorial process removed from public output (follow-up, 2026-12-28)

The corrections above kept the editorial *history* in `src/lib/vision.ts`, and that
history was being printed on the About page as well. Visitors were reading how the
copy had been produced rather than what it says. The following are now internal
only and must not be rendered anywhere public:

- "Published as "To bring hope to the hopeless.", the wording the church owner
  authorised."
- "The recorded phrase "To make the hopeless hope" is retained above for source
  traceability."
- "The recorded wording is preserved for traceability; the published wording is
  approved by the church owner."
- "This is his repeated expression, kept as spoken. Its exact intended wording and
  use are awaiting confirmation."
- "The vision aims above are his own words; a mission statement will be added only
  when he supplies or approves it."
- "The vision aims above are published in the wording the church owner has
  approved."
- The About page line "The vision of … in the Head Pastor's own words."

What changed:

- `VisionAim` no longer carries a `note` field, so an editorial note cannot be
  rendered by accident. The recorded phrase and the approved wording both remain,
  because `visionPublicWording()` needs them.
- `MINISTRY_MEDIUM.repeatedExpressionNote` is removed; the internal
  `status: "provisional"` marker is what records that state.
- `MISSION_NOTE` keeps the substantive fact ("does not give a separate mission
  statement, so none is published") and drops the sentence about who approves what.
- The Terms of Use page no longer opens with "About these terms … should receive
  appropriate legal review before the website is launched publicly." The reminder
  stays in `docs/CONTENT-CHECKLIST.md`. The substantive terms are unchanged, and
  nothing claims that legal review has happened.
- `src/components/site/public-editorial-notes.test.ts` renders the real components
  and asserts both the presence of the approved copy and the absence of every
  phrase above, including in the assistant's knowledge base and in page metadata.
- `scripts/smoke-production.sh` asserts the same absences against a live page.

The approved public vision statement, "To bring hope to the hopeless.", is
unchanged and remains visible.
