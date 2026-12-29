/**
 * Badge rendering rules for the portal navigation.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { MAX_BADGE_COUNT, badgeLabel, badgeText } from "./nav-badge";

test("nothing is drawn for zero, negative or missing counts", () => {
  for (const count of [0, -1, -40, null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(badgeText(count), null, `count=${String(count)}`);
    assert.equal(badgeLabel(count), null, `count=${String(count)}`);
  }
});

test("one unread message is shown as a number", () => {
  assert.equal(badgeText(1), "1");
  assert.equal(badgeText(7), "7");
});

test("the count is capped so a long number cannot stretch the sidebar", () => {
  assert.equal(badgeText(MAX_BADGE_COUNT), "99");
  assert.equal(badgeText(MAX_BADGE_COUNT + 1), "99+");
  assert.equal(badgeText(1_234), "99+");
});

test("a fractional count never renders a fraction", () => {
  assert.equal(badgeText(3.7), "3");
  assert.equal(badgeText(0.4), null);
});

test("a screen reader is told what the number counts", () => {
  assert.equal(badgeLabel(3), "3 unread");
  assert.equal(badgeLabel(1, "new message"), "1 new message");
  assert.equal(badgeLabel(500), "99 or more unread");
});
