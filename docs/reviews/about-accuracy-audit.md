# About page — accuracy audit

Date: 14 December 2026 · Page: `/about` (rendered with the production build, `next start`)
Method: every sentence on the page was read from the rendered HTML and checked against
the facts the church supplied, which live in `src/lib/church.ts`, plus the reviewed
Head Pastor recording notes in `docs/content/head-pastor-recording-review.md`.

## Verified against supplied information

| Statement on the page | Status |
| --- | --- |
| Overcomers Embassy Church International | Supplied — name |
| Prophet Robert Darko Frimpong, Head Pastor | Supplied — name and office |
| `WE ARE ON TOP` (motto) | Supplied |
| JWPW+398, Sakumono, Greater Accra Region, Ghana — Plus Code 6CQXJWPW+398 | Supplied — venue and Plus Code |
| Sunday Morning Service 8:20 AM – 10:30 AM (Africa/Accra) | Supplied |
| Wednesday Midweek Service 7:20 PM – 9:00 PM (Africa/Accra) | Supplied |
| +233 53 415 5343, the same line answers WhatsApp | Supplied — one number, both channels |
| overcomersembassychurch@gmail.com | Supplied |
| “To equip people into ministry” / “To raise global leaders” / “To bring hope to the hopeless.” | Published; aim 3 uses the wording the church owner authorised |
| Aim 3's recorded phrase “To make the hopeless hope” | Preserved in `src/lib/vision.ts` for source traceability; no public confirmation badge |
| “The Word of Faith” — “Where the empowerment will take over by the Word of Faith” | Supplied — kept as spoken, marked as awaiting confirmation |
| “The recording does not give a separate mission statement, so none is published.” | Accurate |
| “Not supplied yet — Head Pastor's biography”, with *nothing is invented to fill this space* | Accurate |
| “To be supplied” list (logo, biography, branches & GPS, branch schedules, approved statement) | Accurate, with one wording fix below |

Nothing on the page invents a biography, a history, a mission statement or a doctrine.

## Fixed in this review

**1. The doctrine section promised something the page did not show.**
It read: *“We hold the historic Christian faith. Where the church has not yet supplied its own
statement of faith, we teach from a published, public Christian document rather than inventing
doctrine.”* No such document was linked or quoted anywhere on the page, and the claim about
what the church holds was not something the church had supplied. It now reads:

> The church has not yet supplied its own statement of faith. Rather than write one for it,
> this section stays empty until the doctrine the church approves can be published in its own words.

**2. The “To be supplied” list contradicted the vision published above it.**
It listed *“Vision, mission & beliefs”* as not supplied while the three vision aims are quoted in the
Head Pastor's words a few paragraphs earlier. The item is now *“Approved vision, mission & beliefs
statement”*, with a note that the aims are quoted as spoken and that the formal written statement,
the core values and the church's own statement of faith are what is still awaited.

## Editorial sentences — flagged, not changed

These are the site's own descriptive writing rather than supplied facts. They do not assert
doctrine, but the church should confirm it is happy with them:

- Hero: “A house of overcomers, built on the Word.” and “a family of believers in Ghana and across
  the nations, gathered around the confession that we are more than conquerors through Christ.”
  (echoes the motto and Romans 8:37).
- Section intros such as “The vision of Overcomers Embassy Church International, in the Head
  Pastor's own words.”

## Confirmed absent

No mission statement, no church history, no pastor biography, no branch addresses, no postal
address and no statement of faith are published anywhere on the page. Each is either labelled
as not supplied or simply not shown.
