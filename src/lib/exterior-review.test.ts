/**
 * Church exterior photograph — source and gallery integrity.
 *
 * The live gallery uses an optimized derivative of the exact daytime original
 * supplied directly in Arena. Both source photographs remain archived unchanged;
 * no composite or earlier review candidate is used by the site.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

test("the night and exact daytime source photographs remain archived unchanged", async () => {
  const night = await readFile(
    new URL("../../docs/reviews/exterior/church-premises-original.webp", import.meta.url),
  );
  const nightArchive = await readFile(
    new URL("../../docs/photographs/church-premises-night-original.webp", import.meta.url),
  );
  const daytime = await readFile(
    new URL("../../docs/photographs/OECI-daytime-exterior-original.jpeg", import.meta.url),
  );
  assert.equal(sha(night), "88397eebc9ec28845387cfb55f39151546345f9bf226a560b2f73ad559fdebdd");
  assert.equal(sha(nightArchive), sha(night), "the separate night archive must remain byte-identical");
  assert.equal(sha(daytime), "647582b111d5810b94cd0fe631998b2383c9e37c18b41bacaf5be878a89d0576");
});

test("the Embassy gallery uses the daytime derivative and its actual dimensions", async () => {
  const gallery = await readFile(new URL("./gallery.ts", import.meta.url), "utf8");
  assert.match(gallery, /src: "\/images\/people\/church-premises\.webp"/);
  assert.match(gallery, /width: 1600/);
  assert.match(gallery, /height: 1204/);
  assert.match(gallery, /bright daylight/);
  assert.doesNotMatch(gallery, /at night, lit doorway/);

  const galleryPhoto = await readFile(
    new URL("../../public/images/people/church-premises.webp", import.meta.url),
  );
  assert.equal(
    sha(galleryPhoto),
    "11e01d702c3466b1d9a5bc5435bcc7fc717d4cfc6c12d6ccf7cd0b80c644e292",
    "the gallery must retain the verified sunny daytime derivative",
  );
});

test("no enhanced candidate is referenced by the site", async () => {
  const gallery = await readFile(new URL("./gallery.ts", import.meta.url), "utf8");
  for (const candidate of [
    "church-premises-bright-candidate",
    "church-premises-sunny-candidate",
    "church-premises-enhanced-candidate",
    "church-premises-daylight-composite",
    "church-premises-daylight-composite-refined",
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
