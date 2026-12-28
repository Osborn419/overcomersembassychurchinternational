/**
 * Google OAuth 2.0 / OpenID Connect integration (Authorization Code flow).
 *
 * Security shape:
 *   • `state` (CSRF/login-confusion) and `nonce` (ID-token replay) are random
 *     per attempt, stored hashed in `oauth_transactions`, single-use, 10-min
 *     expiry, and the state is additionally bound to the browser by an
 *     httpOnly cookie checked at the callback.
 *   • The code is exchanged server-side; the resulting ID token is verified
 *     against Google's JWKS (RS256 signature, iss, aud = our client ID, exp,
 *     nonce, string `sub`, confirmed `email_verified`) before ANY claim is
 *     trusted. See Google's "Validate ID tokens" guidance.
 *   • `sub` — never the email — is the stable identity anchor
 *     (external_identities). Email is used only to find a candidate existing
 *     account, and an email match alone never links or signs in (see
 *     google-plan.ts).
 *   • No refresh token is requested or stored (`access_type=online`); there
 *     is nothing to leak and nothing to revoke against Google from here.
 *
 * Disabled by default: without GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET the
 * sign-in option is not rendered and the start route explains plainly.
 */
import { createPublicKey, verify as cryptoVerify } from "node:crypto";

export interface GoogleConfig {
  configured: boolean;
  clientId: string | null;
  clientSecret: string | null;
  redirectUri: string | null;
  reason: string;
}

export function googleConfig(
  env: Record<string, string | undefined> = process.env,
): GoogleConfig {
  const clientId = env.GOOGLE_CLIENT_ID?.trim() || null;
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() || null;
  if (!clientId || !clientSecret) {
    return {
      configured: false,
      clientId,
      clientSecret,
      redirectUri: null,
      reason: "Google sign-in is not configured (no OAuth client credentials).",
    };
  }
  return {
    configured: true,
    clientId,
    clientSecret,
    redirectUri: env.GOOGLE_REDIRECT_URI?.trim() || null,
    reason: "Google sign-in is configured.",
  };
}

export const GOOGLE_AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
export const GOOGLE_JWKS_URI = "https://www.googleapis.com/oauth2/v3/certs";
export const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

export function buildGoogleAuthorizationUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  loginHint?: string | null;
}): string {
  const url = new URL(GOOGLE_AUTHORIZATION_ENDPOINT);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", input.state);
  url.searchParams.set("nonce", input.nonce);
  url.searchParams.set("access_type", "online");
  url.searchParams.set("prompt", "select_account");
  if (input.loginHint) url.searchParams.set("login_hint", input.loginHint);
  return url.toString();
}

export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const defaultFetch: FetchLike = (url, init) => fetch(url, init);

export interface GoogleTokenResponse {
  accessToken: string;
  idToken: string;
}

export async function exchangeGoogleCode(
  input: { code: string; clientId: string; clientSecret: string; redirectUri: string },
  fetchImpl: FetchLike = defaultFetch,
): Promise<GoogleTokenResponse> {
  const body = new URLSearchParams({
    code: input.code,
    client_id: input.clientId,
    client_secret: input.clientSecret,
    redirect_uri: input.redirectUri,
    grant_type: "authorization_code",
  });
  const response = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  const payload = (await response.json()) as {
    access_token?: string;
    id_token?: string;
    error?: string;
  };
  if (!response.ok || !payload.access_token || !payload.id_token) {
    throw new Error("Google token exchange failed.");
  }
  return { accessToken: payload.access_token, idToken: payload.id_token };
}

export interface Jwk {
  kid?: string;
  kty?: string;
  alg?: string;
  use?: string;
  n?: string;
  e?: string;
  [key: string]: unknown;
}

export async function fetchGoogleJwks(fetchImpl: FetchLike = defaultFetch): Promise<Jwk[]> {
  const response = await fetchImpl(GOOGLE_JWKS_URI);
  const payload = (await response.json()) as { keys?: Jwk[] };
  if (!response.ok || !Array.isArray(payload.keys)) {
    throw new Error("Could not load Google signing keys.");
  }
  return payload.keys;
}

export interface GoogleClaims {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  givenName: string | null;
  familyName: string | null;
}

function base64UrlDecode(segment: string): Buffer {
  return Buffer.from(segment.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

export type IdTokenVerdict =
  | { ok: true; claims: GoogleClaims }
  | { ok: false; reason: string };

/**
 * Verify a Google ID token end to end. `jwks` is injectable so tests can sign
 * tokens with a locally generated RSA key and serve matching public JWKs.
 */
export async function verifyGoogleIdToken(
  idToken: string,
  input: {
    clientId: string;
    nonce: string;
    jwks?: Jwk[];
    fetchImpl?: FetchLike;
    now?: () => number;
  },
): Promise<IdTokenVerdict> {
  const parts = idToken.split(".");
  if (parts.length !== 3) return { ok: false, reason: "Malformed ID token." };
  const [headerSeg, payloadSeg, signatureSeg] = parts;
  let header: { alg?: string; kid?: string };
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(base64UrlDecode(headerSeg).toString("utf8")) as typeof header;
    payload = JSON.parse(base64UrlDecode(payloadSeg).toString("utf8")) as Record<string, unknown>;
  } catch {
    return { ok: false, reason: "Malformed ID token." };
  }
  if (header.alg !== "RS256" || !header.kid) return { ok: false, reason: "Unexpected signing algorithm." };

  const jwks = input.jwks ?? (await fetchGoogleJwks(input.fetchImpl));
  const jwk = jwks.find((key) => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) return { ok: false, reason: "Unknown signing key." };

  let signatureOk = false;
  try {
    const publicKey = createPublicKey({ key: jwk as never, format: "jwk" });
    signatureOk = cryptoVerify(
      "RSA-SHA256",
      Buffer.from(`${headerSeg}.${payloadSeg}`, "utf8"),
      publicKey,
      base64UrlDecode(signatureSeg),
    );
  } catch {
    return { ok: false, reason: "Signature verification failed." };
  }
  if (!signatureOk) return { ok: false, reason: "Signature verification failed." };

  const nowSeconds = Math.floor((input.now?.() ?? Date.now()) / 1000);
  if (typeof payload.iss !== "string" || !GOOGLE_ISSUERS.includes(payload.iss)) {
    return { ok: false, reason: "Unexpected issuer." };
  }
  if (payload.aud !== input.clientId) return { ok: false, reason: "Unexpected audience." };
  if (typeof payload.exp !== "number" || payload.exp <= nowSeconds) {
    return { ok: false, reason: "ID token expired." };
  }
  if (typeof payload.iat === "number" && payload.iat > nowSeconds + 300) {
    return { ok: false, reason: "ID token issued in the future." };
  }
  if (payload.nonce !== input.nonce) return { ok: false, reason: "Nonce mismatch." };
  if (typeof payload.sub !== "string" || payload.sub.length < 1 || payload.sub.length > 255) {
    return { ok: false, reason: "Missing subject." };
  }
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, reason: "Missing email claim." };

  return {
    ok: true,
    claims: {
      sub: payload.sub,
      email,
      emailVerified: payload.email_verified === true || payload.email_verified === "true",
      name: typeof payload.name === "string" ? payload.name : null,
      givenName: typeof payload.given_name === "string" ? payload.given_name : null,
      familyName: typeof payload.family_name === "string" ? payload.family_name : null,
    },
  };
}
