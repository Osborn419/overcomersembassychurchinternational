/**
 * The Head Pastor's first-publication biography package.
 *
 * This package contains only facts already in the production fact register as
 * verified, unblocked and publishable. It deliberately omits personal details
 * whose institution, dates, consent or wording has not been supplied, and it
 * does not turn the proposed mission statement into an official church policy.
 *
 * The Super Admin reviews this exact copy and confirms the Head Pastor's approval
 * before the one-time publication action writes it to the public biography.
 */
import type { BioKind } from "./state";

export type FirstPublicationSection = {
  key: string;
  kind: BioKind;
  heading: string;
  sortOrder: number;
  factRefs: readonly string[];
  body: string;
};

export const FIRST_PUBLICATION_PACKAGE: readonly FirstPublicationSection[] = [
  {
    key: "who-he-is",
    kind: "chapter",
    heading: "Who he is",
    sortOrder: 10,
    factRefs: ["BF-01"],
    body:
      "Prophet Robert Darko Frimpong is the Founder and Head Pastor of Overcomers Embassy Church International (OECI), based in Sakumono, within the Tema Metropolitan Assembly of Ghana’s Greater Accra Region. He leads the church under its motto: WE ARE ON TOP.",
  },
  {
    key: "early-life",
    kind: "chapter",
    heading: "Early life",
    sortOrder: 20,
    factRefs: ["BF-03", "BF-04", "BF-06"],
    body:
      "He was born in Dansoman, Ghana, and was raised by both parents. He has described his early academic performance as average.",
  },
  {
    key: "education",
    kind: "chapter",
    heading: "Education",
    sortOrder: 30,
    factRefs: ["BF-07", "BF-08", "BF-10", "BF-11"],
    body:
      "From Primary Four through Junior High School, he placed first or second in his class and received awards and prizes. He attended St. Augustine’s College, where he learned Ga at school rather than speaking it at home, and completed his secondary education after passing the SSSCE in 1997.",
  },
  {
    key: "ministry-preparation",
    kind: "chapter",
    heading: "Preparation for ministry",
    sortOrder: 40,
    factRefs: ["BF-15", "BF-16", "BF-18", "BF-22", "BF-24"],
    body:
      "Before establishing OECI, he worked in the banking sector and served in assistant pastoral roles. He also received ministerial guidance and encouragement as he prepared to establish the church. OECI’s journey has included a period in rented premises and the later securing of land for the continued development of its present place of worship.",
  },
  {
    key: "ministry-emphasis",
    kind: "emphasis",
    heading: "Ministry emphasis",
    sortOrder: 50,
    factRefs: ["BF-26"],
    body:
      "His ministry emphasises teaching the Word of God, equipping people for ministry, raising global leaders, empowering individuals and restoring hope.",
  },
  {
    key: "future-aspirations",
    kind: "aspiration",
    heading: "Looking ahead",
    sortOrder: 60,
    factRefs: ["BF-27", "BF-28"],
    body:
      "His long-term aspirations for OECI include establishing branches in different nations and serving communities through institutions such as schools and essential services. These are future aspirations, not claims that those branches or institutions already exist.",
  },
  {
    key: "vision",
    kind: "vision",
    heading: "Vision",
    sortOrder: 70,
    factRefs: ["BF-29", "BF-31"],
    body:
      "To restore hope to the hopeless, transform lives through the Word of God, and raise empowered leaders who impact the nations.\\n\\nThis vision is expressed through three core aims: to equip people into ministry, to raise global leaders, and to bring hope to the hopeless.",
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
    key: "his-account",
    kind: "testimony",
    heading: "His personal account",
    sortOrder: 90,
    factRefs: ["BF-19", "BF-20"],
    body:
      "In his personal account of his calling, Prophet Robert describes a season of intensive prayer and fasting as formative in his spiritual development. He also recounts experiences involving a white dove and a prophetic encounter as part of recognising God’s call on his life. This is presented as his personal testimony.",
  },
] as const;

export const FIRST_PUBLICATION_FACT_CODES = [
  ...new Set(FIRST_PUBLICATION_PACKAGE.flatMap((section) => [...section.factRefs])),
] as const;
