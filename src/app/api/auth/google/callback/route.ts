import { NextResponse } from "next/server";
import { q, transaction } from "@/lib/db";
import { createSessionRecord, getActor, SESSION_COOKIE } from "@/lib/auth/session";
import { siteUrl, SESSION_TTL_SECONDS, registrationsOpen } from "@/lib/env";
import { googleConfig } from "@/lib/auth/google";
import { createGoogleService } from "@/lib/auth/google-service";
import { GOOGLE_MFA_COOKIE, GOOGLE_NONCE_COOKIE, GOOGLE_STATE_COOKIE } from "@/lib/auth/google-cookies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/auth/google/callback — Google returns with ?code=&state=.
 *
 * All decisions live in createGoogleService().completeCallback; this handler
 * only wires cookies in/out and translates the outcome into a redirect:
 * session → set the normal OECI session cookie (+ sign-in state cookies);
 * MFA pending → /login?mfa=google with the one-time pending token in an
 * httpOnly cookie; anything else → /login with a safe error code (the human
 * message is rendered by the login page, never taken from query input).
 */
export async function GET(request: Request) {
  const base = siteUrl();
  const config = googleConfig();
  const clearAttempt = (res: NextResponse) => {
    res.cookies.delete(GOOGLE_STATE_COOKIE);
    res.cookies.delete(GOOGLE_NONCE_COOKIE);
    return res;
  };

  if (!config.configured || !config.clientId || !config.clientSecret) {
    return clearAttempt(NextResponse.redirect(new URL("/login?error=google_unavailable", base)));
  }

  const url = new URL(request.url);
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  if (url.searchParams.get("error") || !code || !state) {
    return clearAttempt(NextResponse.redirect(new URL("/login?error=google_cancelled", base)));
  }

  const actor = await getActor().catch(() => null);
  const cookieState = request.headers.get("cookie")?.match(new RegExp(`${GOOGLE_STATE_COOKIE}=([^;]+)`))?.[1] ?? null;
  const cookieNonce = request.headers.get("cookie")?.match(new RegExp(`${GOOGLE_NONCE_COOKIE}=([^;]+)`))?.[1] ?? null;

  const service = createGoogleService({
    query: { query: (s, p) => q(s, p), exec: async () => undefined },
    runTx: (fn) => transaction(fn),
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri ?? `${base}/api/auth/google/callback`,
    registrationsOpen,
    createSession: (profileId) => createSessionRecord(profileId, true),
  });

  const outcome = await service.completeCallback({
    state,
    cookieState: cookieState ? decodeURIComponent(cookieState) : null,
    cookieNonce: cookieNonce ? decodeURIComponent(cookieNonce) : null,
    code,
    actorProfileId: actor?.id ?? null,
  });

  if (outcome.kind === "session") {
    const res = clearAttempt(NextResponse.redirect(new URL(outcome.next, base)));
    res.cookies.set(SESSION_COOKIE, outcome.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    // Sign-in state cookies mirror password sign-in (MFA gate / pw-change).
    const profile = await q<{ role: string; mfa_enabled: boolean; must_change_password: boolean }>(
      "SELECT role, mfa_enabled, must_change_password FROM profiles WHERE id = $1",
      [outcome.profileId],
    ).then((r) => r[0])
      .catch(() => undefined);
    if (profile) {
      // Same denial-only state cookies as password sign-in, set on this
      // response (route handlers own their cookies).
      const stateOpts = {
        httpOnly: true,
        sameSite: "lax" as const,
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 8,
      };
      if (profile.role === "super_admin" && !profile.mfa_enabled) {
        res.cookies.set("oeci_mfa_required", "1", stateOpts);
      } else {
        res.cookies.delete("oeci_mfa_required");
      }
      if (profile.must_change_password) {
        res.cookies.set("oeci_pwchange", "1", stateOpts);
      } else {
        res.cookies.delete("oeci_pwchange");
      }
    }
    return res;
  }

  if (outcome.kind === "mfa_pending") {
    const res = clearAttempt(NextResponse.redirect(new URL("/login?mfa=google", base)));
    res.cookies.set(GOOGLE_MFA_COOKIE, outcome.pendingToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 600,
    });
    return res;
  }

  return clearAttempt(
    NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(outcome.error)}`, base)),
  );
}
