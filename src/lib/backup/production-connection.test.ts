import { test } from "node:test";
import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import {
  assertProductionUrl,
  isPrivateRepository,
  localEnvironment,
  normalizeSupabaseRootCertificate,
  productionEnvironment,
  resolveReleaseRepo,
} from "@/lib/backup/production-connection";

const GOOD =
  "postgresql://postgres.afgjvlxvcxezjbodyumo:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full";

const TEST_PEM = readFileSync(
  join(process.cwd(), "scripts", "backup", "certs", "prod-ca-2021.crt"),
  "utf8",
).trim();

test("the Supabase CA helper preserves a complete PEM certificate", () => {
  const result = normalizeSupabaseRootCertificate(TEST_PEM);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.pem, `${TEST_PEM}\n`);
});

test("the Supabase CA helper expands literal escaped newlines", () => {
  const escaped = TEST_PEM.replace(/\n/g, "\\n");
  const result = normalizeSupabaseRootCertificate(escaped);
  assert.equal(result.ok, true);
  if (result.ok) assert.ok(result.pem.includes("\n"));
});

test("the Supabase CA helper decodes base64-encoded PEM", () => {
  const encoded = Buffer.from(TEST_PEM).toString("base64");
  const result = normalizeSupabaseRootCertificate(encoded);
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.pem, `${TEST_PEM}\n`);
});

test("the Supabase CA helper wraps a base64 certificate body as PEM", () => {
  const body = TEST_PEM
    .replace("-----BEGIN CERTIFICATE-----", "")
    .replace("-----END CERTIFICATE-----", "")
    .replace(/\s+/g, "");
  const result = normalizeSupabaseRootCertificate(body);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.ok(result.pem.startsWith("-----BEGIN CERTIFICATE-----\n"));
    assert.ok(result.pem.endsWith("-----END CERTIFICATE-----\n"));
  }
});

test("the Supabase CA helper rejects empty or unrelated text", () => {
  assert.equal(normalizeSupabaseRootCertificate(undefined).ok, false);
  assert.equal(normalizeSupabaseRootCertificate("not a certificate").ok, false);
});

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

test("the checked-in Supabase root CA matches the reviewed certificate fingerprint", () => {
  const caPath = join(process.cwd(), "scripts", "backup", "certs", "prod-ca-2021.crt");
  const certificate = new X509Certificate(readFileSync(caPath));
  assert.equal(
    certificate.fingerprint256,
    "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA",
  );
});
