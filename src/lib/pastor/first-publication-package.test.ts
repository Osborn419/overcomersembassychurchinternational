import { test } from "node:test";
import assert from "node:assert/strict";
import { BIOGRAPHY_FACTS } from "./source";
import { FIRST_PUBLICATION_FACT_CODES, FIRST_PUBLICATION_PACKAGE } from "./first-publication-package";

test("the first-publication package contains complete, readable biography sections", () => {
  assert.equal(FIRST_PUBLICATION_PACKAGE.length, 7);
  for (const section of FIRST_PUBLICATION_PACKAGE) {
    assert.ok(section.heading.length >= 3, `${section.key} needs a public heading`);
    assert.ok(section.body.trim().length >= 80, `${section.key} needs a complete paragraph`);
    assert.ok(section.factRefs.length > 0, `${section.key} must cite its supporting facts`);
    assert.doesNotMatch(section.body, /supplied draft|not yet approved|not approved|proposed statement/i);
  }
});

test("the package contains only fact-register items that are not marked blocked", () => {
  const facts = new Map(BIOGRAPHY_FACTS.map((fact) => [fact.code, fact]));
  for (const code of FIRST_PUBLICATION_FACT_CODES) {
    const fact = facts.get(code);
    assert.ok(fact, `Unknown biography fact ${code}`);
    assert.notEqual(fact.blocked, true, `${code} is blocked and must not be published`);
  }
  assert.ok(FIRST_PUBLICATION_FACT_CODES.length > 0);
});

test("the package excludes private or unresolved personal details", () => {
  const included = new Set<string>(FIRST_PUBLICATION_FACT_CODES);
  for (const code of ["BF-02", "BF-12", "BF-13", "BF-14", "BF-17", "BF-21"]) {
    assert.ok(!included.has(code), `${code} must not enter the first public biography`);
  }
});

test("the package does not invent a formal vision or mission statement", () => {
  assert.ok(FIRST_PUBLICATION_PACKAGE.every((section) => section.kind !== "vision" && section.kind !== "mission"));
  assert.ok(FIRST_PUBLICATION_PACKAGE.some((section) => section.kind === "emphasis"));
  assert.ok(FIRST_PUBLICATION_PACKAGE.some((section) => section.kind === "aspiration"));
});

test("the long-term expansion section labels branches and institutions as future aspirations", () => {
  const section = FIRST_PUBLICATION_PACKAGE.find((entry) => entry.key === "future-aspirations");
  assert.ok(section);
  assert.match(section.body, /future aspirations/i);
  assert.match(section.body, /not claims that those branches or institutions already exist/i);
});

