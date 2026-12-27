/**
 * Layout contract for the contact-message screens.
 *
 * Honest about what this is: a **static guardrail**, not visual verification. It
 * reads the page sources and asserts the properties that make the inbox usable on
 * a 390 px phone and a desktop — a reflowing layout, no table that forces
 * horizontal scrolling, no fixed width wider than a phone.
 *
 * The actual rendering is checked by opening the pages on a phone and a desktop;
 * that evidence belongs in the pull request, not in a unit test pretending to be
 * a browser.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

function source(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

const SCREENS = [
  "src/app/admin/messages/page.tsx",
  "src/app/admin/messages/[id]/page.tsx",
  "src/components/admin/message-forms.tsx",
  "src/components/forms/contact-form.tsx",
];

test("the message screens reflow instead of scrolling sideways", () => {
  for (const path of SCREENS) {
    const text = source(path);
    assert.doesNotMatch(text, /<table/i, `${path} must not introduce a table that overflows on a phone`);
    assert.doesNotMatch(
      text,
      /(?:w|min-w)-\[(?:[7-9]\d{2}|\d{4,})px\]/,
      `${path} must not fix a width wider than a phone`,
    );
  }
});

test("the inbox uses a responsive grid and wraps its controls", () => {
  const list = source("src/app/admin/messages/page.tsx");
  assert.match(list, /sm:grid-cols-3/);
  assert.match(list, /lg:grid-cols-6/, "the counters collapse on a phone and spread on desktop");
  assert.match(list, /flex-wrap/, "filter controls wrap rather than overflowing");

  const detail = source("src/app/admin/messages/[id]/page.tsx");
  assert.match(detail, /lg:grid-cols-\[minmax\(0,1fr\)_320px\]/, "detail is a column on a phone");
  assert.match(detail, /sm:grid-cols-2/);
});

test("the visitor form stays a single column on a phone and pairs fields on a wider screen", () => {
  const form = source("src/components/forms/contact-form.tsx");
  assert.match(form, /grid gap-4 sm:grid-cols-2/);
  assert.match(form, /type="select"/, "the category is a select, not free text");
});
