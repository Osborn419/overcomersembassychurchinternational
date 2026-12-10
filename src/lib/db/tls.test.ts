/**
 * TLS-configuration tests.
 *
 * The point of these tests: `rejectUnauthorized: true` is worth nothing if TLS
 * itself can be switched off, and `pg` *does* let a connection string switch it
 * off. `ConnectionParameters` merges as
 *
 *     Object.assign({}, config, parse(config.connectionString))
 *
 * so a `sslmode`/`ssl` parameter in `DATABASE_URL` replaces the `ssl` object the
 * application builds — and `sslmode=no-verify` is mapped by `pg` to
 * `{ rejectUnauthorized: false }`. Every case below is a way that could have
 * happened; each must now fail closed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { databaseTlsConfig, databaseCaCertificate, tlsIsMandatory } from "../env";

/** A realistic Supabase session-pooler URL (port 5432, percent-encoded password). */
const SUPABASE =
  "postgresql://postgres.abcdefghijklmnop:p%40ss%3Aw0rd@aws-0-eu-west-2.pooler.supabase.com:5432/postgres";

const PEM = [
  "-----BEGIN CERTIFICATE-----",
  "MIIDxDCCAqygAwIBAgIUY2VydGlmaWNhdGUtZm9yLXRlc3Rz",
  "-----END CERTIFICATE-----",
].join("\n");

/** Deployment environment: this is production as far as the policy is concerned. */
const production = (extra: Record<string, string> = {}) => ({
  VERCEL: "1",
  NODE_ENV: "production",
  ...extra,
});

/* ------------------------------------------------ rejected SSL parameters */

test("sslmode=disable is rejected on a deployment", () => {
  assert.throws(
    () => databaseTlsConfig(`${SUPABASE}?sslmode=disable`, production()),
    (error: Error) => {
      assert.match(error.message, /insecure TLS setting/i);
      assert.match(error.message, /DB_SSL_CA/);
      return true;
    },
    "a production connection must never be allowed to disable TLS",
  );
});

test("ssl=false is rejected on a deployment", () => {
  assert.throws(
    () => databaseTlsConfig(`${SUPABASE}?ssl=false`, production()),
    /insecure TLS setting/i,
    "ssl=false must not disable TLS",
  );
});

test("ssl=0 is rejected on a deployment", () => {
  assert.throws(() => databaseTlsConfig(`${SUPABASE}?ssl=0`, production()), /insecure TLS setting/i);
});

test("sslmode=no-verify is rejected on a deployment", () => {
  /*
   * The most dangerous case: pg maps this to { rejectUnauthorized: false }, i.e.
   * TLS stays on but verification — and therefore the handshake's identity
   * guarantee — is gone.
   */
  assert.throws(
    () => databaseTlsConfig(`${SUPABASE}?sslmode=no-verify`, production()),
    /insecure TLS setting/i,
    "sslmode=no-verify must be refused, not silently honoured",
  );
});

test("sslmode=require is also rejected: it would replace the explicit TLS config", () => {
  /*
   * Not insecure in itself, but it overrides the `ssl` object we pass (dropping
   * the CA), so the CA would silently have no effect. Rejecting with an
   * explanation beats a mysterious certificate failure later.
   */
  assert.throws(
    () => databaseTlsConfig(`${SUPABASE}?sslmode=require`, production({ DB_SSL_CA: PEM })),
    (error: Error) => {
      assert.match(error.message, /would override the application's TLS configuration/);
      assert.match(error.message, /DB_SSL_CA/);
      return true;
    },
  );
});

test("sslrootcert and sslcert are rejected: DB_SSL_CA is the supported CA path", () => {
  for (const param of ["sslrootcert=/etc/ca.crt", "sslcert=/etc/client.crt", "sslkey=/etc/k"]) {
    assert.throws(
      () => databaseTlsConfig(`${SUPABASE}?${param}`, production()),
      /DB_SSL_CA/,
      `${param} must be refused with a pointer to DB_SSL_CA`,
    );
  }
});

/* ------------------------------------------------------- the good path */

test("a normal Supabase connection string works with the supplied CA", () => {
  const tls = databaseTlsConfig(SUPABASE, production({ DB_SSL_CA: PEM }));
  assert.equal(tls.rejectUnauthorized, true, "verification must stay on");
  assert.equal(tls.ca, PEM, "the CA must be passed through to the driver");
});

test("the CA is not discarded by connection-string parsing", () => {
  /*
   * Regression guard: because pg lets the connection string win, a URL with any
   * SSL parameter would have dropped this CA. With no SSL parameters the URL adds
   * nothing, so the CA reaches the driver intact.
   */
  const env = production({ DB_SSL_CA: PEM });
  const tls = databaseTlsConfig(SUPABASE, env);
  assert.ok(tls.ca?.includes("-----BEGIN CERTIFICATE-----"));
  // And the same value the driver would use is what the preflight reports.
  assert.equal(tls.ca, databaseCaCertificate(env));
});

test("escaped-newline CA (what `vercel env add` produces) is normalised", () => {
  const tls = databaseTlsConfig(SUPABASE, production({ DB_SSL_CA: PEM.replace(/\n/g, "\\n") }));
  assert.equal(tls.ca?.split("\n").length, 3, "escaped newlines become real newlines");
});

/* ------------------------------------------- verification cannot be bypassed */

test("production TLS verification cannot be bypassed by DB_SSL_NO_VERIFY", () => {
  const tls = databaseTlsConfig(SUPABASE, production({ DB_SSL_NO_VERIFY: "true" }));
  assert.equal(
    tls.rejectUnauthorized,
    true,
    "DB_SSL_NO_VERIFY must be ignored on a deployment, as documented",
  );
});

test("a malformed CA is a hard error, never a silent fallback", () => {
  assert.throws(
    () => databaseTlsConfig(SUPABASE, production({ DB_SSL_CA: "not-a-certificate" })),
    /does not contain a PEM certificate/,
  );
});

test("an unparseable DATABASE_URL is refused rather than passed to the driver", () => {
  assert.throws(() => databaseTlsConfig("not a url", production()), /not a valid URL/);
});

/* ------------------------------------------------------- local behaviour */

test("TLS is mandatory whenever DB_SSL_CA is set, even off a deployment", () => {
  assert.equal(tlsIsMandatory({ DB_SSL_CA: PEM }), true, "a private CA implies TLS");
  assert.equal(tlsIsMandatory({ VERCEL: "1" }), true, "a deployment implies TLS");
  assert.equal(tlsIsMandatory({}), false, "a bare local process does not");
});

test("plaintext is refused even on a local process, so it can never reach production", () => {
  /*
   * The earlier design allowed sslmode=disable for a local container. That made
   * plaintext reachable from a value an operator could carry into a dashboard —
   * a bad trade, since the local use case has DB_SSL_NO_VERIFY instead. There is
   * now no environment in which TLS can be switched off.
   */
  for (const env of [{}, { DB_SSL_CA: PEM }, production()]) {
    assert.throws(
      () => databaseTlsConfig(`${SUPABASE}?sslmode=disable`, env),
      /SSL settings|insecure TLS setting/i,
      "sslmode=disable must be refused in every environment",
    );
  }
});

test("a local process with a CA still gets verification and the CA", () => {
  const tls = databaseTlsConfig(SUPABASE, { DB_SSL_CA: PEM });
  assert.equal(tls.rejectUnauthorized, true);
  assert.equal(tls.ca, PEM);
});

/* ------------------------------------------- what pg would actually receive */

test("pg's own parameter merge cannot undo the validated config", async () => {
  /*
   * End-to-end proof rather than a reading of the source: build the same config
   * the driver builds, hand it to pg's ConnectionParameters, and assert the SSL
   * settings survive. This is the bug this change exists to prevent.
   */
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  // pg does not re-export this class, so it is loaded from its real path.
  const ConnectionParameters = require("pg/lib/connection-parameters");
  const tls = databaseTlsConfig(SUPABASE, production({ DB_SSL_CA: PEM }));

  const params = new ConnectionParameters({ connectionString: SUPABASE, ssl: tls });

  assert.notEqual(params.ssl, false, "pg must not end up disabling TLS");
  assert.equal(
    (params.ssl as { rejectUnauthorized: boolean }).rejectUnauthorized,
    true,
    "pg must end up with verification on",
  );

  // And with a rejected URL, no ConnectionParameters can even be constructed.
  assert.throws(() => databaseTlsConfig(`${SUPABASE}?sslmode=no-verify`, production()));
});
