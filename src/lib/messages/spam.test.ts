/**
 * Behaviour of the contact-form bot traps.
 *
 * The decision function is pure — the clock is injectable — so these are real
 * assertions about what is and is not treated as automated, not snapshots of
 * source text.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  HONEYPOT_FIELD,
  MIN_FILL_MILLISECONDS,
  STARTED_AT_FIELD,
  inspectSubmission,
} from "./spam";

const NOW = 1_800_000_000_000;
const RENDERED = NOW - 10_000; // ten seconds on screen: an ordinary visitor

test("a filled honeypot is automated, whatever else is right", () => {
  const verdict = inspectSubmission({
    honeypot: "https://cheap-pills.example",
    startedAt: String(RENDERED),
    now: NOW,
  });
  assert.deepEqual(verdict, { automated: true, reason: "honeypot" });
});

test("the honeypot is judged before the clock, so a patient bot is still caught", () => {
  const verdict = inspectSubmission({
    honeypot: "x",
    startedAt: String(NOW - 60 * 60 * 1000), // an hour on screen
    now: NOW,
  });
  assert.equal(verdict.automated, true);
  assert.equal(verdict.automated && verdict.reason, "honeypot");
});

test("a person who leaves the field empty is not a bot", () => {
  assert.deepEqual(
    inspectSubmission({ honeypot: "", startedAt: String(RENDERED), now: NOW }),
    { automated: false },
  );
});

test("whitespace in the honeypot is still empty — some autofill writes a space", () => {
  assert.deepEqual(
    inspectSubmission({ honeypot: "   ", startedAt: String(RENDERED), now: NOW }),
    { automated: false },
  );
});

test("an absent honeypot field is not itself evidence of a bot", () => {
  assert.deepEqual(inspectSubmission({ startedAt: String(RENDERED), now: NOW }), {
    automated: false,
  });
});

test(`a submission faster than ${MIN_FILL_MILLISECONDS} ms is automated`, () => {
  assert.deepEqual(
    inspectSubmission({ startedAt: String(NOW - (MIN_FILL_MILLISECONDS - 1)), now: NOW }),
    { automated: true, reason: "too-fast" },
  );
});

test("the boundary itself is a person: exactly the minimum passes", () => {
  assert.deepEqual(
    inspectSubmission({ startedAt: String(NOW - MIN_FILL_MILLISECONDS), now: NOW }),
    { automated: false },
  );
});

test("an instantaneous post (elapsed 0) is caught", () => {
  assert.deepEqual(inspectSubmission({ startedAt: String(NOW), now: NOW }), {
    automated: true,
    reason: "too-fast",
  });
});

test("a form left open for hours still submits — there is no upper bound", () => {
  assert.deepEqual(
    inspectSubmission({ startedAt: String(NOW - 6 * 60 * 60 * 1000), now: NOW }),
    { automated: false },
  );
});

test("a future timestamp was not minted by this server", () => {
  assert.deepEqual(inspectSubmission({ startedAt: String(NOW + 5_000), now: NOW }), {
    automated: true,
    reason: "impossible-timestamp",
  });
});

test("a missing, blank or unparseable timestamp is automated", () => {
  for (const startedAt of [undefined, "", "  ", "not-a-number", "0", "-1", "Infinity"]) {
    const verdict = inspectSubmission({ startedAt, now: NOW });
    assert.equal(verdict.automated, true, `startedAt=${JSON.stringify(startedAt)}`);
    assert.equal(verdict.automated && verdict.reason, "missing-timestamp");
  }
});

test("a timestamp that arrives as a number works the same as a string", () => {
  assert.deepEqual(inspectSubmission({ startedAt: RENDERED, now: NOW }), { automated: false });
});

test("the field names the form and the action must agree on", () => {
  assert.equal(HONEYPOT_FIELD, "website");
  assert.equal(STARTED_AT_FIELD, "formStartedAt");
});
