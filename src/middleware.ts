import { NextResponse, type NextRequest } from "next/server";

/**
 * Edge middleware:
 *   • issues a per-request nonce and a strict Content-Security-Policy
 *   • cheap authentication gate for /portal and /admin (cookie presence only —
 *     real session verification always happens again on the server)
 *   • adds robots "noindex" to private areas
 */

const SESSION_COOKIE = "oeci_session";

const PRIVATE_PREFIXES = ["/portal", "/admin", "/account"];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const nonce = crypto.randomUUID().replace(/-/g, "");
  const isDev = process.env.NODE_ENV !== "production";

  const csp = [
    "default-src 'self'",
    // 'strict-dynamic' lets Next.js load its own chunks with the nonce.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "media-src 'self'",
    "frame-src 'self' https://www.openstreetmap.org https://www.google.com",
    "form-action 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    // Preview hosts are allowed to embed the site; everything else is not.
    "frame-ancestors 'self' https://*.e2b.app https://*.arena.ai",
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
