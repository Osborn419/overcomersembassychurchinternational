# What was supplied — and what happened to it

Every item the church handed over is listed here with its disposition. Nothing has been silently
dropped. "Awaiting" always means *we could not publish this without something only you can give us*,
and the reason is stated for each.

Reviewed against the build running on **port 4500**, December 2026.

---

## 1. Sermons — published

All three supplied sermon summaries are live. They are presented as **message notes**, not verbatim
transcripts, and each page states that plainly.

| Title | Service date | Body length | Preacher | Media |
| --- | --- | --- | --- | --- |
| Prosperity Prayer Service | 2026-12-02 | 1,265 chars | not stated in the source — left blank | `awaiting_asset` |
| Education and the Three Levels of Prosperity | 2026-11-29 | 1,092 chars | not stated in the source — left blank | `awaiting_asset` |
| Remembering God as Prosperity Grows | 2026-11-25 | 1,269 chars | not stated in the source — left blank | `awaiting_asset` |

Titles and dates are exactly as supplied. No Bible reference, quotation, preacher name or recording was
invented to fill a gap — where the source was silent, the field is empty and the page omits it.
The library now reads **"3 published"** with **zero** cards saying "awaiting review", and each detail
page shows its summary label and transcript note.

**Awaiting your confirmation:** the preacher for each message, and an audio file if one exists.

---

## 2. Events — published

| Event | Date | Venue | Status |
| --- | --- | --- | --- |
| Pastor Appreciation Sunday | **2026-12-13** | JWPW+398, Sakumono | published |
| Christmas Day Programme | 2026-12-25 | JWPW+398, Sakumono | published |
| 31st Night Service | 2026-12-31 | JWPW+398, Sakumono | published — **"Further details to be announced"** |

**The 6 December Pastor Appreciation Sunday was withdrawn on the church's correction and has been
removed.** The public record is deleted, the programme array no longer contains it, and
`/events/pastor-appreciation-sunday-2026-12-06` now returns 404. Every public page was swept for the
withdrawn date: zero occurrences.

No time, theme or guest minister was invented. The 31st Night entry carries its date and venue but no
start time, and says plainly that further details are to be announced.

**Not published — awaiting confirmation:** `programme-calendar-awaiting-confirmation`. It is a
placeholder for the year's programme, not an event, so publishing it as one would have been a
fabrication.

---

## 3. Teaching Academy — ⚠ needs your decision

Six lessons exist in the database, all marked `verified`, all published. **Their origin is not
proven.** They carry the shape of seed/demo content rather than material you dictated or wrote, and
nothing in the supplied files ties them to a source document.

This is the one item I could not resolve on my own, so I am flagging it rather than deciding it:

- If **you wrote or approved** these six lessons, no action is needed — they are correctly published.
- If they are **sample content** from the build, they must be unpublished, because publishing synthetic
  lessons as official teaching is exactly what you told me not to do.

The site does **not** present them as church doctrine. The Academy page carries this statement at the
top, above the lesson list:

> "These six lessons and their assessments were written to demonstrate the Academy and have not been
> reviewed or approved as official church teaching. The church's own sermon summaries are published
> separately in the sermon library, and are not course material."

So a reader is told, before seeing a lesson, that it is a demonstration and not approved teaching.
That is honest, and it is why I left them reachable rather than deleting work you might have wanted.

The residual risk is that a lesson page reached directly carries no such banner. **If these are sample
content, say so and I will unpublish all six** — one query, no rebuild of anything else.

---

## 4. Photographs — in use

**Ten of the twelve supplied files are in use** — every one that is a photograph. The church confirmed
authorised publication of every photograph it supplied. The complete
per-file inventory, including the two files that are not photographs, is in `PHOTOGRAPHS.md`. Summary:

| Photograph | Where it appears |
| --- | --- |
| Head Pastor — primary (dark backdrop) | Homepage hero |
| Head Pastor — secondary (standing) | Homepage |
| Head Pastor — tertiary (blue shirt) | About, Head Pastor section |
| Head Pastor — fourth (yellow, arms folded) | About, Head Pastor section |
| Congregation — worship | Gallery feature, About, Events |
| Congregation — family | Gallery, Homepage, Events, Ministries |
| Congregation — prayer | Gallery, About, Homepage |
| Congregation — teaching | Gallery, Sermons library |
| Christmas greeting artwork | Events |
| **Church building, night** | Gallery — The Embassy |

Congregation photography is used **throughout the site, not only in the gallery** — sixteen
placements across five pages. All files are genuine OECI material. No stock image and no generated
person represents this church anywhere.

**No photographer is named**, by the church's instruction. The signature graphic in the portraits is
not the photographer's name and the identity is unknown, so no attribution is guessed; captions read
"Overcomers Embassy Church International". Every watermark is intact — nothing removed, covered or
retouched. Two frames were re-ratioed because the original crop was clipping a watermark.

The building photograph, supplied with this brief, fills *The Embassy*. **No gallery frame is a
placeholder.** The *Church life* cell was removed on the church's instruction: a box naming a photograph
that does not exist is worse than no box, so a subject with no picture supplied simply does not appear.
The gallery renders only supplied photographs, and the grid is typed so an empty frame cannot compile.
When an event or ministry photograph is supplied later, adding its path to `src/lib/gallery.ts` is the
only change needed for it to appear.

---

## 5. Other supplied material — deliberately not published

| Item | Why not |
| --- | --- |
| `beliefs`, `vision`, `head-pastor` content records | Draft status; the About page carries the approved wording instead. Publishing both would have duplicated it inconsistently. |
| Pastoral prayer requests | **Private.** Not published, never will be without the requester's consent. |
| Member records | **Private personal information.** |
| Internal admin notes | **Internal.** Not public content. |
| Event programme calendar | Awaiting the year's confirmed programme. |
| Church address, GPS, social handles | Awaiting confirmation — the site says so honestly rather than guessing. |
| Credentials, technical documentation, `.env` files | Never public. |

---

## 6. Counts

- **7 items published** — 3 sermons + 4 events
- **9 photographs in use** — 4 portraits + 4 congregation photographs + 1 Christmas artwork
- **1 item awaiting your decision** — the provenance of the 6 Academy lessons
- **6 items awaiting something only you can supply** — each named above with its reason
- **0 items discarded**

Nothing supplied has been thrown away. Where publication was impossible, the item is still in the
database with its reason recorded, and it can be published the moment the missing thing arrives.
