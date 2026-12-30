import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDatabasePoolerUrl } from "../env";

const SESSION_URL =
  "postgresql://postgres.abcdefghijklmnop:p%40ss%3Aw0rd@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?application_name=oeci";

test("default pooler mode leaves the existing connection URL byte-for-byte unchanged", () => {
  assert.equal(resolveDatabasePoolerUrl(SESSION_URL, undefined), SESSION_URL);
});

test("transaction mode changes only the shared Supabase pooler port", () => {
  const actual = new URL(resolveDatabasePoolerUrl(SESSION_URL, "transaction"));
  const original = new URL(SESSION_URL);

  assert.equal(actual.protocol, original.protocol);
  assert.equal(actual.username, original.username);
  assert.equal(actual.password, original.password);
  assert.equal(actual.hostname, original.hostname);
  assert.equal(actual.port, "6543");
  assert.equal(actual.pathname, original.pathname);
  assert.equal(actual.search, original.search);
});

test("transaction mode is idempotent for an already-correct transaction URL", () => {
  const transactionUrl = SESSION_URL.replace(":5432/", ":6543/");
  assert.equal(resolveDatabasePoolerUrl(transactionUrl, "transaction"), transactionUrl);
});

test("transaction mode refuses a direct or unrelated database hostname", () => {
  const direct = SESSION_URL.replace(
    "aws-0-eu-west-1.pooler.supabase.com",
    "db.abcdefghijklmnop.supabase.co",
  );
  assert.throws(
    () => resolveDatabasePoolerUrl(direct, "transaction"),
    /Supabase shared-pooler hostname/,
  );

  const lookalike = SESSION_URL.replace(
    "aws-0-eu-west-1.pooler.supabase.com",
    "aws-0-eu-west-1.pooler.supabase.com.attacker.example",
  );
  assert.throws(
    () => resolveDatabasePoolerUrl(lookalike, "transaction"),
    /Supabase shared-pooler hostname/,
  );
});

test("transaction mode refuses an unexpected port rather than guessing", () => {
  assert.throws(
    () => resolveDatabasePoolerUrl(SESSION_URL.replace(":5432/", ":5433/"), "transaction"),
    /expected shared session-pooler port 5432 or transaction port 6543/,
  );
});

test("unknown pooler modes fail closed", () => {
  assert.throws(
    () => resolveDatabasePoolerUrl(SESSION_URL, "direct"),
    /Unsupported DB_POOLER_MODE/,
  );
});

test("transaction mode refuses malformed connection URLs", () => {
  assert.throws(
    () => resolveDatabasePoolerUrl("not-a-database-url", "transaction"),
    /requires a valid Supabase connection URL/,
  );
});
