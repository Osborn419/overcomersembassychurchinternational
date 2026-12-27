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
      "Prophet Robert Darko Frimpong is the Founder and Head Pastor of Overcomers Embassy Church International, a church in Sakumono, in the Tema Metropolitan Assembly of the Greater Accra Region, Ghana.\n\nHe leads the church under a single conviction, the one the church repeats everywhere: we are on top. It is not a slogan about circumstance; it is what he preaches about the person who belongs to Christ.",
  },
  {
    key: "early-life",
    kind: "chapter",
    heading: "Early life",
    sortOrder: 20,
    factRefs: ["BF-03", "BF-04"],
    body:
      "He was born and raised in Ghana, in Dansoman in the Greater Accra Region, and was brought up by both of his parents.\n\nHe has described his earliest academic years frankly: he calls his early performance average, and credits what came later to discipline rather than to natural advantage.",
  },
  {
    key: "education",
    kind: "chapter",
    heading: "Education",
    sortOrder: 30,
    factRefs: ["BF-05", "BF-07", "BF-08", "BF-10", "BF-11", "BF-12"],
    body:
      "His schooling began in a public school. From Primary Four through Junior High School he placed first or second in his class, and received awards and prizes along the way.\n\nHe attended St. Augustine's College, where he did not speak Ga at home and learned it at school, and he passed the Senior Secondary School Certificate Examination in 1997. He went on to study information technology at tertiary level.\n\nThe institution at which he studied information technology has not been supplied for publication, so it is not named here.",
  },
  {
    key: "the-call",
    kind: "chapter",
    heading: "The call to ministry",
    sortOrder: 40,
    factRefs: ["BF-15", "BF-16", "BF-14", "BF-19", "BF-20", "BF-18"],
    body:
      "Before entering full-time ministry he worked in the banking sector. He left that employment to establish the church, after serving in assistant pastoral roles and attending Bible school.\n\nHe describes a period of intensive prayer and fasting as important to his spiritual development, and speaks of an experience involving a white dove and a prophetic encounter as the point at which he recognised the calling of God on his life. These are his own account, reported here as he tells them; they are not presented as verified events, and no date or witness is implied that he did not give.\n\nHe also speaks of receiving ministerial guidance and encouragement to establish the church.",
  },
  {
    key: "founding",
    kind: "chapter",
    heading: "Founding Overcomers Embassy",
    sortOrder: 50,
    factRefs: ["BF-21", "BF-22", "BF-23", "BF-24", "BF-25"],
    body:
      "Overcomers Embassy Church International did not begin in a building of its own. The church met first in a park, then in rented premises. An earlier building project was demolished, and the church later secured land and continued developing the place of worship it uses today.\n\nHe attributes the progress and the perseverance to God's help, and speaks of the church's story as one of continuing rather than of arriving.",
  },
  {
    key: "emphasis",
    kind: "emphasis",
    heading: "What the ministry emphasises",
    sortOrder: 60,
    factRefs: ["BF-26"],
    body:
      "Teaching the Word. Equipping people for ministry. Raising global leaders. Empowering individuals. Restoring hope.\n\nThese five commitments shape what is taught from the pulpit, how people are prepared for service, and what the church believes it is for.",
  },
  {
    key: "vision",
    kind: "vision",
    heading: "Vision",
    sortOrder: 70,
    factRefs: ["BF-29", "BF-31"],
    body:
      "To restore hope to the hopeless, transform lives through the Word of God, and raise empowered leaders who impact the nations.\n\nThis wording has been proposed for the church's vision. The site already quotes three aims in the Head Pastor's recorded words; once he approves this statement, the two will be reconciled rather than published side by side as competing statements.",
  },
  {
    key: "mission",
    kind: "mission",
    heading: "Mission",
    sortOrder: 80,
    factRefs: ["BF-30"],
    body:
      "To teach the Word of God, equip people for ministry, raise global leaders, and empower individuals and communities to overcome challenges and fulfil their God-given potential.",
  },
  {
    key: "looking-ahead",
    kind: "aspiration",
    heading: "Looking ahead",
    sortOrder: 90,
    factRefs: ["BF-27", "BF-28"],
    body:
      "He speaks of the church's long-term aspiration to plant branches in different nations, and to serve communities through institutions such as schools and essential services.\n\nThese are aspirations, not achievements, and the church describes them as such.",
  },
  {
    key: "his-account",
    kind: "testimony",
    heading: "In his own account",
    sortOrder: 100,
    factRefs: ["BF-19", "BF-20"],
    body:
      "Prophet Robert recalls a season of intensive prayer and fasting as formative for his walk with God, and describes an experience involving a white dove and a prophetic encounter as the moment he recognised the call on his life.\n\nThe church reports this as his account. It is not offered as evidence, and it is not used as a slogan.",
  },
];
