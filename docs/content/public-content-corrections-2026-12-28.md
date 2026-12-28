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
