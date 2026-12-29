/**
 * Structural guard for the church-operations server actions.
 *
 * A page can hide a button; only the server can refuse a request. Every exported
 * action in `ops.ts` must therefore call `guard(permission)`, and the public
 * testimony action is checked separately for the consent rule it enforces.
 *
 * This is a source-level test on purpose: it cannot be satisfied by a UI change,
 * and it fails the moment a new action is added without a permission check.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const OPS = new URL("./ops.ts", import.meta.url);

const EXPECTED_PERMISSIONS: Record<string, string> = {
  createAttendanceSession: "attendance.manage",
  checkIn: "attendance.manage",
  correctAttendance: "attendance.manage",
  removeAttendanceRecord: "attendance.manage",
  recordVisitor: "visitors.manage",
  registerVisitRequest: "visitors.manage",
  updateVisitorFollowUp: "visitors.manage",
  recordVisitorVisit: "visitors.manage",
  scheduleVisitorFollowUp: "visitors.manage",
  recordVisitorFollowUpOutcome: "visitors.manage",
  assignVisitorFollowUp: "visitors.manage",
  saveStream: "live.manage",
  setStreamState: "live.manage",
  saveFaq: "faq.manage",
  setFaqStatus: "faq.manage",
  saveMinistry: "ministries.manage",
  setMinistryStatus: "ministries.manage",
  reviewTestimony: "testimonies.review",
  recordGiving: "finance.manage",
  verifyGiving: "finance.manage",
};

/** Split the module into exported action bodies. */
function actionBodies(source: string): Map<string, string> {
  const bodies = new Map<string, string>();
  const pattern = /export async function (\w+)\(/g;
  const matches = [...source.matchAll(pattern)];
  for (const [index, match] of matches.entries()) {
    const start = match.index ?? 0;
    const end = matches[index + 1]?.index ?? source.length;
    bodies.set(match[1], source.slice(start, end));
  }
  return bodies;
}

test("every church-operations action checks a permission on the server", async () => {
  const source = await readFile(OPS, "utf8");
  const bodies = actionBodies(source);
  assert.deepEqual(
    [...bodies.keys()].sort(),
    Object.keys(EXPECTED_PERMISSIONS).sort(),
    "every exported action has an expected permission",
  );
  for (const [name, permission] of Object.entries(EXPECTED_PERMISSIONS)) {
    const body = bodies.get(name) ?? "";
    assert.match(body, new RegExp(`guard\\("${permission.replace(".", "\\.")}"\\)`), `${name} must guard ${permission}`);
    assert.match(body, /actionErrorMessage\(error\)/, `${name} must convert failures into a message`);
  }
});

test("editing an FAQ sends it back to draft for a fresh review", async () => {
  const source = await readFile(OPS, "utf8");
  const body = actionBodies(source).get("saveFaq") ?? "";
  assert.match(body, /status = 'draft'/, "edited answers must no longer remain published");
  assert.match(body, /published_at = NULL/, "edited answers must clear their old publication timestamp");
  assert.match(body, /reviewed_by = NULL/, "edited answers must clear the previous reviewer");
});

test("the operations actions are server actions and never trust a client id", async () => {
  const source = await readFile(OPS, "utf8");
  assert.match(source.trimStart(), /^"use server";/, "the module must be a server action module");
  // No action takes an actor, role or permission from the form data.
  assert.doesNotMatch(source, /String\(formData\.get\("(role|permission|actorId|isAdmin)"\)/, "no privilege from form data");
});

test("public testimony submission requires consent and never publishes directly", async () => {
  const source = await readFile(new URL("./testimony.ts", import.meta.url), "utf8");
  assert.match(source, /validateSubmission\(/, "submission must be validated");
  assert.match(source, /'submitted'/, "a submission must be stored as submitted, not published");
  assert.doesNotMatch(source, /'published'/, "the public action must not publish");
  assert.match(source, /rateLimit\(/, "submission must be rate limited");
});
