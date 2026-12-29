# Head Pastor's recording — transcript and official-content review

**Status:** provisional. Published vision wording awaits the Head Pastor's confirmation of two points (see §6).
**Source:** the Head Pastor's own recording, supplied to this project as **timestamped excerpts only**.
**Reviewed:** 2026-12-13.

---

## 1. What this review is based on — stated plainly

No audio or video file of the recording exists in this project's workspace, in the
repository, or in the deployment environment. It was searched for before this
document was written. What was supplied is a set of timestamped excerpts.

Therefore:

- The transcript below is **partial**. It is a faithful record of the passages that
  were supplied, not a word-for-word transcript of the whole recording.
- Nothing has been reconstructed "from memory" or from what a church vision
  usually sounds like. Where the recording is not represented in the excerpts,
  this document says so rather than filling the gap.
- If the audio is supplied later, this document should be replaced with a full
  transcript and every quotation re-checked against it. The published pages read
  from `src/lib/vision.ts`, so a correction is a one-file change.

## 2. Excerpt log (as supplied)

| Timecode | Segment | What was supplied |
| --- | --- | --- |
| ≈ 0:00 – 0:51 | **Vision** | Three aims: (1) to equip people into ministry, (2) to raise global leaders, (3) "to make the hopeless hope" |
| ≈ 0:51 – 1:40 | **Ministry medium** | "The Word of Faith"; the repeated expression "Where the empowerment will take over by the Word of Faith" |
| not timecoded | **Initiative-level sentence** | "Your talents are sharpened and your dreams are transformed into a profitable career" — scope not stated in the excerpt |
| after 1:40 | — | Not vision content. The subsequent conversation concerned the website, IT, the Teaching Academy, quizzes and administration, and is not evidence about the church's vision. |

## 3. Transcript (partial, verbatim where supplied)

> **≈ 0:00 – 0:51 — Vision**
>
> … to equip people into ministry … to raise global leaders … to make the hopeless hope …

> **≈ 0:51 – 1:40 — Ministry medium**
>
> … The Word of Faith … where the empowerment will take over by the Word of Faith …

> **(no timecode) — Initiative sentence**
>
> … Your talents are sharpened and your dreams are transformed into a profitable career …

Ellipses mark passages the excerpts do not cover. No wording has been added
between them.

## 4. Cleaned editorial wording (used on the site)

Only two transformations are made, and neither changes his meaning:

| Spoken | Editorial | Where it is used |
| --- | --- | --- |
| "to equip people into ministry" | **To equip people into ministry** | About → Vision, aim 1 |
| "to raise global leaders" | **To raise global leaders** | About → Vision, aim 2 |
| "to make the hopeless hope" | **To bring hope to the hopeless.** (authorised by the church owner; the recorded phrase is retained in `src/lib/vision.ts` for traceability) | About → Vision, aim 3; Church Assistant |
| "The Word of Faith" | **The Word of Faith** | About → Vision, "The ministry medium" |
| "Where the empowerment will take over by the Word of Faith" | Quoted, unaltered | About → Vision, under the ministry medium |

## 5. Unclear expressions

| Expression | Why it is unclear | What was done |
| --- | --- | --- |
| "to make the hopeless hope" | Not standard English. It could mean "to give hope to the hopeless", "to make the hopeless into hopeful people", or "to make hope where there was none". The excerpt does not settle it. | **Resolved.** The church owner authorised the rephrasing "To bring hope to the hopeless." The public site and the Church Assistant publish that wording; the recorded phrase remains in `src/lib/vision.ts` as the source of record. |
| "Where the empowerment will take over by the Word of Faith" | The grammar is ambiguous ("take over" what, and "by" or "through"?). It may be a slogan with deliberate phrasing, which must not be "corrected". | Quoted exactly, marked as his repeated expression, wording awaiting confirmation. |
| "Your talents are sharpened and your dreams are transformed into a profitable career" | Clearly about a training/teaching outcome. It does not state whether it describes the church, the Teaching Academy, or another initiative. | **Not used on any church-wide page.** Recorded in `src/lib/vision.ts` as Academy-scope, unconfirmed. |

## 6. Points requiring the Head Pastor's approval

1. ~~**Aim 3.**~~ **Resolved.** The church owner authorised "To bring hope to the
   hopeless." as the public wording; the recorded phrase is preserved internally.
2. **His repeated expression.** Is "Where the empowerment will take over by the
   Word of Faith" to be published as a slogan, and in exactly this wording?
3. **"The Word of Faith".** Confirm it describes the ministry's medium, not a
   statement of faith. The site currently treats it as the former only.
4. **A mission statement.** None appears in the excerpts. If one exists, it needs
   to be supplied; it will not be composed by this project.
5. **Scope of the Academy sentence.** Confirm it belongs to the Teaching Academy
   (or another initiative) before it is used anywhere.

## 7. What was published, and what was withheld

| Section | Published | Withheld / not published |
| --- | --- | --- |
| About → Vision | The three aims (aim 3 in the owner-approved wording); "The Word of Faith"; his repeated expression; an explicit statement that no separate mission statement has been given | Any invented mission statement; any wording for aim 3 other than the authorised version |
| About → What We Believe | Unchanged. The church's statement of faith has still not been supplied. | Any doctrinal declaration inferred from "The Word of Faith" |
| Teaching Academy | Unchanged | The "talents … profitable career" sentence, until its scope is confirmed |
| Assistant knowledge | The aims, the ministry medium and the repeated expression, with instructions not to compose a mission statement | Any history, biography or doctrine the church has not supplied |
| Earlier "working expression" text | Replaced on the About page by his own words | The generic working expression is no longer rendered |

The earlier seed content for the vision page described itself as a working
expression, not the church's words. It has been superseded by this source and is
not displayed while that page remains a placeholder; if the church later publishes
its own approved statement in the admin area, that statement is displayed beneath
his quoted aims.
