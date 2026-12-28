/**
 * What a visitor must never read: the editorial process behind the public copy.
 *
 * The church's vision and its legal pages are published to be read, not to be
 * annotated. Two kinds of sentence kept leaking into rendered output:
 *
 *   • editorial history — "the wording the church owner authorised", "the
 *     recorded phrase … is retained … for source traceability", "kept as spoken";
 *   • drafting status — "these are working platform documents … should receive
 *     legal review before the website is launched publicly".
 *
 * Both are internal notes. They stay in `docs/` and in the repository's history,
 * and they are asserted here to be absent from what a browser actually receives.
 *
 * These tests render the real components to markup — not the source text — so a
 * note reintroduced through a data module or a wrapper still fails here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * Page modules import `next/link` and `next/image`, which need the Next.js
 * runtime. A plain anchor and a plain image render the same markup a
 * server-rendered page would send, so both are stubbed to keep this a test of
 * rendered output rather than of the router.
 */
const STUBS: Record<string, string> = {
  "next/link": fileURLToPath(new URL("./test-support/next-link-stub.mjs", import.meta.url)),
  "next/image": fileURLToPath(new URL("./test-support/next-image-stub.mjs", import.meta.url)),
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    const stub = STUBS[specifier];
    if (stub) return { url: new URL(`file://${stub}`).href, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

/*
 * The specifiers are held in variables on purpose: TypeScript rejects a literal
 * `.tsx` import path unless `allowImportingTsExtensions` is on, and the runtime
 * resolver needs the extension to find the file. A non-literal specifier
 * satisfies both without touching the compiler configuration.
 */
const VISION_MODULE = "./vision-statement.tsx";
const TERMS_MODULE = "../../app/(site)/legal/terms/page.tsx";
const { VisionStatement } = await import(VISION_MODULE);
const { default: TermsPage } = await import(TERMS_MODULE);
const { SiteFooter } = await import("@/components/site/footer");

/** Markup a visitor's browser would receive for each page. */
const visionHtml = renderToStaticMarkup(React.createElement(VisionStatement));
const termsHtml = renderToStaticMarkup(React.createElement(TermsPage));

/**
 * Phrases that describe how the copy was produced rather than what it says.
 * Each one was, or could be, printed on a public page.
 */
const EDITORIAL_PROCESS_NOTES: readonly RegExp[] = [
  /source traceability/i,
  /retained (?:above )?for/i,
  /the church owner authoris/i,
  /the church owner has approved/i,
  /approved by the church owner/i,
  /published as [“"]/i,
  /kept as spoken/i,
  /his own words/i,
  /preserved for traceability/i,
  /working platform document/i,
  /should receive appropriate legal review/i,
  /before the website is launched/i,
];

function assertNoEditorialNotes(html: string, page: string) {
  for (const pattern of EDITORIAL_PROCESS_NOTES) {
    assert.doesNotMatch(html, pattern, `${page} must not render ${pattern}`);
  }
}

/* ------------------------------------------------------------------ vision */

test("the vision page shows the approved wording of the third aim", () => {
  assert.ok(
    visionHtml.includes("To bring hope to the hopeless."),
    "the approved public vision statement must remain visible",
  );
});

test("the vision page still shows the other two aims and the ministry medium", () => {
  for (const aim of ["To equip people into ministry", "To raise global leaders"]) {
    assert.ok(visionHtml.includes(aim), `missing aim: ${aim}`);
  }
  assert.ok(visionHtml.includes("The Word of Faith"), "the ministry medium must remain visible");
});

test("the vision page never reveals the recorded phrase or how it was reworded", () => {
  assert.ok(!visionHtml.includes("To make the hopeless hope"), "the recorded phrase is internal only");
  assertNoEditorialNotes(visionHtml, "the vision section");
});

test("the vision page omits the unwritten mission and the provisional ministry expression", () => {
  assert.doesNotMatch(visionHtml, /mission statement|awaiting his confirmation|where the empowerment will take over/i);
});

test("the vision component does not serialise the recorded phrase into the page", () => {
  /*
   * A rendered list's `key` is written into the RSC payload even though it is
   * never displayed, so keying the aims on `aim.spoken` would put the recorded
   * phrase in the page source. `renderToStaticMarkup` does not emit keys, which
   * is exactly why the assertion above cannot catch this — hence the source
   * check here, backed by the live page scan in scripts/smoke-production.sh.
   */
  const source = readFileSync(new URL("./vision-statement.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /key=\{aim\.spoken\}/, "the list must not be keyed on the recorded phrase");
  assert.ok(
    !source.includes('"To make the hopeless hope"'),
    "the recorded phrase must not appear in the component",
  );
});

test("the shared footer links to published pages instead of explaining content gaps", () => {
  const footer = renderToStaticMarkup(React.createElement(SiteFooter));
  assert.match(footer, /href="\/about#vision"/);
  assert.match(footer, /href="\/about\/pastor"/);
  assert.doesNotMatch(footer, /Vision &amp; Mission|about#beliefs|Everything the church has supplied|left blank rather than invented/i);
});

/* ------------------------------------------------------------------ terms */

test("the terms of use page carries no working-document or legal-review notice", () => {
  assertNoEditorialNotes(termsHtml, "the terms page");
  assert.ok(!/About these terms/i.test(termsHtml), "the editorial banner must be gone");
});

test("the terms of use page keeps its substantive content", () => {
  for (const heading of ["Your account", "Learning and recognition", "Content", "Acceptable use", "Changes"]) {
    assert.ok(termsHtml.includes(heading), `missing terms section: ${heading}`);
  }
  assert.ok(termsHtml.includes("Keep your password private"), "the account terms must remain intact");
  assert.ok(
    termsHtml.includes("Do not use the platform to harass, defraud or impersonate anyone."),
    "the acceptable-use terms must remain intact",
  );
});

/* ------------------------------------------------------- assistant answers */

test("the assistant's knowledge base carries the approved wording and no editorial notes", async () => {
  const { KNOWLEDGE_BASE } = await import("../../lib/assistant/knowledge");
  assert.ok(
    KNOWLEDGE_BASE.includes("To bring hope to the hopeless."),
    "the assistant must be able to state the approved vision wording",
  );
  assert.ok(
    !KNOWLEDGE_BASE.includes("To make the hopeless hope"),
    "the assistant must not be briefed with the recorded phrase",
  );
  assertNoEditorialNotes(KNOWLEDGE_BASE, "the assistant knowledge base");
});

/* ---------------------------------------------------------------- metadata */

test("page metadata describes the pages without editorial commentary", async () => {
  const ABOUT_MODULE = "../../app/(site)/about/page.tsx";
  const about = await import(ABOUT_MODULE);
  const terms = await import(TERMS_MODULE);
  for (const [page, metadata] of [
    ["about", about.metadata],
    ["terms", terms.metadata],
  ] as const) {
    const description = String(metadata?.description ?? "");
    assert.ok(description.length > 0, `${page} must still have a description`);
    assertNoEditorialNotes(description, `the ${page} metadata`);
    assert.ok(!description.includes("To make the hopeless hope"), `${page} metadata must not quote the recorded phrase`);
  }
});
