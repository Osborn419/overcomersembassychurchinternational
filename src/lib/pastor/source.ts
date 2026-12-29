/**
 * The supplied source material for the Head Pastor's biography, transcribed from
 * `docs/reviews/biography/SUPPLIED-FACTS.md` without embellishment.
 *
 * Two lists:
 *
 *   • `BIOGRAPHY_FACTS` — every supplied fact (BF-01…BF-31) with the state it has
 *     actually reached. Each starts at "supplied": drafted from material the church
 *     gave us, not yet checked with him. Nothing here is invented; where the source
 *     said a name, date or institution was not supplied, the fact is marked
 *     `blocked` and the draft wording leaves the gap visibly empty rather than
 *     filling it.
 *
 *   • `DRAFT_SECTIONS` — the structured biography written from those facts. It is a
 *     *draft for approval*, not published text. Sections that depend on blocked facts
 *     cite them, which is what stops them being published until the fact is settled.
 *
 * Rule obeyed throughout: no first-person quotation is manufactured. His religious
 * experience is reported in the third person ("he describes…"), attributed to him, and
 * never presented as verified fact.
 */

export type FactSeed = {
  code: string;
  label: string;
  detail: string;
  /** True when the source said a detail a reader would immediately ask for is missing. */
  blocked?: boolean;
  /** What has to happen before this may appear publicly. */
  publicNote?: string;
};

export type SectionSeed = {
  key: string;
  kind: "chapter" | "vision" | "mission" | "emphasis" | "testimony" | "aspiration";
  heading: string;
  body: string;
  sortOrder: number;
  factRefs: string[];
};

export const BIOGRAPHY_FACTS: FactSeed[] = [
  { code: "BF-01", label: "Full name", detail: "Robert Darko Frimpong." },
  {
    code: "BF-02",
    label: "Date of birth",
    detail: "9 September 1978.",
    publicNote: "A public biography need not state a birth date; his preference decides.",
  },
  { code: "BF-03", label: "Place of birth", detail: "Dansoman, Ghana." },
  { code: "BF-04", label: "Upbringing", detail: "Raised by both parents." },
  { code: "BF-05", label: "Early schooling", detail: "Began at a public school; the school is not named.", blocked: true, publicNote: "Name only if he supplies and approves it." },
  { code: "BF-06", label: "Early academic self-description", detail: "Describes his early academic performance as average.", publicNote: "Self-description; must be attributed to him." },
  { code: "BF-07", label: "Primary Four to JHS Three", detail: "Placed first or second and won awards and prizes; the awards are unnamed." },
  { code: "BF-08", label: "Secondary school", detail: "Attended St. Augustine's College." },
  { code: "BF-09", label: "BECE results", detail: "Ten Grade Ones and one Grade Two in Ga.", publicNote: "Precise grades; publish only if he wants the numbers public." },
  { code: "BF-10", label: "Language", detail: "Did not speak Ga at home; learned it at school." },
  { code: "BF-11", label: "Secondary completion", detail: "Passed the SSSCE in 1997." },
  {
    code: "BF-12",
    label: "Tertiary study",
    detail: "Studied Information Technology at tertiary level; institution, qualification and dates not supplied.",
    blocked: true,
    publicNote: "Blocked until the institution, programme and outcome are named.",
  },
  {
    code: "BF-13",
    label: "Current study",
    detail: "Currently studying at the University of Ghana; programme and status not supplied.",
    blocked: true,
    publicNote: "Blocked until the programme is supplied and he consents to say it.",
  },
  {
    code: "BF-14",
    label: "Bible school",
    detail: "Attended Bible school; name and dates not supplied.",
    blocked: true,
    publicNote: "Blocked until the school is named.",
  },
  {
    code: "BF-15",
    label: "Banking career",
    detail: "Worked in the banking sector before leaving employment to establish OECI; employer and years not supplied.",
    publicNote: "Employer named only with his approval.",
  },
  { code: "BF-16", label: "Assistant pastoral roles", detail: "Served in assistant pastoral roles before establishing the church; churches and dates not supplied." },
  {
    code: "BF-17",
    label: "Spiritual father and mentor",
    detail: "Prophet Emmanuel Badu Kobi, Founder of Glorious Wave Church, described as his spiritual father and mentor.",
    publicNote: "Naming another minister requires his written confirmation and a check that it is welcome.",
  },
  { code: "BF-18", label: "Guidance to establish OECI", detail: "Received ministerial guidance and encouragement to establish the church." },
  { code: "BF-19", label: "Prayer and fasting", detail: "A period of intensive prayer and fasting was important to his spiritual development." },
  {
    code: "BF-20",
    label: "Recognition of the calling",
    detail: "Experiences involving a white dove and a prophetic encounter marked his recognition of the calling.",
    publicNote: "Personal testimony only; his exact wording and approval required.",
  },
  {
    code: "BF-21",
    label: "The church's first home",
    detail: "OECI began in a park without a permanent building; dates and location not supplied.",
    blocked: true,
    publicNote: "Blocked for a timeline; the shape may be described once confirmed.",
  },
  { code: "BF-22", label: "Rented premises", detail: "The church later moved into rented premises." },
  { code: "BF-23", label: "Earlier building project", detail: "An earlier building project was demolished.", publicNote: "Sensitive; wording needs his approval." },
  { code: "BF-24", label: "Land and present building", detail: "The church later secured land and continued developing its present place of worship." },
  { code: "BF-25", label: "Attribution", detail: "He attributes the progress and perseverance to God's help." },
  { code: "BF-26", label: "Ministry emphasis", detail: "Teaching the Word, equipping people for ministry, raising global leaders, empowering individuals, restoring hope." },
  { code: "BF-27", label: "Long-term aspiration", detail: "OECI branches in different nations.", publicNote: "Must read as aspiration, never as an existing fact." },
  { code: "BF-28", label: "Community institutions", detail: "Schools and essential services.", publicNote: "Same: aspiration only." },
  { code: "BF-29", label: "Proposed vision statement", detail: "To restore hope to the hopeless, transform lives through the Word of God, and raise empowered leaders who impact the nations.", publicNote: "Proposed wording; publish only after his approval." },
  { code: "BF-30", label: "Proposed mission statement", detail: "To teach the Word of God, equip people for ministry, raise global leaders, and empower individuals and communities to overcome challenges and fulfil their God-given potential.", publicNote: "Proposed wording; publish only after his approval." },
  { code: "BF-31", label: "Reconciliation with the recorded aims", detail: "The site quotes three aims in his recorded words; if the proposed vision is approved, the two must be reconciled rather than duplicated.", publicNote: "Decision by the Head Pastor." },
];

export const DRAFT_SECTIONS: SectionSeed[] = [
  {
    key: "who-he-is",
    kind: "chapter",
    heading: "Who he is",
    sortOrder: 10,
    factRefs: ["BF-01"],
    body:
      "The supplied church material identifies Prophet Robert Darko Frimpong as the Founder and Head Pastor of Overcomers Embassy Church International. This wording is a supplied draft and has not yet been verified or approved for publication.",
  },
  {
    key: "early-life",
    kind: "chapter",
    heading: "Early life",
    sortOrder: 20,
    factRefs: ["BF-03"],
    body:
      "The supplied account states that Robert Darko Frimpong was born in Dansoman, Ghana. The detail remains unverified and is included here for review, not as approved public wording.",
  },
  {
    key: "education",
    kind: "chapter",
    heading: "Education",
    sortOrder: 30,
    factRefs: ["BF-08", "BF-10", "BF-11"],
    body:
      "The supplied account states that he attended St. Augustine's College, learned Ga at school rather than speaking it at home, and passed the SSSCE in 1997. These details require confirmation before they can be included in a public biography.",
  },
  {
    key: "ministry-preparation",
    kind: "chapter",
    heading: "Ministry preparation",
    sortOrder: 40,
    factRefs: ["BF-15", "BF-16"],
    body:
      "The supplied account says he worked in the banking sector before leaving employment to establish OECI, and that he served in assistant pastoral roles before establishing the church. The employer, dates and names of the churches have not been supplied.",
  },
  {
    key: "ministry-emphasis",
    kind: "emphasis",
    heading: "Ministry emphasis",
    sortOrder: 50,
    factRefs: ["BF-26"],
    body:
      "The supplied material describes the ministry's emphasis as teaching the Word, equipping people for ministry, raising global leaders, empowering individuals and restoring hope. This summary remains subject to confirmation and approval.",
  },
  {
    key: "future-aspirations",
    kind: "aspiration",
    heading: "Looking ahead",
    sortOrder: 60,
    factRefs: ["BF-27", "BF-28"],
    body:
      "The supplied material describes long-term aspirations for OECI branches in different nations and community institutions such as schools and essential services. These are aspirations, not claims that those branches or institutions already exist.",
  },
  {
    key: "vision",
    kind: "vision",
    heading: "Proposed vision",
    sortOrder: 70,
    factRefs: ["BF-29", "BF-31"],
    body:
      "Proposed vision statement: To restore hope to the hopeless, transform lives through the Word of God, and raise empowered leaders who impact the nations. This is a draft proposal only, not an approved OECI vision statement. The site already quotes three aims in the Head Pastor's recorded words; those aims must be reconciled by him before any formal vision statement is published.",
  },
  {
    key: "mission",
    kind: "mission",
    heading: "Proposed mission",
    sortOrder: 80,
    factRefs: ["BF-30"],
    body:
      "Proposed mission statement: To teach the Word of God, equip people for ministry, raise global leaders, and empower individuals and communities to overcome challenges and fulfil their God-given potential. This wording is a draft proposal only and has not been approved as OECI's formal mission statement.",
  },
  {
    key: "his-account",
    kind: "testimony",
    heading: "Personal testimony — draft summary",
    sortOrder: 90,
    factRefs: ["BF-19", "BF-20"],
    body:
      "Prophet Robert recalls a period of intensive prayer and fasting as important to his spiritual development. He also describes experiences involving a white dove and a prophetic encounter as part of his recognition of his calling. These are supplied recollections, not independently verified events. This is a draft summary of a personal testimony; the Head Pastor must confirm the exact wording and approve it before publication. It is not evidence or a slogan.",
  },
];
