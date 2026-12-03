/**
 * Route smoke test. Signs in with a dev-only session cookie and checks that
 * every public, member and admin route responds without a server error.
 *
 *   node scripts/smoke.mjs [baseUrl]
 */
const base = (process.argv[2] ?? "http://127.0.0.1:3000").replace(/\/$/, "");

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
  const response = await fetch(`${base}/api/dev/session?email=${encodeURIComponent(email)}`, {
    redirect: "manual",
  });
  if (!response.ok) throw new Error(`dev session failed for ${email}: ${response.status}`);
  const raw = response.headers.getSetCookie?.() ?? [];
  return raw.map((entry) => entry.split(";")[0]).join("; ");
}

async function check(paths, cookie, expect) {
  const failures = [];
  for (const path of paths) {
    const response = await fetch(base + path, {
      headers: cookie ? { cookie } : {},
      redirect: "manual",
    });
    const actual = response.status;
    const ok =
      expect === "public"
        ? actual < 400
        : expect === "member" || expect === "admin"
          ? actual < 400
          : false;
    if (!ok) failures.push(`${path} → ${actual}`);
  }
  return failures;
}

const results = [];
results.push(...(await check(publicRoutes, null, "public")).map((line) => `public ${line}`));
const memberCookie = await cookieFor("ama@example.com");
results.push(...(await check(memberRoutes, memberCookie, "member")).map((l) => `member ${l}`));
const adminCookie = await cookieFor("pastor@overcomersembassy.org");
results.push(...(await check(adminRoutes, adminCookie, "admin")).map((l) => `admin ${l}`));

if (results.length) {
  console.error(`✗ ${results.length} failing route(s):\n${results.join("\n")}`);
  process.exit(1);
}
console.log(
  `✓ ${publicRoutes.length} public + ${memberRoutes.length} member + ${adminRoutes.length} admin routes healthy`,
);
