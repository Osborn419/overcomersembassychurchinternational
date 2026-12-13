/**
 * Test-only: point the embedded database at a throwaway directory.
 *
 * Imported before anything that touches `@/lib/db` in a test that drives the real
 * store functions. Without this the tests would write into `data/pglite`, which is
 * a developer's working database — a test must never do that.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

if (!process.env.PGLITE_DATA_DIR) {
  process.env.PGLITE_DATA_DIR = mkdtempSync(join(tmpdir(), "oeci-media-test-"));
}
