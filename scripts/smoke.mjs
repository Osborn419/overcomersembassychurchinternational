/**
 * Route smoke test. Signs in with a dev-only session cookie and checks that
 * every public, member and admin route responds without a server error.
 *
 *   node scripts/smoke.mjs [baseUrl]
 */
import {
  assertHealthyResults,
  assertRedirect,
  checkRouteStatus,
  readSessionCookie,
} from "./lib/route-smoke.mjs";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:3000");
if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname) ||
    !["http:", "https:"].includes(base.protocol) || base.username || base.password) {
  throw new Error("Authenticated smoke tests are permitted only at an explicit loopback origin.");
}

const publicRoutes = [
  "/", "/about", "/services", "/sermons", "/events", "/branches", "/ministries",
  "/visit", "/contact", "/prayer", "/giving", "/academy", "/leaderboard",
  "/legal/privacy", "/legal/terms", "/login", "/register", "/offline",
  "/manifest.webmanifest", "/sw.js",
];

const memberRoutes = [
  "/portal", "/portal/academy", "/portal/results", "/portal/achievements",
  "/portal/leaderboard", "/portal/notifications", "/portal/events",
  "/portal/announcements", "/portal/prayer", "/portal/profile", "/account/password",
];

const adminRoutes = [
  "/admin", "/admin/administrators", "/admin/recognition", "/admin/academy",
  "/admin/academy/teachings/new", "/admin/academy/quizzes/new", "/admin/content",
  "/admin/members", "/admin/results", "/admin/events", "/admin/announcements",
  "/admin/branches", "/admin/prayer", "/admin/reports", "/admin/activity", "/admin/settings",
];

async function cookieFor(email) {
  const response = await fetch(`${base.href}api/dev/session?email=${encodeURIComponent(email)}`, {
    redirect: "manual",
  });
  return readSessionCookie(response);
}

async function check(paths, cookie, expect) {
  const failures = [];
  for (const path of paths) {
    try {
      const response = await fetch(new URL(path, base), {
        headers: cookie ? { cookie } : {},
        redirect: "manual",
      });
      checkRouteStatus(response.status, expect);
      if (expect === "denied") {
        const expected = path === "/admin" || path.startsWith("/admin/")
          ? "/login?next=%2Fadmin"
          : `/login?next=${encodeURIComponent(path)}`;
        assertRedirect(response.headers.get("location"), expected);
      }
    } catch (error) {
      failures.push(`${path} → ${error.message}`);
    }
  }
  return failures;
}

const results = [];
// Check the no-session boundary separately before minting any fixture identity.
results.push(...(await check(["/portal", "/admin", "/admin/content"], null, "denied"))
  .map((line) => `anonymous ${line}`));
results.push(...(await check(publicRoutes, null, "public")).map((line) => `public ${line}`));
const memberCookie = await cookieFor("ama@example.com");
// A member session must never be treated as evidence that the admin routes render.
results.push(...(await check(memberRoutes, memberCookie, "member")).map((l) => `member ${l}`));
results.push(...(await check(["/admin", "/admin/content"], memberCookie, "denied"))
  .map((line) => `member denied ${line}`));

// Use an unprivileged seeded office account, not the protected Head Pastor's
// fixture. This proves rendering without assuming MFA or first-password setup.
const adminCookie = await cookieFor("content@overcomersembassy.org");
results.push(...(await check(adminRoutes, adminCookie, "admin")).map((l) => `admin ${l}`));

try {
  assertHealthyResults(results);
} catch (error) {
  console.error(`✗ ${error.message}`);
  process.exit(1);
}
console.log(
  `✓ ${publicRoutes.length} public + ${memberRoutes.length} member + ${adminRoutes.length} admin routes healthy`,
);
