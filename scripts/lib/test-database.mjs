import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** An independent fixture database for a test file, even when a shared dir is set. */
export function isolateTestDatabase(label) {
  const root = mkdtempSync(join(tmpdir(), "oeci-test-"));
  const directories = new Map();
  const previous = process.env.PGLITE_DATA_DIR;
  let active = false;
  process.env.PGLITE_DATA_DIR = root;

  return {
    directory(name) {
      let directory = directories.get(name);
      if (!directory) {
        directory = join(root, name);
        directories.set(name, directory);
      }
      return directory;
    },
    async using(name, run) {
      if (active) throw new Error("test database fixtures cannot be nested or run concurrently");
      active = true;
      process.env.PGLITE_DATA_DIR = join(root, name);
      try {
        return await run();
      } finally {
        active = false;
        process.env.PGLITE_DATA_DIR = root;
      }
    },
    close() {
      if (active) throw new Error("cannot delete an active test database fixture");
      if (previous === undefined) delete process.env.PGLITE_DATA_DIR;
      else process.env.PGLITE_DATA_DIR = previous;
      rmSync(root, { recursive: true, force: true });
    },
  };
}
