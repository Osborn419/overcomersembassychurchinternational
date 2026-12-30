/**
 * The biography's publication rules, as pure functions.
 *
 * The Head Pastor's biography is the one part of the site where a plausible-sounding
 * sentence is a real risk: it would put unverified claims about a living person in
 * front of the world under the church's name. So the rules are explicit and are
 * enforced here, in the server actions and in SQL:
 *
 *   supplied → verified → approved → published
 *
 * First publication never skips a step. Once a section is live, an authorised
 * Content Admin may maintain it in place; that edit is versioned and audited without
 * taking the biography offline. A change to an unapproved section returns it to
 * `supplied`, and unpublishing returns it to `approved`. Only `published`
 * sections are ever rendered on the public site.
 */

export const BIO_STATES = [
  {
    value: "supplied",
    label: "Supplied — drafted, not checked",
    public: false,
    description: "Written from material the church supplied. Not checked against the person or the record.",
  },
  {
    value: "verified",
    label: "Verified — checked with him or the record",
    public: false,
    description: "The person or record that settles it has confirmed the wording is accurate.",
  },
  {
    value: "approved",
    label: "Approved — the Head Pastor approved this exact wording",
    public: false,
    description: "Approved for publication, but not live yet.",
  },
  {
    value: "published",
    label: "Published — live on the site",
    public: true,
    description: "Approved wording that is live, with the approving revision recorded.",
  },
] as const;

export type BioState = (typeof BIO_STATES)[number]["value"];

export const BIO_KINDS = [
  { value: "chapter", label: "Chapter" },
  { value: "vision", label: "Vision statement" },
  { value: "mission", label: "Mission statement" },
  { value: "emphasis", label: "Ministry emphasis" },
  { value: "testimony", label: "Personal testimony" },
  { value: "aspiration", label: "Looking ahead" },
] as const;

export type BioKind = (typeof BIO_KINDS)[number]["value"];

export function isBioState(value: string): value is BioState {
  return BIO_STATES.some((entry) => entry.value === value);
}

export function isBioKind(value: string): value is BioKind {
  return BIO_KINDS.some((entry) => entry.value === value);
}

export function stateLabel(value: string): string {
  return BIO_STATES.find((entry) => entry.value === value)?.label ?? value;
}

/** Only published wording is public. Everything else is internal. */
export function isPublicState(value: string): boolean {
  return value === "published";
}

/**
 * The next state an editor may move to. `approved` and `published` are separate on
 * purpose: approval is the Head Pastor's decision, publication is the church's
 * decision to make it live, and the gap between them is where a last check happens.
 */
export function nextState(current: BioState): BioState | null {
  switch (current) {
    case "supplied":
      return "verified";
    case "verified":
      return "approved";
    case "approved":
      return "published";
    default:
      return null;
  }
}

export function canVerify(current: BioState): boolean {
  return current === "supplied";
}

export function canApprove(current: BioState): boolean {
  return current === "verified";
}

export function canPublishSection(current: BioState): boolean {
  return current === "approved";
}

/**
 * An authorised Content Admin may maintain wording that is already public.
 * Editing a live section therefore keeps it live; editing anything not yet
 * published returns it to the supplied state and keeps the first-publication
 * approval workflow intact.
 */
export function stateAfterEdit(current: BioState): BioState {
  return current === "published" ? "published" : "supplied";
}

/**
 * A section may not be published while it cites a fact the register marks blocked
 * (an unnamed institution, a missing date, a third party who has not agreed to be
 * named). This is the check that stops a well-meaning editor publishing a claim the
 * church cannot yet stand behind.
 */
export function blockedFactsFor(refs: string[], blockedCodes: string[]): string[] {
  return refs.filter((ref) => blockedCodes.includes(ref));
}

export function publishBlockedReason(refs: string[], blockedCodes: string[]): string | null {
  const blocked = blockedFactsFor(refs, blockedCodes);
  if (blocked.length === 0) return null;
  return `Resolve these facts first: ${blocked.join(", ")}. A section that cites a blocked fact cannot be published.`;
}

export type SectionLike = {
  id: string;
  key: string;
  kind: string;
  heading: string;
  body: string;
  sortOrder: number;
  state: BioState;
  factRefs: string[];
  approvedAt: string | null;
  publishedAt: string | null;
};

/** Public sections, in the order the Head Pastor approved. */
export function publicSections<T extends SectionLike>(sections: T[]): T[] {
  return sections
    .filter((section) => section.state === "published")
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

/** Group published sections so the page can lead with the story, not the statements. */
export function groupForPage<T extends SectionLike>(sections: T[]): {
  chapters: T[];
  statements: T[];
} {
  const published = publicSections(sections);
  return {
    chapters: published.filter((section) => section.kind === "chapter" || section.kind === "testimony" || section.kind === "aspiration"),
    statements: published.filter((section) => section.kind === "vision" || section.kind === "mission" || section.kind === "emphasis"),
  };
}

export function validateSectionInput(input: { heading: string; body: string; kind: string }) {
  const errors: Record<string, string> = {};
  if (input.heading.trim().length < 3) errors.heading = "Give the section a heading.";
  if (input.heading.trim().length > 120) errors.heading = "Keep the heading under 120 characters.";
  if (input.body.trim().length < 80) errors.body = "A biography section needs at least a paragraph.";
  if (input.body.trim().length > 6000) errors.body = "Keep the section under 6000 characters.";
  if (!isBioKind(input.kind)) errors.kind = "Choose what kind of section this is.";
  return errors;
}

/** A simple slug for a new section key; stable once created. */
export function sectionKeyFrom(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}
