import { NextResponse, type NextRequest } from "next/server";

import { THEME_BOOTSTRAP_HASH } from "@/lib/theme-bootstrap";

/**
 * Edge middleware:
 *   • issues a per-request nonce and a strict Content-Security-Policy
 *   • cheap authentication gate for /portal and /admin (cookie presence only —
 *     real session verification always happens again on the server)
 *   • adds robots "noindex" to private areas
 */

const SESSION_COOKIE = "oeci_session";

const PRIVATE_PREFIXES = ["/portal", "/admin", "/account"];

/**
 * Accounts still using a password issued by someone else are confined to the
 * password-change screen. The authoritative check is server-side
 * (requireActor / requireAdmin in src/lib/auth/guards.ts); this is the cheap
 * edge backstop that also stops the initial gated render.
 */
const PASSWORD_CHANGE_PATH = "/account/password";
const PASSWORD_CHANGE_FLAG_COOKIE = "oeci_pwchange";

function isPasswordChangePending(request: NextRequest): boolean {
  // Set by /account/password and by the sign-in flow for temporary credentials.
  return request.cookies.get(PASSWORD_CHANGE_FLAG_COOKIE)?.value === "1";
}

/**
 * Phase 1 addendum: edge backstop for the SUPER ADMIN MFA gate.
 *
 * The authoritative check is server-side, against `profiles.mfa_enabled`
 * (requireAdmin / assertSuperAdmin / requirePermission). Middleware cannot read
 * the database, so it uses the post-sign-in cookie below as a *denial* signal: if
 * the flag is present, the edge refuses /admin outright. A forged or missing
 * cookie cannot grant access — the server check still runs and still redirects.
 */
const MFA_REQUIRED_COOKIE = "oeci_mfa_required";
export const MFA_SETUP_PATH = "/account/security";

function needsMfaEnrolment(request: NextRequest): boolean {
  const { pathname } = request.nextUrl;
  if (!pathname.startsWith("/admin")) return false;
  return request.cookies.get(MFA_REQUIRED_COOKIE)?.value === "1";
}

function needsPasswordChange(request: NextRequest): boolean {
  const { pathname } = request.nextUrl;
  if (!PRIVATE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return false;
  if (pathname.startsWith(PASSWORD_CHANGE_PATH)) return false;
  return isPasswordChangePending(request);
}

/**
 * Photographs of identifiable people are gated at the edge.
 *
 * The supplied Head Pastor portraits live in `public/images/people/`, which
 * every deployment would otherwise serve as plain static files. The church holds
 * permission to publish them, and they are cleared for publication. They are
 * still gated because a build has to be *told* that it is the public site: this
 * stops a development or review deployment from publishing them by inertia. It
 * is a deployment safety control, not an unmet permission request. Two routes
 * can reach a static image:
 *
 *   1. a direct request for /images/people/<file>
 *   2. the Next.js optimiser, /_next/image?url=/images/people/<file>
 *
 * Both are refused here unless this build is authorised, so an unauthorised
 * deployment cannot serve the photographs even if someone guesses the path.
 * The answer is 404 rather than 403 so the file's existence is not disclosed.
 */
/**
 * Origins permitted to embed this site in a frame, for CSP `frame-ancestors`.
 *
 * Production must ship only `'self'`. The hosted preview environment embeds the
 * running site inside its own shell, so a preview build needs those hosts listed
 * as well — but the sandbox hostnames must never reach the public site, or any
 * `*.e2b.app` / `*.arena.ai` page could frame the church's website.
 *
 * This is therefore configuration, not a constant:
 *
 *   OECI_FRAME_ANCESTORS  space- or comma-separated extra origins, e.g.
 *                         "https://*.e2b.app https://*.arena.ai"
 *
 * Nothing extra is listed by default, which is the correct production posture.
 * `src/lib/governance.test.ts` asserts that the default posture is `'self'` only.
 */
function frameAncestors(): string {
  const raw = process.env.OECI_FRAME_ANCESTORS ?? "";
  const extra = raw
    .split(/[\s,]+/)
    .map((origin) => origin.trim())
    // Only ever append real origins; a bare `*` or junk would defeat the policy.
    .filter((origin) => /^https:\/\/[A-Za-z0-9.*-]+$/.test(origin));
  return ["'self'", ...extra].join(" ");
}

const PHOTOGRAPH_PREFIX = "/images/people/";
const PHOTOGRAPHS_AUTHORISED =
  process.env.OECI_PREVIEW_PHOTOGRAPHS === "1" || process.env.OECI_PUBLIC_PHOTOGRAPHS === "1";

function isPhotographRequest(request: NextRequest): boolean {
  const { pathname, searchParams } = request.nextUrl;
  if (pathname.startsWith(PHOTOGRAPH_PREFIX)) return true;
  if (pathname === "/_next/image") {
    const target = searchParams.get("url") ?? "";
    return target.startsWith(PHOTOGRAPH_PREFIX);
  }
  return false;
}

export function middleware(request: NextRequest) {
  // Gate before anything else runs, so gated files cannot be reached by any
  // route that this function might otherwise have allowed.
  if (!PHOTOGRAPHS_AUTHORISED && isPhotographRequest(request)) {
    return new NextResponse("Not found", {
      status: 404,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }

  const { pathname } = request.nextUrl;

  const nonce = crypto.randomUUID().replace(/-/g, "");
  const isDev = process.env.NODE_ENV !== "production";

  const csp = [
    "default-src 'self'",
    /*
     * 'strict-dynamic' lets Next.js load its own chunks with the nonce.
     *
     * The theme bootstrap is allowed by hash instead: it is a constant, and a
     * nonce on it is hidden by the browser after parsing, which made React
     * report a hydration mismatch on every page.
     */
    `script-src 'self' https://js.paystack.co 'nonce-${nonce}' '${THEME_BOOTSTRAP_HASH}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https://api.paystack.co https://checkout.paystack.com",
    "media-src 'self' https://afgjvlxvcxezjbodyumo.supabase.co",
    "frame-src 'self' https://www.openstreetmap.org https://www.google.com https://checkout.paystack.com",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    `frame-ancestors ${frameAncestors()}`,
    "upgrade-insecure-requests",
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);

  if (PRIVATE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    const token = request.cookies.get(SESSION_COOKIE)?.value;
    if (!token) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = `?next=${encodeURIComponent(pathname)}`;
      const redirectResponse = NextResponse.redirect(url);
      redirectResponse.headers.set("content-security-policy", csp);
      redirectResponse.headers.set("x-robots-tag", "noindex, nofollow");
      return redirectResponse;
    }
  }

  if (needsMfaEnrolment(request)) {
    const url = request.nextUrl.clone();
    url.pathname = MFA_SETUP_PATH;
    url.search = "?required=1";
    const redirectResponse = NextResponse.redirect(url);
    redirectResponse.headers.set("content-security-policy", csp);
    redirectResponse.headers.set("x-robots-tag", "noindex, nofollow");
    redirectResponse.headers.set("cache-control", "private, no-store");
    return redirectResponse;
  }

  if (needsPasswordChange(request)) {
    const url = request.nextUrl.clone();
    url.pathname = PASSWORD_CHANGE_PATH;
    url.search = "?first=1";
    const redirectResponse = NextResponse.redirect(url);
    redirectResponse.headers.set("content-security-policy", csp);
    redirectResponse.headers.set("x-robots-tag", "noindex, nofollow");
    redirectResponse.headers.set("cache-control", "private, no-store");
    return redirectResponse;
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("content-security-policy", csp);
  response.headers.set("x-nonce", nonce);
  if (PRIVATE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    response.headers.set("x-robots-tag", "noindex, nofollow");
    response.headers.set("cache-control", "private, no-store");
  }
  return response;
}

export const config = {
  matcher: [
    // Everything except static assets and the service worker.
    "/((?!_next/static|_next/image|icons/|og-image|manifest.webmanifest|sw.js|favicon).*)",
  ],
};
