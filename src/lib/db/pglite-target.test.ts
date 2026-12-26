/**
 * Tests for the PGlite target guard.
 *
 * These are the regression tests for the question "can this script accidentally
 * write to a production database through an unexpected connection configuration?"
 * They cover both directions: the guard must refuse real hazards, and it must not
 * refuse ordinary local work (a guard that fires on `/home/prodriguez` gets deleted
 * by the next person, which is how a real protection disappears).
 *
 * No database is opened and no directory is created. Every filesystem fact is
 * injected, so each rule can be proven in isolation.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isAbsolute, resolve } from "node:path";
import {
  assertEmbeddedSession,
  assertSafePgliteTarget,
  classifyTarget,
  liveServerPid,
  looksLikeDataDirectory,
  productionSegment,
  UnsafeDatabaseTarget,
} from "./pglite-target";

/**
 * Test environments are partial on purpose: these tests are about which keys are
 * *set*, and the repo augments NodeJS.ProcessEnv with required members.
 */
const env = (values: Record<string, string> = {}): NodeJS.ProcessEnv =>
  values as unknown as NodeJS.ProcessEnv;

/** An environment with nothing set, for the "clean" cases. */
const cleanEnv = env();

/** A fake on-disk PGlite directory: exists, is a directory, has the PG layout. */
function fakeCluster({ pidLine }: { pidLine?: string | null } = {}) {
  return {
    exists: (path: string) =>
      path.endsWith("PG_VERSION") || path.endsWith("base") || path.endsWith("global") ||
      path.endsWith("postmaster.pid") || !path.includes(".") ? true : true,
    isDirectory: () => true,
    pidLine: () => (pidLine === undefined ? null : pidLine),
    isRunning: () => false,
  };
}

/** The same, but with a real server holding the directory. */
function fakeLiveCluster(pid = 4242) {
  return {
    exists: () => true,
    isDirectory: () => true,
    pidLine: () => String(pid),
    isRunning: () => true,
  };
}

/* --------------------------------------------------- classification */

test("a plain directory is resolved to an absolute filesystem path", () => {
  const t = classifyTarget("./data/pglite");
  assert.equal(t.kind, "filesystem");
  // `isAbsolute`, not `startsWith("/")`: on Windows the resolved path starts with a
  // drive letter (`C:\\...`), and the old assertion failed there for a reason that
  // had nothing to do with the guard.
  assert.ok(isAbsolute(t.path), t.path);
});

test("memory and idb URIs are recognised as non-durable", () => {
  assert.equal(classifyTarget("memory://").kind, "memory");
  assert.equal(classifyTarget("idb://oeci").kind, "idb");
});

test("a connection string is refused by name, not silently treated as a path", () => {
  assert.throws(
    () => classifyTarget("postgresql://user:pw@db.example.com:5432/app"),
    (error: unknown) =>
      error instanceof UnsafeDatabaseTarget && /no network driver|connection string/i.test(error.message),
  );
});

/* ------------------------------------------------- production segment */

test("production segments are matched as whole segments only", () => {
  assert.equal(productionSegment("/srv/prod/pgdata"), "prod");
  assert.equal(productionSegment("/srv/production/pgdata"), "production");
  assert.equal(productionSegment("/var/lib/live/db"), "live");
  assert.equal(productionSegment("/srv/prd/pgdata"), "prd");
});

test("production segments are found whichever separator the path uses", () => {
  // Windows paths arrive with backslashes, and operators paste them with forward
  // slashes. Splitting on `sep` alone made `C:/srv/prod/pgdata` a single segment,
  // so the guard passed a production path on Linux and on Windows alike.
  assert.equal(productionSegment("C:\\srv\\prod\\pgdata"), "prod");
  assert.equal(productionSegment("C:/srv/prod/pgdata"), "prod");
  assert.equal(productionSegment("D:\\apps\\live\\db"), "live");
  assert.equal(productionSegment("D:/apps/live/db"), "live");
  // Mixed separators, because that is what a half-copied env value looks like.
  assert.equal(productionSegment("C:\\srv/prod/pgdata"), "prod");
  assert.equal(productionSegment("C:\\srv/live\\db"), "live");
  // And the whole-segment rule still holds on both, in both directions.
  assert.equal(productionSegment("C:\\Users\\prodriguez\\db"), null);
  assert.equal(productionSegment("C:/Users/prodriguez/db"), null);
  assert.equal(productionSegment("C:\\srv\\product-tools\\db"), null);
});

test("a path that merely contains the letters 'prod' is NOT treated as production", () => {
  // The old /prod/i test refused all three of these. That was the bug.
  assert.equal(productionSegment("/home/prodriguez/dev/oeci-db"), null);
  assert.equal(productionSegment("/srv/apps/product-tools/db"), null);
  assert.equal(productionSegment("/tmp/oeci-reproduction-db"), null);
});

/* ------------------------------------------------ positive assertions */

test("a missing directory is refused, because PGlite would create an empty one", () => {
  assert.throws(
    () =>
      assertSafePgliteTarget("/tmp/does-not-exist-at-all", {
        env: cleanEnv,
        probe: { ...fakeCluster(), exists: () => false },
      }),
    (error: unknown) => error instanceof UnsafeDatabaseTarget && /does not exist/i.test(error.message),
  );
});

/** Resolved once, the same way the guard resolves an env value. */
const notACluster = resolve("/tmp/not-a-cluster");

test("an existing directory that is not a Postgres data directory is refused", () => {
  assert.throws(
    () =>
      assertSafePgliteTarget(notACluster, {
        env: cleanEnv,
        probe: {
          // Compare against the same resolved path the guard sees. The old
          // `endsWith("/tmp/not-a-cluster")` matched nothing on Windows, so this case
          // failed there as "does not exist" instead of "not a Postgres data
          // directory" — a different rule, and a false failure.
          exists: (path) => path === notACluster,
          isDirectory: () => true,
          pidLine: () => null,
        },
      }),
    (error: unknown) => error instanceof UnsafeDatabaseTarget && /not a Postgres data directory/i.test(error.message),
  );
});

test("a live Postgres server holding the directory is refused", () => {
  // The decisive case: a real cluster mounted at a neutral path such as /mnt/pgdata.
  // The old substring test passed this straight through.
  assert.throws(
    () => assertSafePgliteTarget("/mnt/pgdata", { env: cleanEnv, probe: fakeLiveCluster() }),
    (error: unknown) =>
      error instanceof UnsafeDatabaseTarget && /live Postgres server \(pid 4242\)/i.test(error.message),
  );
});

test("a URL in DATABASE_URL is refused, because the script would silently ignore it", () => {
  // Catches the dangerous misunderstanding: operator sets DATABASE_URL expecting a
  // hosted write, and this script writes locally instead.
  assert.throws(
    () =>
      assertSafePgliteTarget("/tmp/oeci-target-test", {
        env: env({ DATABASE_URL: "postgresql://u:p@host:5432/db" }),
        probe: fakeCluster(),
      }),
    (error: unknown) => error instanceof UnsafeDatabaseTarget && /DATABASE_URL/.test(error.message),
  );
});

test("POSTGRES_URL is refused when the directory looks perfect", () => {
  assert.throws(
    () =>
      assertSafePgliteTarget("/tmp/oeci-target-test", {
        env: env({ POSTGRES_URL: "postgres://u:p@host/db" }),
        probe: fakeCluster(),
      }),
    (error: unknown) => error instanceof UnsafeDatabaseTarget && /POSTGRES_URL/.test(error.message),
  );
});

test("an in-memory store is refused, since a successful run would persist nothing", () => {
  assert.throws(
    () => assertSafePgliteTarget("memory://", { env: cleanEnv }),
    (error: unknown) => error instanceof UnsafeDatabaseTarget && /would not persist/i.test(error.message),
  );
});

test("an empty or missing PGLITE_DATA_DIR is refused", () => {
  assert.throws(() => assertSafePgliteTarget(undefined, { env: cleanEnv }), UnsafeDatabaseTarget);
  assert.throws(() => assertSafePgliteTarget("   ", { env: cleanEnv }), UnsafeDatabaseTarget);
});

test("a correctly formed local PGlite directory is accepted", () => {
  assert.doesNotThrow(() =>
    assertSafePgliteTarget("/tmp/oeci-fine", { env: cleanEnv, probe: fakeCluster() }),
  );
});

/* --------------------------------------------------- pid discrimination */

test("PGlite's negative placeholder pid is not mistaken for a live server", () => {
  // Real PGlite data directories contain "-42" in postmaster.pid.
  assert.equal(liveServerPid("/tmp/pglite-like", fakeCluster({ pidLine: "-42" })), null);
});

test("a positive pid that is running is reported", () => {
  assert.equal(liveServerPid("/tmp/live-like", fakeLiveCluster(99)), 99);
});

test("a positive pid that is not running is treated as a stale marker", () => {
  assert.equal(
    liveServerPid("/tmp/stale", { ...fakeCluster({ pidLine: "12345" }), isRunning: () => false }),
    null,
  );
});

test("the PGlite PG layout is detected by content, not by name", () => {
  assert.equal(looksLikeDataDirectory("/x", () => true), true);
  assert.equal(looksLikeDataDirectory("/x", (p) => p.endsWith("PG_VERSION")), false);
});

/* ------------------------------------------- runtime embedded proof */

test("a session that reports no server address is accepted", () => {
  assert.doesNotThrow(() => assertEmbeddedSession({ embedded: true, version: "19.0" }, "/tmp/db"));
});

test("a session answering over the network is refused before any write", () => {
  assert.throws(
    () => assertEmbeddedSession({ embedded: false, version: "15.4" }, "/tmp/db"),
    (error: unknown) =>
      error instanceof UnsafeDatabaseTarget && /answered over a network connection/i.test(error.message),
  );
});

test("an unverifiable session is refused rather than assumed safe", () => {
  assert.throws(
    () => assertEmbeddedSession(undefined, "/tmp/db"),
    (error: unknown) => error instanceof UnsafeDatabaseTarget && /could not verify/i.test(error.message),
  );
});
