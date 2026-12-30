/**
 * Tests for the biography: the state machine, the source material's integrity, and
 * the server-side guard on every action.
 *
 * The two risks these tests exist for:
 *   1. unapproved wording about a living person reaching the public page;
 *   2. a draft that quietly invents a detail the church never supplied (a date, a
 *      school, a quotation) or names a third party who has not agreed to it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  canApprove,
  canPublishSection,
  canVerify,
  groupForPage,
  isPublicState,
  nextState,
  publishBlockedReason,
  publicSections,
  sectionKeyFrom,
  stateAfterEdit,
  validateSectionInput,
  type SectionLike,
} from "./state";
import { BIOGRAPHY_FACTS, DRAFT_SECTIONS } from "./source";

const section = (overrides: Partial<SectionLike> = {}): SectionLike => ({
  id: "s1",
  key: "who-he-is",
  kind: "chapter",
  heading: "Who he is",
  body: "Body",
  sortOrder: 10,
  state: "supplied",
  factRefs: [],
  approvedAt: null,
  publishedAt: null,
  ...overrides,
});

/* ------------------------------------------------------------ state machine */

test("the biography advances one step at a time", () => {
  assert.equal(nextState("supplied"), "verified");
  assert.equal(nextState("verified"), "approved");
  assert.equal(nextState("approved"), "published");
  assert.equal(nextState("published"), null);
});

test("each step has its own permission gate", () => {
  assert.equal(canVerify("supplied"), true);
  assert.equal(canVerify("verified"), false);
  assert.equal(canApprove("verified"), true);
  assert.equal(canApprove("supplied"), false);
  assert.equal(canPublishSection("approved"), true);
  assert.equal(canPublishSection("verified"), false);
});


test("editing a live biography section keeps it published while unpublished content stays private", () => {
  assert.equal(stateAfterEdit("published"), "published");
  assert.equal(stateAfterEdit("approved"), "supplied");
  assert.equal(stateAfterEdit("verified"), "supplied");
  assert.equal(stateAfterEdit("supplied"), "supplied");
});

test("only published wording is public", () => {
  assert.equal(isPublicState("published"), true);
  for (const state of ["supplied", "verified", "approved"]) {
    assert.equal(isPublicState(state), false);
  }
  const sections = [
    section({ id: "a", state: "supplied" }),
    section({ id: "b", state: "published", sortOrder: 20 }),
  ];
  assert.deepEqual(publicSections(sections).map((row) => row.id), ["b"]);
});

test("a section citing a blocked fact cannot be published", () => {
  assert.equal(publishBlockedReason(["BF-01"], ["BF-12"]), null);
  const reason = publishBlockedReason(["BF-01", "BF-12", "BF-14"], ["BF-12", "BF-14"]);
  assert.match(String(reason), /BF-12/);
  assert.match(String(reason), /BF-14/);
});

test("the page leads with chapters and keeps statements separate", () => {
  const { chapters, statements } = groupForPage([
    section({ id: "1", kind: "chapter", state: "published", sortOrder: 10 }),
    section({ id: "2", kind: "vision", state: "published", sortOrder: 20 }),
    section({ id: "3", kind: "testimony", state: "published", sortOrder: 30 }),
    section({ id: "4", kind: "mission", state: "published", sortOrder: 40 }),
  ]);
  assert.deepEqual(chapters.map((row) => row.id), ["1", "3"]);
  assert.deepEqual(statements.map((row) => row.id), ["2", "4"]);
});

test("a section needs a heading, a paragraph and a known kind", () => {
  const errors = validateSectionInput({ heading: "Hi", body: "short", kind: "nonsense" });
  assert.ok(errors.heading);
  assert.ok(errors.body);
  assert.ok(errors.kind);
  assert.deepEqual(
    validateSectionInput({ heading: "Who he is", body: "x".repeat(120), kind: "chapter" }),
    {},
  );
});

test("section keys are stable, readable slugs", () => {
  assert.equal(sectionKeyFrom("Who he is"), "who-he-is");
  assert.equal(sectionKeyFrom("  Early life & schooling! "), "early-life-schooling");
});

/* --------------------------------------------------------- source integrity */

const factCodes = new Set(BIOGRAPHY_FACTS.map((fact) => fact.code));

test("every fact a section relies on exists in the register", () => {
  for (const draft of DRAFT_SECTIONS) {
    for (const ref of draft.factRefs) {
      assert.ok(factCodes.has(ref), `${draft.key} cites unknown fact ${ref}`);
    }
  }
});

test("the facts the source marked unresolved are still flagged as blocked", () => {
  for (const code of ["BF-12", "BF-13", "BF-14", "BF-21"]) {
    const fact = BIOGRAPHY_FACTS.find((entry) => entry.code === code);
    assert.ok(fact, `${code} must exist`);
    assert.equal(fact.blocked, true, `${code} must stay blocked until the missing detail is supplied`);
  }
});

test("no draft invents a personal detail the church did not supply", () => {
  const all = DRAFT_SECTIONS.map((draft) => draft.body).join("\n");
  // The date of birth is supplied but deliberately not written into the biography.
  assert.doesNotMatch(all, /9 September 1978/);
  // The BECE grades and the birth place detail stay in the register, not the prose.
  assert.doesNotMatch(all, /ten Grade Ones/i);
  // The institution he studied IT at was never supplied, so it must not be named.
  assert.doesNotMatch(all, /University of Ghana|Bible school at|Glorious Wave/i);
});

test("his testimony is reported, never written as a first-person quotation", () => {
  const testimony = DRAFT_SECTIONS.find((draft) => draft.kind === "testimony");
  assert.ok(testimony);
  assert.match(testimony.body, /Prophet Robert/);
  assert.doesNotMatch(testimony.body, /["“”]/);
  assert.doesNotMatch(testimony.body, /\bI (?:went|was|had|saw|recognised|received)\b/);
});

test("the visionary statements are drafts, and say so", () => {
  const vision = DRAFT_SECTIONS.find((draft) => draft.key === "vision");
  const mission = DRAFT_SECTIONS.find((draft) => draft.key === "mission");
  assert.ok(vision && mission);
  assert.ok(vision.factRefs.includes("BF-29"));
  assert.ok(mission.factRefs.includes("BF-30"));
  assert.match(vision.body, /proposed/i);
});

test("every drafted section would pass its own validation", () => {
  for (const draft of DRAFT_SECTIONS) {
    assert.deepEqual(
      validateSectionInput({ heading: draft.heading, body: draft.body, kind: draft.kind }),
      {},
      `${draft.key} must be a valid section`,
    );
  }
});

/* ------------------------------------------------------- server-side guards */

test("every biography action checks a permission on the server", async () => {
  const source = await readFile(new URL("../actions/pastor.ts", import.meta.url), "utf8");
  assert.match(source.trimStart(), /^"use server";/);
  const expected: Record<string, string[]> = {
    saveBiographySection: ['"biography.manage"'],
    publishApprovedBiographyPackage: ['"biography.approve"'],
    advanceBiographySection: ['"biography.manage"', '"biography.approve"'],
    unpublishBiographySection: ['"biography.approve"'],
    moveBiographySection: ['"biography.manage"'],
    restoreBiographyRevision: ['"biography.manage"'],
    updateBiographyFact: ['"biography.manage"'],
  };
  const bodies = new Map<string, string>();
  const matches = [...source.matchAll(/export async function (\w+)\(/g)];
  matches.forEach((match, index) => {
    const start = match.index ?? 0;
    const end = matches[index + 1]?.index ?? source.length;
    bodies.set(match[1], source.slice(start, end));
  });
  assert.deepEqual([...bodies.keys()].sort(), Object.keys(expected).sort());
  for (const [name, permissions] of Object.entries(expected)) {
    const body = bodies.get(name) ?? "";
    assert.match(body, /await guard\(/, `${name} must guard its permission`);
    for (const permission of permissions) {
      assert.ok(body.includes(permission), `${name} must reference ${permission}`);
    }
  }
});

test("approval and publication are refused to anyone without the approve permission", async () => {
  const source = await readFile(new URL("../actions/pastor.ts", import.meta.url), "utf8");
  // The approval branch must resolve `biography.approve`, not the editorial permission.
  assert.match(
    source,
    /guard\(target === "verified" \? "biography\.manage" : "biography\.approve"\)/,
    "the advance action must split editorial verification from approval",
  );
  assert.match(source, /publishBlockedReason\(/, "first publication must consult the blocked-facts rule");
  assert.match(source, /state = 'verified'[\s\S]*blocked = false AND publishable = true/, "first publication must require verified, unblocked and publishable facts");
  assert.match(source, /stateAfterEdit\(section\.state\)/, "saving a live section must preserve its published state");
  assert.match(source, /biography\.section_updated_live/, "live edits must have a distinct audit action");
  assert.match(source, /stateAfterEdit\(section\.state as/, "restoring a live section must keep it live too");
  assert.match(source, /revision\.factRefs\.length === 0/, "restoring live text must retain fact references");
  assert.match(source, /revision\.state !== "published"/, "restoring to live must refuse a revision that was never published");
  assert.match(source, /text\(formData, "confirmed"\) !== "yes"/, "first publication must require an explicit Head Pastor approval confirmation");
  assert.match(source, /FIRST_PUBLICATION_PACKAGE/, "first publication must use the displayed and tested copy");
  assert.match(source, /transaction\(async \(tx\)/, "first publication changes and its audit entry must be atomic");
  assert.match(source, /biography\.package_published/, "first publication must be written to the audit log");
});
