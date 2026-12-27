/**
 * Wiring contract for the contact-form bot traps.
 *
 * The decision logic is tested for behaviour in `spam.test.ts`; this file checks
 * the parts a browser and a server action must actually agree on — that the form
 * renders both fields invisibly, that the server reads them, that the trap runs
 * *after* the rate limit, and that the trapped response is word-for-word the
 * saved response.
 *
 * Honest about what this is: a static guardrail over source text, in the same
 * style as `layout.test.ts`. It cannot prove rendering; it proves the wiring that
 * goes missing silently when someone edits a form.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const FORM = "src/components/forms/contact-form.tsx";
const PAGE = "src/app/(site)/contact/page.tsx";
const ACTION = "src/lib/actions/public.ts";

function source(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

/** The trap branch alone: from `if (trap.automated) {` to the end of its block. */
function trapBranch(text: string): string {
  const start = text.indexOf("if (trap.automated) {");
  assert.notEqual(start, -1, "submitContactMessage must branch on the trap verdict");
  const end = text.indexOf("const fullName", start);
  assert.notEqual(end, -1, "the branch must be followed by field parsing");
  return text.slice(start, end);
}

test("the honeypot is a real text field, so a form filler completes it", () => {
  const form = source(FORM);
  assert.match(form, /name=\{HONEYPOT_FIELD\}/);
  assert.match(form, /type="text"/, "a hidden input is skipped by most bots");
});

test("the honeypot is invisible to people, the tab order and screen readers", () => {
  const form = source(FORM);
  const container = form.slice(form.indexOf('aria-hidden="true"'), form.indexOf("</div>"));
  assert.match(container, /aria-hidden="true"/, "screen readers must not announce it");
  assert.match(container, /tabIndex=\{-1\}/, "keyboard focus must not reach it");
  assert.match(container, /autoComplete="off"/);
  assert.match(container, /-left-\[9999px\]/, "it must be off-screen rather than display:none");
  assert.match(container, /htmlFor=\{HONEYPOT_FIELD\}/, "its label is inside the hidden block");
  assert.ok(
    form.indexOf('aria-hidden="true"') < form.indexOf(">Website<"),
    "the label text must sit inside the aria-hidden container",
  );
});

test("password managers are told to leave the honeypot alone", () => {
  const form = source(FORM);
  assert.match(form, /data-1p-ignore/);
  assert.match(form, /data-lpignore="true"/);
});

test("the render time travels with the submission as a hidden field", () => {
  const form = source(FORM);
  assert.match(form, /type="hidden" name=\{STARTED_AT_FIELD\} value=\{startedAt\}/);
  assert.match(source(PAGE), /<ContactForm startedAt=\{Date\.now\(\)\} \/>/);
});

test("the server reads both trap fields from the FormData", () => {
  const action = source(ACTION);
  assert.match(action, /honeypot: formData\.get\(HONEYPOT_FIELD\)/);
  assert.match(action, /startedAt: formData\.get\(STARTED_AT_FIELD\)/);
  assert.match(action, /inspectSubmission\(\{/);
});

test("the trap runs after the rate limit — the limit is never weakened", () => {
  const action = source(ACTION);
  const throttle = action.indexOf('throttle("contact", 4, 60 * 60)');
  const trap = action.indexOf("inspectSubmission({");
  assert.notEqual(throttle, -1);
  assert.notEqual(trap, -1);
  assert.ok(throttle < trap, "a trapped submission must still spend the sender's allowance");
});

test("the trap runs before anything is written", () => {
  const contact = source(ACTION).slice(
    source(ACTION).indexOf("export async function submitContactMessage"),
  );
  const trap = contact.indexOf("inspectSubmission({");
  assert.notEqual(trap, -1);
  assert.ok(trap < contact.indexOf("createContactMessage(appStore"), "nothing may be stored first");
  assert.ok(trap < contact.indexOf("recordActivity("), "no audit entry for a discarded submission");
});

test("a trapped submission is answered exactly like a saved one", () => {
  const branch = trapBranch(source(ACTION));
  assert.match(branch, /return \{ ok: true, message: CONTACT_SAVED_MESSAGE, reference: newReference\(\) \}/);
  assert.match(
    branch,
    /console\.warn\(`\[contact\] discarded an automated submission \(\$\{trap\.reason\}\)`\)/,
    "the log carries the reason and nothing else",
  );
  assert.doesNotMatch(branch, /formData|saved\./, "no visitor data and no stored record on this path");
});

test("both paths share one message constant, so they cannot drift", () => {
  const action = source(ACTION);
  assert.match(action, /const CONTACT_SAVED_MESSAGE =/);
  const uses = action.split("message: CONTACT_SAVED_MESSAGE").length - 1;
  assert.equal(uses, 2, "the saved path and the trapped path both use the constant");
  assert.doesNotMatch(action, /message:\s*\n?\s*"Your message has been saved/, "the text is not inlined twice");
});
