import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assertProductionUrl,
  isPrivateRepository,
  localEnvironment,
  productionEnvironment,
  resolveReleaseRepo,
} from "@/lib/backup/production-connection";

const GOOD =
  "postgresql://postgres.afgjvlxvcxezjbodyumo:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full";

test("the session pooler URL with verify-full is accepted", () => {
  const result = assertProductionUrl(GOOD);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.host, "aws-0-eu-west-1.pooler.supabase.com");
    assert.equal(result.database, "postgres");
    assert.equal(result.user, "postgres.afgjvlxvcxezjbodyumo");
  }
});

test("a connection that would not be verified is refused", () => {
  for (const url of [
    GOOD.replace("verify-full", "require"),
    GOOD.replace("verify-full", "prefer"),
    "postgresql://postgres.afgjvlxvcxezjbodyumo:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres",
  ]) {
    const result = assertProductionUrl(url);
    assert.equal(result.ok, false, url);
    if (!result.ok) assert.match(result.reason, /verify-full/);
  }
});

test("the transaction pooler and other ports are refused", () => {
  const transaction = assertProductionUrl(GOOD.replace(":5432", ":6543"));
  assert.equal(transaction.ok, false);
  if (!transaction.ok) assert.match(transaction.reason, /transaction pooler/);

  const direct = assertProductionUrl(GOOD.replace(":5432", ":5433"));
  assert.equal(direct.ok, false);
});

test("a host that is not the Supabase pooler is refused", () => {
  const result = assertProductionUrl(GOOD.replace("aws-0-eu-west-1.pooler.supabase.com", "db.example.com"));
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.reason, /Supabase pooler/);
});

test("a URL without a password is refused rather than prompting", () => {
  const result = assertProductionUrl(GOOD.replace(":pw@", "@"));
  assert.equal(result.ok, false);
  if (!result.ok) assert.match(result.reason, /no password/);
});

test("an empty or malformed URL is refused", () => {
  assert.equal(assertProductionUrl(undefined).ok, false);
  assert.equal(assertProductionUrl("").ok, false);
  assert.equal(assertProductionUrl("not a url").ok, false);
});

test("the production environment pins the CA and verify-full", () => {
  const env = productionEnvironment("/runner/ca.pem");
  assert.equal(env.PGSSLMODE, "verify-full");
  assert.equal(env.PGSSLROOTCERT, "/runner/ca.pem");
  assert.equal(env.PGOPTIONS, "");
  assert.equal(Object.prototype.hasOwnProperty.call(env, "PGSERVICEFILE"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(env, "PGSERVICE"), false);
});

test("the local restore environment never carries production TLS or a password", () => {
  const env = localEnvironment();
  assert.equal(env.PGSSLMODE, "disable");
  assert.equal(env.PGPASSWORD, "");
  assert.equal(env.PGSSLROOTCERT, "");
  assert.equal(Object.prototype.hasOwnProperty.call(env, "PGSERVICEFILE"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(env, "PGSERVICE"), false);
});

test("a release target is required and is never inferred", () => {
  assert.equal(resolveReleaseRepo(undefined).ok, false);
  assert.equal(resolveReleaseRepo("").ok, false);
  const bad = resolveReleaseRepo("just-a-name");
  assert.equal(bad.ok, false);
  const good = resolveReleaseRepo("Osborn419/oeci-backups");
  assert.equal(good.ok, true);
  if (good.ok) assert.equal(good.repo, "Osborn419/oeci-backups");
});

test("a destination is only usable when it reports itself private", () => {
  assert.equal(isPrivateRepository({ private: true }), true);
  assert.equal(isPrivateRepository({ private: false }), false);
  assert.equal(isPrivateRepository({ private: "true" }), false, "a string is not a yes");
  assert.equal(isPrivateRepository({}), false);
  assert.equal(isPrivateRepository(null as unknown as { private?: unknown }), false);
});
