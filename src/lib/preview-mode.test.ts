/**
 * Read-only Preview content mode.
 *
 * These tests pin the two things that decide whether a Preview deployment shows
 * a church website or a wall of 500s:
 *
 *   1. Public content reads must complete with **no database at all**, returning
 *      approved repository content or an honest empty result.
 *   2. The mode must never activate on Production. A Production deployment that
 *      loses its `DATABASE_URL` has to keep failing loudly, exactly as before —
 *      quietly serving repository content as if it were the church's published
 *      data would be a worse bug than the one this fixes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { previewContentMode, readOnlyDeployment } from "./preview-mode";

/* --------------------------------------------------------------- utilities */

const DB_VARS = ["DATABASE_URL", "POSTGRES_URL", "VERCEL_ENV", "VERCEL"] as const;

/** Run `fn` with exactly the supplied environment for the database variables. */
async function withEnv<T>(
  env: Partial<Record<(typeof DB_VARS)[number], string | undefined>>,
  fn: () => Promise<T> | T,
): Promise<T> {
  const saved = new Map<string, string | undefined>();
  for (const key of DB_VARS) saved.set(key, process.env[key]);

  for (const key of DB_VARS) delete process.env[key];
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined) process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

/**
 * Drop the cached driver promise so one test's refusal does not leak into the
 * next. The driver caches on `globalThis` so that Next.js's several module
 * instances share one PGlite; that cache is a rejection here, and reuse would
 * make a later assertion report the earlier test's message.
 */
function resetDriverCache(): void {
  const store = (globalThis as Record<symbol, unknown>)[Symbol.for("oeci.db.v1")] as
    | { driverPromise: unknown }
    | undefined;
  if (store) store.driverPromise = null;
}

/* ------------------------------------------------- the activation condition */

test("the mode activates only on an explicit Vercel preview with no database", () => {
  assert.equal(previewContentMode({ VERCEL_ENV: "preview" }), true);
  assert.equal(previewContentMode({ VERCEL_ENV: "preview", VERCEL: "1" }), true);
  // A blank value is not a configuration.
  assert.equal(previewContentMode({ VERCEL_ENV: "preview", DATABASE_URL: "   " }), true);
});

test("a preview that has a database uses the database instead", () => {
  assert.equal(
    previewContentMode({ VERCEL_ENV: "preview", DATABASE_URL: "postgresql://user:pw@host/db" }),
    false,
  );
  assert.equal(
    previewContentMode({ VERCEL_ENV: "preview", POSTGRES_URL: "postgresql://user:pw@host/db" }),
    false,
  );
});

test("the mode never activates outside an explicit preview", () => {
  /*
   * The critical cases. Production must not enter this mode even with no
   * database, and neither must a deployment whose environment is merely implied
   * by the platform being present.
   */
  assert.equal(previewContentMode({ VERCEL_ENV: "production" }), false);
  assert.equal(previewContentMode({ VERCEL_ENV: "production", VERCEL: "1" }), false);
  assert.equal(previewContentMode({ VERCEL_ENV: "development" }), false);
  assert.equal(previewContentMode({ VERCEL: "1", VERCEL_URL: "x.vercel.app" }), false);
  assert.equal(previewContentMode({}), false);
});

test("readOnlyDeployment tracks the content mode", () => {
  assert.equal(readOnlyDeployment({ VERCEL_ENV: "preview" }), true);
  assert.equal(readOnlyDeployment({ VERCEL_ENV: "production" }), false);
});

/* ------------------------------------- public content reads without a database */

test("every public content read completes with no database connected", async () => {
  await withEnv({ VERCEL_ENV: "preview" }, async () => {
    resetDriverCache();
    const content = await import("./content");

    /*
     * If a guard were missing from any one of these, the call would reach
     * `getDriver()` and reject with the read-only refusal — so resolving at all
     * is the assertion. This is the whole class of bug that produced 500s.
     */
    const pages = await Promise.all([
      content.getPage("about"),
      content.getPage("vision"),
      content.getPage("beliefs"),
      content.getPage("head-pastor"),
    ]);
    assert.deepEqual(pages, [null, null, null, null]);

    assert.deepEqual(await content.getBranches(), []);
    assert.deepEqual(await content.getTeachings(), []);
    assert.equal(await content.getTeachingBySlug("anything"), null);
    assert.deepEqual(await content.getSeries(), []);
    assert.deepEqual(await content.getAnnouncements(), []);
    assert.equal(await content.getSermonBySlug("anything"), null);
    assert.deepEqual(await content.getSermons(), []);
    assert.equal(await content.getSermonNoteBySlug("anything"), null);
    assert.deepEqual(await content.getSermonNotesForPreview(), []);
    assert.deepEqual(await content.getEvents(), []);
    assert.deepEqual(await content.getMediaLinks(), []);
    assert.deepEqual(await content.getGivingChannels(), []);
    assert.deepEqual(await content.getMinistries(), []);
    assert.deepEqual(await content.getPublishedRecognition(), []);
    assert.equal(await content.getEventBySlug("anything"), null);
  });
});

test("settings in preview are documented defaults, with registration closed", async () => {
  await withEnv({ VERCEL_ENV: "preview" }, async () => {
    resetDriverCache();
    const { getSettings } = await import("./content");
    const settings = await getSettings();

    assert.equal(settings.timezone, "Africa/Accra");
    // Nothing invented: the privacy default stays private.
    assert.equal(settings.publicByDefault, false);
    // Registration writes to a database that does not exist here.
    assert.equal(settings.registrationsOpen, false);
  });
});

test("registration is closed on preview and unaffected elsewhere", async () => {
  const { registrationsOpen } = await import("./env");

  await withEnv({ VERCEL_ENV: "preview" }, () => {
    assert.equal(registrationsOpen(), false);
  });

  // Production is untouched: the variable alone still decides.
  await withEnv({ VERCEL_ENV: "production" }, () => {
    assert.equal(registrationsOpen(), true);
  });
  await withEnv({ VERCEL_ENV: "production", REGISTRATIONS_OPEN: "false" } as never, () => {
    assert.equal(registrationsOpen(), false);
  });
});

/* ----------------------------------------- protected features stay unavailable */

test("a database query on preview is refused as read-only", async () => {
  await withEnv({ VERCEL_ENV: "preview" }, async () => {
    resetDriverCache();
    const { q } = await import("./db");
    await assert.rejects(
      () => q("SELECT 1"),
      /Preview deployments are read-only/,
      "no database is connected on preview, and writes must say so plainly",
    );
  });
});

test("production without a database still fails loudly, never silently", async () => {
  /*
   * The regression this guards: a future change that made the preview mode
   * fire on any database-less deployment would turn a Production misconfiguration
   * into a site quietly serving repository content as published data.
   */
  await withEnv({ VERCEL_ENV: "production" }, async () => {
    resetDriverCache();
    const { q } = await import("./db");
    await assert.rejects(
      () => q("SELECT 1"),
      /Database not configured/,
      "Production must not fall back to repository content",
    );
  });
});

/* ------------------------------------------------- structural guarantee */

test("every guarded read short-circuits before touching the database", () => {
  /*
   * A guard placed after `ensureMigrated()` or after a query would be dead code
   * and the page would still 500. Check the order within each function.
   */
  const source = readFileSync("src/lib/content.ts", "utf8");
  const bodies = source.split(/^export async function /m).slice(1);

  let guarded = 0;
  for (const body of bodies) {
    const name = body.slice(0, body.indexOf("("));
    const guardAt = body.indexOf("previewContentMode()");
    if (guardAt === -1) continue; // not a read path
    guarded += 1;

    for (const forbidden of ["ensureMigrated()", "await q(", "await queryOne("]) {
      const at = body.indexOf(forbidden);
      if (at === -1) continue;
      assert.ok(
        guardAt < at,
        `${name}: the preview guard must run before ${forbidden}`,
      );
    }
  }

  assert.equal(guarded, 17, "all 17 read functions carry the guard");
});
