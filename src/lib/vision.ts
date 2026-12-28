/**
 * What the Head Pastor actually said about vision, and what may be published.
 *
 * Every string in this file is traceable to the Head Pastor's recording. The
 * recording itself was not supplied as an audio file to this project — only
 * timestamped excerpts were — so nothing here paraphrases a passage that was not
 * written down. See `docs/content/head-pastor-recording-review.md` for the full
 * review: the excerpts, the unclear expressions, the proposed readings, and what
 * still needs his approval.
 *
 * Three rules this module exists to enforce:
 *
 *   1. His words are preserved for traceability. Where the church owner has
 *      approved a rephrasing, the approved wording is what the public site and
 *      the Church Assistant publish, while the original recorded phrase stays
 *      here as the source of record.
 *   2. No mission statement is manufactured. The recording does not contain a
 *      separate one, so the site says so.
 *   3. Sentences that describe one initiative (the Teaching Academy) are not
 *      promoted to statements about the whole church.
 */

export const VISION_SOURCE = {
  /** Shown beside the vision so a reader knows where it came from. */
  attribution: "From the Head Pastor's own words, recorded for the church",
  recording: "Vision segment, approximately 0:00–0:51",
} as const;

export type VisionAim = {
  /** Exactly as recorded. Kept as the source of record for traceability. */
  spoken: string;
  /**
   * The wording the public site publishes, where the church owner has approved a
   * rephrasing. `null` means the recorded phrase is published as it stands.
   */
  editorial: string | null;
  /** True when the sense is not settled and the Head Pastor must confirm it. */
  awaitingConfirmation: boolean;
  note?: string;
};

/** The wording a visitor reads: the approved rephrasing, or the recorded phrase. */
export function visionPublicWording(aim: VisionAim): string {
  return aim.editorial ?? aim.spoken;
}

export const VISION_AIMS: VisionAim[] = [
  {
    spoken: "To equip people into ministry",
    editorial: null,
    awaitingConfirmation: false,
  },
  {
    spoken: "To raise global leaders",
    editorial: null,
    awaitingConfirmation: false,
  },
  {
    spoken: "To make the hopeless hope",
    /*
     * The recorded phrase is not standard English. The church owner has since
     * authorised the rephrasing below as the public wording, so the site and the
     * Church Assistant publish "To bring hope to the hopeless." while the
     * original phrase stays here as the source of record.
     */
    editorial: "To bring hope to the hopeless.",
    awaitingConfirmation: false,
    note:
      "Published as “To bring hope to the hopeless.”, the wording the church owner authorised. The recorded phrase “To make the hopeless hope” is retained above for source traceability.",
  },
];

/**
 * The ministry medium named in the recording, approximately 0:51–1:40.
 *
 * "The Word of Faith" is published as the description of the ministry's medium.
 * It is deliberately NOT presented as a statement of faith: the church has not
 * supplied a doctrinal declaration, and inferring one from this phrase would be
 * inventing doctrine.
 */
export const MINISTRY_MEDIUM = {
  name: "The Word of Faith",
  spoken: "The Word of Faith",
  repeatedExpression: "Where the empowerment will take over by the Word of Faith",
  repeatedExpressionNote:
    "This is his repeated expression, kept as spoken. Its exact intended wording and use are awaiting confirmation.",
  status: "provisional" as const,
} as const;

/**
 * The recording does not contain a separate mission statement. This constant
 * exists so that fact is stated rather than filled in with a made-up sentence.
 */
export const MISSION_STATEMENT = null;

export const MISSION_NOTE =
  "The recording does not give a separate mission statement, so none is published. The vision aims above are his own words; a mission statement will be added only when he supplies or approves it.";

/**
 * A sentence from the recording that belongs to a specific initiative, not to the
 * whole church. It is recorded here so the Teaching Academy can use it once the
 * Head Pastor confirms its scope — and so nobody assigns it to the church at
 * large in the meantime.
 */
export const ACADEMY_SCOPE_LINE = {
  spoken: "Your talents are sharpened and your dreams are transformed into a profitable career",
  intendedFor: "Teaching Academy / initiative-level content",
  confirmed: false,
} as const;
