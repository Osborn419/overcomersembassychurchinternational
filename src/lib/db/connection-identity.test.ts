/**
 * Tests for connection-identity verification.
 *
 * Regression tests for a real defect in an earlier version of
 * `scripts/migrate-supabase.ps1`: it required `current_user` to contain the
 * Supabase project reference. PostgreSQL reports `current_user` as the database
 * role (`postgres`) behind Supabase's shared pooler, so that guard rejected
 * correct connections and would have blocked the first production migration.
 *
 * The tests pin three things:
 *   1. `current_user = 'postgres'` is the EXPECTED result, not a failure.
 *   2. The project is established by the connection string's routing identity.
 *   3. The server identity is never treated as proof of the project.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import {
  FORBIDDEN_URL_SSL_PARAMS,
  IDENTITY_QUERY,
  projectRefFromHost,
  projectRefFromUser,
  readServerIdentity,
  serverVersionLabel,
  verifyRouting,
  verifyServerIdentity,
  type ExpectedConnection,
} from "./connection-identity";

const REF = "afgjvlxvcxezjbodyumo";

const EXPECTED: ExpectedConnection = {
  user: `postgres.${REF}`,
  host: "aws-0-eu-west-1.pooler.supabase.com",
  port: 5432,
  database: "postgres",
  projectRef: REF,
};

/** A correct production connection string. No ssl parameters, by design. */
const GOOD_URL = `postgresql://postgres.${REF}:s3cret%40pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`;

/* ------------------------------------------------------- project ref parsing */

test("projectRefFromUser extracts the ref from a pooler login user", () => {
  assert.equal(projectRefFromUser(`postgres.${REF}`), REF);
});

test("projectRefFromUser returns null for a plain role", () => {
  // A direct connection uses a plain role; it must not be mistaken for a ref.
  assert.equal(projectRefFromUser("postgres"), null);
  assert.equal(projectRefFromUser("postgres_readonly"), null);
});

test("projectRefFromUser rejects a ref-shaped suffix that is not 20 chars", () => {
  assert.equal(projectRefFromUser("postgres.abc"), null);
  assert.equal(projectRefFromUser(`postgres.${REF}x`), null);
});

test("projectRefFromHost extracts the ref from a direct-connection host", () => {
  assert.equal(projectRefFromHost(`db.${REF}.supabase.co`), REF);
  assert.equal(projectRefFromHost("aws-0-eu-west-1.pooler.supabase.com"), null);
});

/* ---------------------------------------------------- routing identity */

test("a correct production connection string verifies", () => {
  const result = verifyRouting(GOOD_URL, EXPECTED);
  assert.equal(result.ok, true, JSON.stringify(result.checks, null, 2));
  assert.equal(result.identity?.user, `postgres.${REF}`);
  assert.equal(result.identity?.host, EXPECTED.host);
  assert.equal(result.identity?.port, 5432);
  assert.equal(result.identity?.database, "postgres");
  assert.equal(result.identity?.userProjectRef, REF);
});

test("the password is percent-decoded but never part of the verdict", () => {
  // A password containing an encoded '@' must not corrupt the parsed user.
  const result = verifyRouting(GOOD_URL, EXPECTED);
  assert.equal(result.identity?.user, `postgres.${REF}`);
  assert.ok(
    !JSON.stringify(result).includes("s3cret"),
    "the verification result must not carry the password",
  );
});

test("a different project ref is rejected", () => {
  const url = GOOD_URL.replace(REF, "lreblnlicpiactqwgvle");
  const result = verifyRouting(url, EXPECTED);
  assert.equal(result.ok, false);
  const refCheck = result.checks.find((c) => c.name === "project ref in login user");
  assert.equal(refCheck?.ok, false);
  assert.match(refCheck?.detail ?? "", /lreblnlicpiactqwgvle/);
});

test("a wrong host is rejected even when the project ref matches", () => {
  // The other project in the same organisation: right ref, wrong routing.
  const url = GOOD_URL.replace("aws-0-eu-west-1", "aws-0-eu-west-2");
  const result = verifyRouting(url, EXPECTED);
  assert.equal(result.ok, false);
  assert.equal(result.checks.find((c) => c.name === "host")?.ok, false);
});

test("the transaction pooler port 6543 is rejected", () => {
  const url = GOOD_URL.replace(":5432", ":6543");
  const result = verifyRouting(url, EXPECTED);
  assert.equal(result.ok, false);
  assert.equal(result.checks.find((c) => c.name === "port")?.ok, false);
});

test("a different database name is rejected", () => {
  const url = GOOD_URL.replace(/\/postgres$/, "/otherdb");
  const result = verifyRouting(url, EXPECTED);
  assert.equal(result.ok, false);
  assert.equal(result.checks.find((c) => c.name === "database")?.ok, false);
});

test("a plain role is rejected: it cannot route to the project", () => {
  const url = `postgresql://postgres:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`;
  const result = verifyRouting(url, EXPECTED);
  assert.equal(result.ok, false);
  assert.equal(result.identity?.userProjectRef, null);
});

/* ------------------------------------------------ forbidden SSL parameters */

test("every forbidden SSL parameter is rejected", () => {
  for (const param of FORBIDDEN_URL_SSL_PARAMS) {
    const url = `${GOOD_URL}?${param}=require`;
    const result = verifyRouting(url, EXPECTED);
    assert.equal(result.ok, false, `${param} should be rejected`);
    const sslCheck = result.checks.find((c) => c.name === "no ssl parameters in the URL");
    assert.equal(sslCheck?.ok, false, `${param} should fail the SSL check`);
  }
});

test("sslmode=disable is rejected (it would disable TLS entirely)", () => {
  const result = verifyRouting(`${GOOD_URL}?sslmode=disable`, EXPECTED);
  assert.equal(result.ok, false);
});

test("a malformed URL is rejected rather than throwing", () => {
  const result = verifyRouting("not-a-url", EXPECTED);
  assert.equal(result.ok, false);
  assert.equal(result.identity, null);
  assert.equal(result.checks[0]?.name, "connection string");
});

/* ------------------------------------------- connection identity (the fix) */

test("current_user = 'postgres' is the expected result, not a failure", () => {
  /*
   * The regression. Supabase's shared pooler logs in as
   * `postgres.<project-ref>` for routing, but PostgreSQL reports the database
   * role behind the pooler. The earlier script failed here; it must pass.
   */
  const checks = verifyServerIdentity(
    {
      currentUser: "postgres",
      currentDatabase: "postgres",
      serverVersion: "PostgreSQL 17.12 on x86_64-pc-linux-gnu, compiled by gcc, 64-bit",
    },
    { currentUser: "postgres", currentDatabase: "postgres" },
  );

  assert.equal(checks.every((c) => c.ok), true, JSON.stringify(checks, null, 2));
  assert.equal(checks.find((c) => c.name === "current_user")?.ok, true);
});

test("a current_user without the project ref passes and is described as a role", () => {
  const checks = verifyServerIdentity(
    { currentUser: "postgres", currentDatabase: "postgres", serverVersion: "PostgreSQL 17.12" },
    { currentUser: "postgres", currentDatabase: "postgres" },
  );
  const userCheck = checks.find((c) => c.name === "current_user");
  assert.equal(userCheck?.ok, true);
  assert.match(
    userCheck?.detail ?? "",
    /database role/i,
    "the detail must say current_user is a database role, not project proof",
  );
  assert.doesNotMatch(userCheck?.detail ?? "", new RegExp(REF));
});

test("current_user is never used to assert the project reference", () => {
  /*
   * Two different projects return the same current_user. If the check depended
   * on the project ref it could not distinguish them — and if it demanded the
   * ref it would reject both. Either way it is not project proof.
   */
  const projectA = verifyServerIdentity(
    { currentUser: "postgres", currentDatabase: "postgres", serverVersion: "PostgreSQL 17.12" },
    { currentUser: "postgres", currentDatabase: "postgres" },
  );
  const projectB = verifyServerIdentity(
    { currentUser: "postgres", currentDatabase: "postgres", serverVersion: "PostgreSQL 17.12" },
    { currentUser: "postgres", currentDatabase: "postgres" },
  );
  assert.deepEqual(projectA, projectB);

  for (const check of projectA) {
    assert.doesNotMatch(check.detail, /project/i, "server checks must not claim project identity");
  }
});

test("an unexpected current_user is still rejected", () => {
  const checks = verifyServerIdentity(
    { currentUser: "authenticator", currentDatabase: "postgres", serverVersion: "PostgreSQL 17.12" },
    { currentUser: "postgres", currentDatabase: "postgres" },
  );
  assert.equal(checks.find((c) => c.name === "current_user")?.ok, false);
});

test("a wrong database is rejected", () => {
  const checks = verifyServerIdentity(
    { currentUser: "postgres", currentDatabase: "otherdb", serverVersion: "PostgreSQL 17.12" },
    { currentUser: "postgres", currentDatabase: "postgres" },
  );
  assert.equal(checks.find((c) => c.name === "current_database")?.ok, false);
});

test("a missing server version is reported", () => {
  const checks = verifyServerIdentity(
    { currentUser: "postgres", currentDatabase: "postgres", serverVersion: "  " },
    { currentUser: "postgres", currentDatabase: "postgres" },
  );
  assert.equal(checks.find((c) => c.name === "server version")?.ok, false);
});

/* ------------------------------------------------------------ row parsing */

test("readServerIdentity normalises driver row keys", () => {
  assert.deepEqual(
    readServerIdentity({
      current_database: "postgres",
      current_user: "postgres",
      server_version: "PostgreSQL 17.12",
    }),
    {
      currentUser: "postgres",
      currentDatabase: "postgres",
      serverVersion: "PostgreSQL 17.12",
      serverAddress: null,
    },
  );
});

test("readServerIdentity tolerates a missing row", () => {
  const identity = readServerIdentity(undefined);
  assert.equal(identity.currentUser, "");
  assert.equal(identity.currentDatabase, "");
});

test("serverVersionLabel trims build details", () => {
  assert.equal(
    serverVersionLabel("PostgreSQL 17.12 on x86_64-pc-linux-gnu, compiled by gcc, 64-bit"),
    "PostgreSQL 17.12",
  );
  assert.equal(serverVersionLabel(""), "unknown");
});

/* ------------------------------------- against a real PostgreSQL engine */

test("the identity query returns current_user = 'postgres' on a real engine", async () => {
  /*
   * Executes IDENTITY_QUERY against PostgreSQL itself (PGlite, in memory) so the
   * expected shape is proven rather than assumed. This is the same statement the
   * PowerShell runner issues, and the result the migrated script must accept.
   */
  const db = await PGlite.create();
  try {
    const result = await db.query<Record<string, unknown>>(IDENTITY_QUERY);
    const identity = readServerIdentity(result.rows[0]);

    assert.equal(identity.currentUser, "postgres");
    assert.equal(identity.currentDatabase, "postgres");
    assert.match(identity.serverVersion, /^PostgreSQL /);

    const checks = verifyServerIdentity(identity, {
      currentUser: "postgres",
      currentDatabase: "postgres",
    });
    assert.equal(
      checks.every((c) => c.ok),
      true,
      `expected the real engine's identity to verify: ${JSON.stringify(checks, null, 2)}`,
    );
  } finally {
    await db.close();
  }
});
