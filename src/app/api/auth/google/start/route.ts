import { NextResponse } from "next/server";
import { q } from "@/lib/db";
import { getActor, requestContext } from "@/lib/auth/session";
import { hashToken } from "@/lib/security/tokens";
import { siteUrl } from "@/lib/env";
import { buildGoogleAuthorizationUrl, googleConfig } from "@/lib/auth/google";
import { newOAuthAttempt } from "@/lib/auth/google-service";
import { GOOGLE_NONCE_COOKIE, GOOGLE_STATE_COOKIE } from "@/lib/auth/google-cookies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


/**
 * GET /api/auth/google/start — begin Google sign-in (or linking).
 *
 * Creates a single-use oauth transaction (hashed state + nonce, 10-minute
 * expiry, optional link target + validated return path) and binds the same
 * state/nonce to this browser in httpOnly cookies. The callback requires
 * both the database row AND the cookies to agree — that pairing is what
 * stops login CSRF and cross-browser state fixation.
 *
 * ?mode=link requires an existing session (Account security). ?next= is a
 * same-site relative path only.
 */
export async function GET(request: Request) {
  const config = googleConfig();
  const base = siteUrl();
  if (!config.configured || !config.clientId) {
    return NextResponse.redirect(new URL("/login?error=google_unavailable", base));
  }

  const url = new URL(request.url);
  const mode = url.searchParams.get("mode") === "link" ? "link" : "sign_in";
  const nextRaw = url.searchParams.get("next") ?? (mode === "link" ? "/account/security" : "/portal");
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "/portal";

  const actor = await getActor().catch(() => null);
  if (mode === "link" && !actor) {
    return NextResponse.redirect(new URL("/login?next=%2Faccount%2Fsecurity", base));
  }

  const { state, nonce } = newOAuthAttempt();
  const { ipHash } = await requestContext();
  await q(
    `INSERT INTO oauth_transactions (state_hash, nonce_hash, mode, profile_id, next_url, ip_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, now() + interval '10 minutes')`,
    [hashToken(state), hashToken(nonce), mode, actor?.id ?? null, next, ipHash],
  );

  const redirectUri = config.redirectUri ?? `${base}/api/auth/google/callback`;
  const response = NextResponse.redirect(
    buildGoogleAuthorizationUrl({
      clientId: config.clientId,
      redirectUri,
      state,
      nonce,
      loginHint: mode === "link" ? actor?.email : null,
    }),
  );
  const cookieOpts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  };
  response.cookies.set(GOOGLE_STATE_COOKIE, state, cookieOpts);
  response.cookies.set(GOOGLE_NONCE_COOKIE, nonce, cookieOpts);
  return response;
}
