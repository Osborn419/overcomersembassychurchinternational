/**
 * Guards on the published vision.
 *
 * These are not style tests. Each one pins a promise made to the Head Pastor and
 * to visitors: his words are quoted rather than rewritten, nothing is invented to
 * fill a gap, and one initiative's sentence is not promoted to church-wide
 * identity.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACADEMY_SCOPE_LINE,
  MINISTRY_MEDIUM,
  MISSION_NOTE,
  MISSION_STATEMENT,
  VISION_AIMS,
  VISION_SOURCE,
  visionPublicWording,
} from "@/lib/vision";

test("the vision carries exactly the three aims stated in the recording", () => {
  assert.equal(VISION_AIMS.length, 3);
  assert.deepEqual(
    VISION_AIMS.map((aim) => aim.spoken),
    ["To equip people into ministry", "To raise global leaders", "To make the hopeless hope"],
  );
});

test("aims that were clear are published without alteration or reinterpretation", () => {
  for (const aim of VISION_AIMS.slice(0, 2)) {
    assert.equal(aim.editorial, null, "no rewrite is offered for a clear statement");
    assert.equal(aim.awaitingConfirmation, false);
  }
});

test("the third aim publishes the owner-approved rephrasing", () => {
  const third = VISION_AIMS[2]!;
  // The recorded phrase is kept internally, as the source of record...
  assert.equal(third.spoken, "To make the hopeless hope");
  // ...and the approved wording is what the public site reads.
  assert.equal(third.editorial, "To bring hope to the hopeless.");
  assert.equal(visionPublicWording(third), "To bring hope to the hopeless.");
  assert.equal(third.awaitingConfirmation, false, "no public confirmation warning remains");
  /*
   * The aim carries no editorial note any more. The note used to explain, in
   * public, that the recorded phrase had been rephrased and who authorised it;
   * that history is internal documentation now. Keeping the field off the type
   * makes it impossible to render it by accident.
   */
  assert.equal("note" in third, false, "no editorial note is attached to an aim");
});

test("the public wording helper falls back to the recorded phrase", () => {
  assert.equal(visionPublicWording(VISION_AIMS[0]!), "To equip people into ministry");
  assert.equal(visionPublicWording(VISION_AIMS[1]!), "To raise global leaders");
});

test("no mission statement is manufactured", () => {
  assert.equal(MISSION_STATEMENT, null);
  assert.match(MISSION_NOTE, /does not give a separate mission statement/);
  assert.match(MISSION_NOTE, /none is published/i);
  // The note states a fact about content; it does not discuss who approves what.
  assert.doesNotMatch(MISSION_NOTE, /his own words/i);
  assert.doesNotMatch(MISSION_NOTE, /approv/i);
});

test("the ministry medium is quoted, provisional, and not a doctrinal statement", () => {
  assert.equal(MINISTRY_MEDIUM.name, "The Word of Faith");
  assert.equal(MINISTRY_MEDIUM.status, "provisional");
  assert.equal(
    MINISTRY_MEDIUM.repeatedExpression,
    "Where the empowerment will take over by the Word of Faith",
  );
  /*
   * The provisional status stays as internal data. It is no longer turned into a
   * public sentence about how the expression was arrived at.
   */
  assert.equal("repeatedExpressionNote" in MINISTRY_MEDIUM, false);
});

test("the Academy sentence stays with the Academy until its scope is confirmed", () => {
  assert.equal(ACADEMY_SCOPE_LINE.confirmed, false);
  assert.match(ACADEMY_SCOPE_LINE.intendedFor, /Academy/);
});

test("the attribution names the source rather than presenting the words anonymously", () => {
  assert.match(VISION_SOURCE.attribution, /Head Pastor/);
  assert.match(VISION_SOURCE.recording, /0:00/);
});
