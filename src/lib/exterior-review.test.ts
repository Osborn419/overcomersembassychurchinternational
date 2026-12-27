/**
 * Church exterior photograph — review integrity.
 *
 * The enhanced candidates in `docs/reviews/exterior/` are review material: the
 * live asset must stay the church's own original until the Head Pastor's formal
 * approval is recorded and a swap is made deliberately. This test pins the
 * guarantee so it cannot drift quietly: the published file must remain
 * byte-identical to the archived original, and no candidate may be wired into
 * the site.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

test("the published church-premises asset is still the untouched original", async () => {
  const live = await readFile(new URL("../../public/images/people/church-premises.webp", import.meta.url));
  const archived = await readFile(
    new URL("../../docs/reviews/exterior/church-premises-original.webp", import.meta.url),
  );
  // `88397eeb…` is the hash recorded in the review README for the original.
  assert.equal(
    sha(live),
    sha(archived),
    "public/images/people/church-premises.webp has diverged from the archived original — " +
      "if this is an approved swap, update this test and the review README together",
  );
  assert.ok(sha(live).startsWith("88397eeb"), "original hash drifted from the documented 88397eeb…");
});

test("no enhanced candidate is referenced by the site", async () => {
  const gallery = await readFile(new URL("./gallery.ts", import.meta.url), "utf8");
  for (const candidate of [
    "church-premises-bright-candidate",
    "church-premises-sunny-candidate",
    "church-premises-enhanced-candidate",
  ]) {
    assert.ok(
      !gallery.includes(candidate),
      `${candidate} must not be referenced while it is unapproved`,
    );
  }
});

test("the round-2 review artifacts exist for the owner's review", async () => {
  for (const name of [
    "before-after-church-premises-v2.jpg",
    "church-premises-sunny-candidate.webp",
    "church-premises-bright-candidate.webp",
    "church-premises-sunny-candidate-480w.webp",
    "sunny-candidate-phone-cell-2x.jpg",
    "sunny-candidate-desktop-cell.jpg",
    "prepare-candidates-v2.py",
  ]) {
    await assert.doesNotReject(
      () => readFile(new URL(`../../docs/reviews/exterior/${name}`, import.meta.url)),
      `missing review artifact: ${name}`,
    );
  }
});
