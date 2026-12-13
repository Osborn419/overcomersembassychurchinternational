/**
 * Help & Tutorial Centre content tests.
 *
 * The help page is public, so its content is a promise: written steps for
 * everything, no invented recordings, no address or number the church has not
 * supplied, and no security procedure a reader could abuse. These tests hold
 * that promise to the data rather than to the page, so a later edit to the copy
 * cannot quietly break it.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

import { CHURCH, GIVING_ACCOUNTS } from "./church";
import { HELP_AREAS, allTutorials, helpArea, tutorialHasVideo } from "./help";
import { resolveVideoEmbed, safeExternalUrl } from "./video";

const AUDIENCES = ["visitors", "members", "administrators"] as const;

/** Every string a reader could see, flattened for scanning. */
function readerText(): string {
  const parts: string[] = [];
  for (const area of HELP_AREAS) {
    parts.push(area.title, area.whoFor, area.boundary ?? "");
    for (const tutorial of area.tutorials) {
      parts.push(tutorial.title, tutorial.summary, tutorial.ifStuck);
      for (const step of tutorial.steps) parts.push(step.text);
      if (tutorial.screenshot) parts.push(tutorial.screenshot.subject);
      if (tutorial.video.status === "not_recorded") parts.push(tutorial.video.plannedTitle);
    }
  }
  return parts.join("\n");
}

test("the centre has exactly the three audiences, in order", () => {
  assert.deepEqual(
    HELP_AREAS.map((area) => area.audience),
    [...AUDIENCES],
  );
  for (const audience of AUDIENCES) {
    const area = helpArea(audience);
    assert.ok(area, audience);
    assert.equal(area.audience, audience);
    assert.ok(area.title.length > 0);
    assert.ok(area.whoFor.length > 0);
  }
  assert.equal(helpArea("pastors"), undefined);
  assert.equal(helpArea(""), undefined);
});

test("every audience has tutorials, and no tutorial has fewer than three steps", () => {
  assert.equal(HELP_AREAS.length, 3);
  const tutorials = allTutorials();
  assert.equal(tutorials.length, 20);

  for (const tutorial of tutorials) {
    assert.ok(tutorial.steps.length >= 3, `${tutorial.id} has too few steps`);
    for (const step of tutorial.steps) {
      assert.ok(step.text.trim().length > 10, `${tutorial.id} has an empty step`);
      assert.ok(!step.text.trim().endsWith("?"), `${tutorial.id} states a question, not a step`);
    }
    assert.ok(tutorial.summary.trim().length > 20, `${tutorial.id} has no summary`);
    assert.ok(tutorial.ifStuck.trim().length > 20, `${tutorial.id} has no fallback`);
  }
});

test("tutorial ids are unique and url-safe", () => {
  const seen = new Set<string>();
  for (const tutorial of allTutorials()) {
    assert.match(tutorial.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, tutorial.id);
    assert.equal(seen.has(tutorial.id), false, `duplicate id ${tutorial.id}`);
    seen.add(tutorial.id);
  }
});

test("internal links stay inside the site", () => {
  for (const tutorial of allTutorials()) {
    for (const step of tutorial.steps) {
      if (!step.href) continue;
      assert.ok(step.href.startsWith("/"), `${tutorial.id} links off-site: ${step.href}`);
      assert.equal(step.href.startsWith("//"), false, `${tutorial.id} links protocol-relative`);
    }
  }
});

test("no tutorial publishes a URL as text", () => {
  assert.equal(/https?:\/\//i.test(readerText()), false);
});

test("no video is claimed before it exists, and any real one must pass the allow-list", () => {
  for (const tutorial of allTutorials()) {
    assert.equal(tutorialHasVideo(tutorial), false, `${tutorial.id} claims a recording`);

    if (tutorial.video.status === "recorded") {
      const embed = resolveVideoEmbed(tutorial.video.url);
      assert.ok(embed, `${tutorial.id} has an invalid recording URL`);
      assert.equal(embed.provider, tutorial.video.provider);
      continue;
    }

    assert.equal(tutorial.video.status, "not_recorded", tutorial.id);
    assert.ok(tutorial.video.plannedTitle.length > 0);
    assert.ok(tutorial.video.reason.includes("written steps"));
  }
});

test("no screenshot is faked with stock imagery", () => {
  for (const tutorial of allTutorials()) {
    if (!tutorial.screenshot) continue;
    assert.equal(tutorial.screenshot.status, "not_supplied");
    assert.ok(tutorial.screenshot.subject.length > 5);
  }
});

test("the administrator area is a public-page boundary, not a security manual", () => {
  const admin = helpArea("administrators");
  assert.ok(admin);
  assert.ok(admin.boundary, "the administrator area must say what it does not cover");
  assert.match(admin.boundary, /public/i);

  const text = readerText().toLowerCase();

  // Technical identifiers must never be named at all.
  for (const phrase of [
    "service_role",
    "database_url",
    "supabase_",
    "bearer ",
    "connection string",
    "migration sql",
    "api key",
  ]) {
    assert.equal(text.includes(phrase), false, `help copy leaks "${phrase}"`);
  }

  // Naming a credential type is allowed only to say the page does not explain it.
  // ("password" is not banned: telling a member to type their own password into the
  // login form is the point of the members' guide, and it reveals nothing.)
  for (const phrase of ["recovery code", "session token", "session handling"]) {
    if (!text.includes(phrase)) continue;
    for (const sentence of text.split(/(?<=[.!?])\s+/)) {
      if (!sentence.includes(phrase)) continue;
      assert.match(
        sentence,
        /\b(never|not|no|nothing|does not|cannot)\b/,
        `help copy explains "${phrase}" instead of refusing to: ${sentence}`,
      );
    }
  }
});

test("no credential-looking values are published", () => {
  const text = readerText();
  // Long unbroken tokens are how secrets look when they leak into copy.
  const tokens = text.match(/[A-Za-z0-9_-]{24,}/g) ?? [];
  assert.deepEqual(tokens, [], `possible secret in help copy: ${tokens.join(", ")}`);
});

test("the only phone number published is the church's own", () => {
  const matches = readerText().match(/\+\d[\d\s-]{7,}\d/g) ?? [];
  assert.ok(matches.length > 0, "the help centre should give the church's number");
  for (const match of matches) {
    assert.equal(match, CHURCH.contact.phone, `unexpected number: ${match}`);
  }
});

test("the only long numbers published are the two approved accounts", () => {
  const approved = GIVING_ACCOUNTS.map((account) => account.number);
  const matches = readerText().match(/\d{10,}/g) ?? [];
  assert.ok(matches.length > 0);
  for (const match of matches) {
    assert.ok(approved.includes(match), `unapproved account number in help: ${match}`);
  }
});

test("the giving tutorial names both accounts and both recipients", () => {
  const tutorial = allTutorials().find((entry) => entry.id === "give-safely");
  assert.ok(tutorial);
  const text = tutorial.steps.map((step) => step.text).join("\n");

  for (const account of GIVING_ACCOUNTS) {
    assert.ok(text.includes(account.number), `missing ${account.number}`);
    assert.ok(text.includes(account.registeredName), `missing ${account.registeredName}`);
  }
  assert.match(text, /name your wallet shows matches/i);
});

test("the service-times tutorial states the confirmed schedule and timezone", () => {
  const tutorial = allTutorials().find((entry) => entry.id === "service-times");
  assert.ok(tutorial);
  const text = tutorial.steps.map((step) => step.text).join("\n");

  assert.ok(text.includes("8:20 AM – 10:30 AM"));
  assert.ok(text.includes("7:20 PM – 9:00 PM"));
  assert.ok(text.includes("Africa/Accra"));
});

test("the contact tutorial gives the real email and telephone", () => {
  const tutorial = allTutorials().find((entry) => entry.id === "contact-the-church");
  assert.ok(tutorial);
  const text = tutorial.steps.map((step) => step.text).join("\n");

  assert.ok(text.includes(CHURCH.contact.email));
  assert.ok(text.includes(CHURCH.contact.phone));
});

test("the excerpt used as a link preview is itself safe", () => {
  // Guards the pattern used by any future "featured video" card.
  assert.equal(safeExternalUrl("javascript:alert(1)"), null);
  assert.equal(resolveVideoEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ")?.provider, "youtube");
});
