import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { isolateTestDatabase } from "./test-database.mjs";

test("database fixtures are distinct and never reuse a configured working database", async () => {
  const previous = process.env.PGLITE_DATA_DIR;
  const configured = mkdtempSync(join(tmpdir(), "oeci-configured-fixture-"));
  process.env.PGLITE_DATA_DIR = configured;
  try {
    const fixture = isolateTestDatabase(import.meta.url);
    const audio = fixture.directory("audio");
    const uploads = fixture.directory("uploads");
    assert.equal(fixture.directory("audio"), audio);
    assert.notEqual(audio, uploads);
    assert.notEqual(audio, configured);
    assert.notEqual(uploads, configured);
    await assert.rejects(() => fixture.using("concurrent", async () => fixture.using("nested", async () => {})), /nested or run concurrently/);
    const pending = fixture.using("active", async () => {
      assert.throws(() => fixture.close(), /active/);
    });
    await pending;
    fixture.close();
    assert.equal(existsSync(audio), false);
    assert.equal(existsSync(uploads), false);
    assert.equal(existsSync(configured), true);
  } finally {
    if (previous === undefined) delete process.env.PGLITE_DATA_DIR;
    else process.env.PGLITE_DATA_DIR = previous;
    rmSync(configured, { recursive: true, force: true });
  }
});

test("real audio and upload tests each use an isolated database", () => {
  for (const name of ["src/lib/audio.test.ts", "src/lib/media/chunked-upload.test.ts"]) {
    const source = readFileSync(new URL(`../../${name}`, import.meta.url), "utf8");
    assert.match(source, /testDatabases\.using\(/);
    assert.match(source, /after\(async \(\)/);
    assert.match(source, /await \(await getDriver\(\)\)\.close\(\);/);
    assert.match(source, /testDatabases\.close\(\);/);
  }
});
