import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");

test("the homepage uses the three requested non-numerical highlights", () => {
  for (const label of ["Biblical teaching", "Learning and growth", "A global family"]) {
    assert.ok(source.includes(label), `missing highlight: ${label}`);
  }
  assert.match(source, /Rooted in the Word\./);
  assert.match(source, /Growing through the Teaching Academy\./);
  assert.match(source, /Ghana and the nations\./);
});

test("the homepage no longer carries the old hard-coded Academy counts", () => {
  assert.doesNotMatch(source, /Academy teachings/);
  assert.doesNotMatch(source, /Marked quizzes/);
  assert.doesNotMatch(source, /Global family/);
  assert.doesNotMatch(source, /value:\s*["']6["']/);
  assert.doesNotMatch(source, /value:\s*["']1["']/);
});
