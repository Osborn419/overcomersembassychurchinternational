/**
 * The browser scripts and the homepage must agree on what the spotlight is called.
 *
 * When the approved programme cards shipped, the featured card's test id changed
 * from `next-programme` to `home-featured-programme` and three browser scripts kept
 * querying the old name. The mobile layout workflow then failed with "the homepage
 * band has no next-programme spotlight" against a band that was rendering fine.
 * These checks fail at test time if the two ever drift apart again.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const STRIP = read("src/components/site/programme-strip.tsx");
const SELECTORS = read("scripts/programme-selectors.mjs");
const SCRIPTS = [
  "scripts/check-mobile-layout.mjs",
  "scripts/shoot-programmes.mjs",
  "scripts/shoot-confirmation-workflow.mjs",
];

const testIds = [...SELECTORS.matchAll(/data-testid="([^"]+)"/g)].map((match) => match[1]);

test("every selector the browser scripts use exists in the homepage component", () => {
  assert.ok(testIds.length >= 3, "the selector module should name the band, the spotlight and the cards");
  for (const id of testIds) {
    assert.ok(STRIP.includes(`data-testid="${id}"`), `programme-strip.tsx does not render ${id}`);
  }
});

test("the spotlight selector points at the featured card", () => {
  assert.ok(
    /SPOTLIGHT_SELECTOR\s*=\s*'\[data-testid="home-featured-programme"\]'/.test(SELECTORS),
    "SPOTLIGHT_SELECTOR no longer names the featured card",
  );
  assert.ok(STRIP.includes('data-testid="home-featured-programme"'));
});

test("no browser script still queries the retired test id", () => {
  for (const path of SCRIPTS) {
    const source = read(path);
    assert.ok(!source.includes('data-testid="next-programme"'), `${path} still queries the retired selector`);
  }
});

test("the layout check imports the shared selector and still judges the spotlight", () => {
  const source = read("scripts/check-mobile-layout.mjs");
  assert.ok(source.includes('from "./programme-selectors.mjs"'), "the shared selector is not imported");
  assert.ok(source.includes("SPOTLIGHT_SELECTOR"), "the band check ignores the shared selector");
  assert.ok(source.includes("the spotlight carries no date"), "the spotlight is not checked for a date");
  assert.ok(source.includes("does not say which programme"), "the spotlight is not checked for its slug");
});

test("the spotlight the scripts look for is the one a reader sees first", () => {
  // The featured card is the first article in the band, carries the programme slug
  // the proof scripts then verify against, and links to its detail page.
  assert.ok(STRIP.includes("data-programme-slug={featured.slug}"));
  assert.ok(STRIP.includes("href={featured.href}"));
});
