/**
 * The TypeScript loader the operational scripts depend on - on Windows.
 *
 * THE BUG
 * -------
 * Read-only production verification failed at phase 5 ("PostgreSQL connection
 * identity") on a Windows machine with:
 *
 *     Error: EISDIR: illegal operation on a directory, read
 *
 * `scripts/verify-connection-identity.ts` begins with
 *
 *     import { getDriver } from "../src/lib/db";
 *
 * `src/lib/db` is a directory that contains `index.ts`. To find a candidate the
 * loader used
 *
 *     existsSync(new URL(url + suffix).pathname)
 *
 * `URL.pathname` is not a filesystem path. On Windows, `file:///C:/repo/src/lib/db`
 * has the pathname `/C:/repo/src/lib/db`; the leading slash makes it a rooted path
 * on the current drive, so every candidate missed. The loader then returned the
 * extensionless URL unchanged, and Node tried to read the directory
 * `C:\repo\src\lib\db` as a module - which is exactly the EISDIR the operator saw.
 *
 * THE SAME BUG WITHOUT WINDOWS
 * ----------------------------
 * `URL.pathname` is also percent-encoded. An import reached through a directory
 * whose name contains a space (`C:\Users\First Last\...`) yields `%20` in the
 * pathname, so `existsSync` misses on every platform. That half of the bug is
 * reproducible on Linux, which is why this file runs in the ordinary suite as
 * well as on the Windows job in `.github/workflows/windows-ts-loader.yml`.
 *
 * These tests exercise the real loader - they import `scripts/ts-loader.mjs` and
 * call its `resolve()`, and they run a real fixture script through
 * `node --import ./scripts/register.mjs`. They are not source-text assertions.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = process.cwd();
const LOADER_URL = pathToFileURL(path.join(ROOT, "scripts", "ts-loader.mjs")).href;

interface ResolveResult {
  url: string;
}

type NextResolve = (specifier: string, context: unknown) => Promise<ResolveResult>;

interface Loader {
  resolve: (
    specifier: string,
    context: { parentURL?: string },
    nextResolve: NextResolve,
  ) => Promise<ResolveResult>;
}

/** Bind to the loader a script would actually get, from the filesystem. */
async function loadLoader(): Promise<Loader> {
  return (await import(LOADER_URL)) as Loader;
}

const parentInScripts = pathToFileURL(path.join(ROOT, "scripts", "fixture.ts")).href;
const parentInSrcLib = pathToFileURL(path.join(ROOT, "src", "lib", "fixture.ts")).href;

function neverResolve(specifier: string): never {
  throw new Error(
    `the loader handed "${specifier}" back to Node instead of resolving it to a file; ` +
      "that is how a directory import becomes EISDIR at read time",
  );
}

/** The assertion that would have caught the failure: a real file, never a directory. */
function assertResolvesToFile(result: ResolveResult, specifier: string): string {
  const fsPath = fileURLToPath(result.url);

  assert.ok(
    existsSync(fsPath),
    `"${specifier}" resolved to ${fsPath}, which does not exist (url: ${result.url})`,
  );

  const stats = statSync(fsPath);
  assert.ok(
    stats.isFile(),
    `"${specifier}" resolved to ${fsPath}, which is ${stats.isDirectory() ? "a directory" : "not a file"} (url: ${result.url})`,
  );
  assert.match(fsPath, /\.tsx?$/, `"${specifier}" resolved to ${fsPath}, not a TypeScript file`);

  return fsPath;
}

/* ------------------------------------------------- the loader's own resolve() */

test("extensionless imports resolve to files, not to directories", async () => {
  /*
   * `../src/lib/db` and `@/lib/db` are the phase-5 shape: a directory with an
   * index.ts. The others cover a plain file, a nested file, and both spellings
   * of the same target.
   */
  const cases = [
    { specifier: "../src/lib/db", parentURL: parentInScripts },
    { specifier: "../src/lib/env", parentURL: parentInScripts },
    { specifier: "@/lib/db", parentURL: parentInScripts },
    { specifier: "@/lib/db/migrate", parentURL: parentInScripts },
    { specifier: "@/lib/env", parentURL: parentInScripts },
    { specifier: "./db/migrate", parentURL: parentInSrcLib },
  ];

  const { resolve } = await loadLoader();

  for (const { specifier, parentURL } of cases) {
    const result = await resolve(specifier, { parentURL }, neverResolve);
    const fsPath = assertResolvesToFile(result, specifier);
    const relative = path.relative(ROOT, fsPath);
    assert.ok(!relative.startsWith(".."), `${specifier} escaped the repository: ${fsPath}`);
  }
});

test("a path segment that needs URL-decoding still resolves", async () => {
  /*
   * `URL.pathname` percent-encodes, so `existsSync` against it fails for any
   * repository whose path contains a space. This is the portable half of the
   * Windows failure, and it reproduces on Linux.
   */
  const dir = mkdtempSync(path.join(ROOT, "scripts", ".loader fixture-"));
  try {
    writeFileSync(path.join(dir, "target.ts"), 'export const marker = "decoded path segment";\n');

    const { resolve } = await loadLoader();
    const specifier = `./${path.basename(dir)}/target`;
    assert.ok(specifier.includes(" "), "the fixture directory must contain a space");

    const result = await resolve(specifier, { parentURL: parentInScripts }, neverResolve);
    const fsPath = assertResolvesToFile(result, specifier);
    assert.equal(path.basename(fsPath), "target.ts");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an import that cannot be resolved is left to Node's own error", async () => {
  /*
   * Falling back to `nextResolve` matters for diagnosis: Node reports
   * ERR_MODULE_NOT_FOUND naming the specifier, instead of the loader handing
   * back a path that later fails with a misleading EISDIR.
   */
  const { resolve } = await loadLoader();
  let deferred = "";

  const result = await resolve("../src/lib/does-not-exist", { parentURL: parentInScripts }, () => {
    deferred = "deferred";
    return Promise.resolve({ url: "node:fs" });
  });

  assert.equal(deferred, "deferred", "an unresolvable specifier must be deferred to Node");
  assert.equal(result.url, "node:fs");
});

/* ------------------------------------------- the real entry point, end to end */

test("a script importing ../src/lib/db and @/lib/db runs through the loader", () => {
  /*
   * The phase-5 shape, end to end: a real .ts entry point, the real register
   * hook, extensionless relative imports and `@/` aliases, including imports
   * that name a directory. Before the fix this exits non-zero on Windows with
   * `EISDIR: illegal operation on a directory, read`.
   */
  const fixtureDir = mkdtempSync(path.join(ROOT, "scripts", ".loader fixture-"));
  const fixturePath = path.join(fixtureDir, "fixture.ts");

  try {
    writeFileSync(
      fixturePath,
      [
        // The directory imports come first so a failure reports the same
        // EISDIR the operator saw at phase 5, not a neighbouring ENOENT.
        // The exact import list of scripts/verify-connection-identity.ts, the
        // script phase 5 runs: the directory import that produced EISDIR, and
        // the nested file next to it.
        'import { getDriver } from "../../src/lib/db";',
        'import { IDENTITY_QUERY } from "../../src/lib/db/connection-identity";',
        'import { getDriver as aliasDriver } from "@/lib/db";',
        'import { previewContentMode } from "../../src/lib/preview-mode";',
        'import { dbDriver, databaseUrl } from "@/lib/env";',
        "",
        'console.log("loader-fixture " + JSON.stringify({',
        '  relativeFile: typeof previewContentMode,',
        '  aliasFile: typeof dbDriver,',
        '  relativeDirectory: typeof getDriver,',
        '  aliasDirectory: typeof aliasDriver,',
        '  nestedFile: typeof IDENTITY_QUERY,',
        '  driver: dbDriver(),',
        '  hasUrl: Boolean(databaseUrl()),',
        "}));",
        "",
      ].join("\n"),
    );

    const result = spawnSync(
      process.execPath,
      [
        "--experimental-strip-types",
        "--no-warnings",
        "--import",
        "./scripts/register.mjs",
        path.relative(ROOT, fixturePath),
      ],
      {
        cwd: ROOT,
        encoding: "utf8",
        // A driver is never opened: getDriver() is only referenced, never called.
        env: { ...process.env, DB_DRIVER: "pglite", DATABASE_URL: "" },
      },
    );

    const inline = `${result.stdout ?? ""}${result.stderr ?? ""}`;
    assert.equal(
      result.status,
      0,
      `the fixture did not run (exit ${result.status}). Output:\n${inline.trim()}`,
    );
    assert.doesNotMatch(inline, /EISDIR/, "the loader handed Node a directory to read");

    const reported = /loader-fixture (\{[^}]*\})/.exec(inline);
    assert.ok(reported, `the fixture produced no report. Output:\n${inline.trim()}`);
    const report = JSON.parse(reported[1]) as Record<string, unknown>;
    assert.equal(report.relativeFile, "function");
    assert.equal(report.aliasFile, "function");
    assert.equal(report.relativeDirectory, "function");
    assert.equal(report.aliasDirectory, "function");
    assert.equal(report.nestedFile, "string");
    assert.equal(report.driver, "pglite");
  } finally {
    rmSync(fixtureDir, { recursive: true, force: true });
  }
});
