/**
 * Google OAuth unit tests: authorization URL shape and ID-token verification
 * against locally generated RSA keys (no Google account, no network).
 *
 * The verifier is the security boundary of the whole feature — a token that
 * fails signature, audience, issuer, expiry or nonce checks must never reach
 * account resolution.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";

import {
  buildGoogleAuthorizationUrl,
  exchangeGoogleCode,
  googleConfig,
  verifyGoogleIdToken,
  type Jwk,
} from "./google";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const KID = "test-key-1";
const jwk = {
  ...(publicKey.export({ format: "jwk" }) as object),
  kid: KID,
  alg: "RS256",
  use: "sig",
} as Jwk;

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function makeToken(claims: Record<string, unknown>, headerOverrides: Record<string, unknown> = {}): string {
  const header = { alg: "RS256", kid: KID, typ: "JWT", ...headerOverrides };
  const head = b64url(JSON.stringify(header));
  const body = b64url(JSON.stringify(claims));
  const signature = sign("RSA-SHA256", Buffer.from(`${head}.${body}`), privateKey);
  return `${head}.${body}.${b64url(signature)}`;
}

const NOW = 1_700_000_000;
function validClaims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: "https://accounts.google.com",
    aud: "my-client.apps.googleusercontent.com",
    sub: "1234567890-google-sub",
    email: "Ama@Example.test",
    email_verified: true,
    name: "Ama Mensah",
    nonce: "nonce-abc",
    iat: NOW - 60,
    exp: NOW + 3600,
    ...overrides,
  };
}

test("google sign-in is unconfigured without both credentials", () => {
  assert.equal(googleConfig({}).configured, false);
  assert.equal(googleConfig({ GOOGLE_CLIENT_ID: "x" }).configured, false);
  assert.equal(googleConfig({ GOOGLE_CLIENT_ID: "x", GOOGLE_CLIENT_SECRET: "y" }).configured, true);
});

test("authorization URL carries state, nonce, scopes and code flow", () => {
  const url = new URL(
    buildGoogleAuthorizationUrl({
      clientId: "cid",
      redirectUri: "https://church.test/api/auth/google/callback",
      state: "state-1",
      nonce: "nonce-1",
    }),
  );
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("scope"), "openid email profile");
  assert.equal(url.searchParams.get("state"), "state-1");
  assert.equal(url.searchParams.get("nonce"), "nonce-1");
  assert.equal(url.searchParams.get("access_type"), "online", "no refresh token is requested");
});

test("a correctly signed ID token verifies and yields normalised claims", async () => {
  const verdict = await verifyGoogleIdToken(makeToken(validClaims()), {
    clientId: "my-client.apps.googleusercontent.com",
    nonce: "nonce-abc",
    jwks: [jwk],
    now: () => NOW * 1000,
  });
  assert.equal(verdict.ok, true);
  if (verdict.ok) {
    assert.equal(verdict.claims.sub, "1234567890-google-sub");
    assert.equal(verdict.claims.email, "ama@example.test");
    assert.equal(verdict.claims.emailVerified, true);
    assert.equal(verdict.claims.name, "Ama Mensah");
  }
});

test("tampered payload fails signature verification", async () => {
  const token = makeToken(validClaims());
  const [head, , sig] = token.split(".") as string[];
  const forgedBody = b64url(JSON.stringify(validClaims({ sub: "attacker-sub" })));
  const verdict = await verifyGoogleIdToken(`${head}.${forgedBody}.${sig}`, {
    clientId: "my-client.apps.googleusercontent.com",
    nonce: "nonce-abc",
    jwks: [jwk],
    now: () => NOW * 1000,
  });
  assert.equal(verdict.ok, false);
});

test("wrong audience, issuer, nonce and expiry are each rejected", async () => {
  const base = { clientId: "my-client.apps.googleusercontent.com", nonce: "nonce-abc", jwks: [jwk], now: () => NOW * 1000 };
  assert.equal(
    (await verifyGoogleIdToken(makeToken(validClaims({ aud: "someone-else" })), base)).ok,
    false,
    "audience",
  );
  assert.equal(
    (await verifyGoogleIdToken(makeToken(validClaims({ iss: "https://evil.test" })), base)).ok,
    false,
    "issuer",
  );
  assert.equal(
    (await verifyGoogleIdToken(makeToken(validClaims({ nonce: "other" })), base)).ok,
    false,
    "nonce",
  );
  assert.equal(
    (await verifyGoogleIdToken(makeToken(validClaims({ exp: NOW - 10 })), base)).ok,
    false,
    "expiry",
  );
  assert.equal(
    (await verifyGoogleIdToken(makeToken(validClaims(), { kid: "unknown" }), base)).ok,
    false,
    "unknown kid",
  );
  assert.equal(
    (await verifyGoogleIdToken(makeToken(validClaims(), { alg: "none" }), base)).ok,
    false,
    "alg none",
  );
});

test("code exchange posts the right form and returns tokens", async () => {
  let seenBody = "";
  const fetchImpl = async (_url: string, init?: { body?: string }) => {
    seenBody = init?.body ?? "";
    return {
      ok: true,
      status: 200,
      json: async () => ({ access_token: "at", id_token: "it" }),
    };
  };
  const tokens = await exchangeGoogleCode(
    { code: "code-1", clientId: "cid", clientSecret: "secret", redirectUri: "https://church.test/cb" },
    fetchImpl,
  );
  assert.equal(tokens.idToken, "it");
  const params = new URLSearchParams(seenBody);
  assert.equal(params.get("code"), "code-1");
  assert.equal(params.get("grant_type"), "authorization_code");
  assert.equal(params.get("redirect_uri"), "https://church.test/cb");
});
