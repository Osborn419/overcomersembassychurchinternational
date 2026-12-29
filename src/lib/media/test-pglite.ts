/**
 * Test-only: point the embedded database at a throwaway directory.
 *
 * Imported before anything that touches `@/lib/db` in a test that drives the real
 * store functions. Every test file gets its own fixture database: even an explicit
 * PGLITE_DATA_DIR must not let two concurrently loaded test files insert the same
 * fixture email or modify each other's data. Cleanup is handled in the test file.
 */
import { isolateTestDatabase } from "../../../scripts/lib/test-database.mjs";

export const testDatabases = isolateTestDatabase(import.meta.url);
