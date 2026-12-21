/**
 * The theme bootstrap is allowed by a SHA-256 hash in the Content-Security-Policy.
 *
 * That is safe only while the digest and the script text are the same string. If
 * they drift, the browser refuses to run the script and every page flashes light
 * before snapping to the stored theme — a failure that looks like a styling bug
 * and is maddening to trace back to a constant.
 *
 * These tests make the drift loud, and print the digest to copy.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { STORAGE_KEY, THEME_BOOTSTRAP, THEME_BOOTSTRAP_HASH } from "./theme-bootstrap";

const digest = (text: string) =>
  `sha256-${createHash("sha256").update(text, "utf8").digest("base64")}`;

test("the declared hash is the hash of the script that is rendered", () => {
  assert.equal(
    THEME_BOOTSTRAP_HASH,
    digest(THEME_BOOTSTRAP),
    `the Content-Security-Policy hash no longer matches the theme script; use ${digest(THEME_BOOTSTRAP)}`,
  );
});

test("the script writes the stored key and always resolves to a real choice", () => {
  assert.match(THEME_BOOTSTRAP, new RegExp(`"${STORAGE_KEY.replace(".", "\\.")}"`));
  // Anything other than light or dark falls back to system, never to a blank.
  assert.ok(
    THEME_BOOTSTRAP.includes('(v==="light"||v==="dark"||v==="system")?v:"system"'),
    "an unrecognised stored value must fall back to system",
  );
  // A blocked localStorage must not leave the attribute unset.
  assert.match(THEME_BOOTSTRAP, /catch\(e\)\{document\.documentElement\.setAttribute\("data-theme","system"\);\}/);
});

test("the script carries no interpolation left behind by a template literal", () => {
  assert.ok(!THEME_BOOTSTRAP.includes("${"), "an unresolved placeholder would not match the hash");
});
