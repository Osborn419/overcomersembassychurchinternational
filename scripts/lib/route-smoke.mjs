/** Pure HTTP smoke-test assertions; keep this module independent of the database. */

/** Require a successful session response and a cookie before requesting protected routes. */
export function readSessionCookie(response) {
  if (!response.ok) {
    throw new Error(`dev session request failed with HTTP ${response.status}; check the local fixture and explicit dev-session gate`);
  }
  const raw = response.headers.getSetCookie?.() ?? [];
  const cookie = raw.flatMap((entry) => entry.split(","))
    .map((entry) => entry.trim().split(";", 1)[0])
    .find((entry) => /^oeci_session=\S+$/.test(entry));
  if (!cookie) {
    throw new Error("dev session response did not establish an oeci_session cookie; refusing an unauthenticated smoke run");
  }
  return cookie;
}

/** Validate an expected redirect without following it or leaking a session cookie. */
export function assertRedirect(location, expectedPath) {
  const target = new URL(location, "http://127.0.0.1");
  assertSameOrigin(target);
  const path = expectedPath.includes("?")
    ? expectedPath.slice(0, expectedPath.indexOf("?"))
    : expectedPath;
  const query = expectedPath.includes("?") ? expectedPath.slice(expectedPath.indexOf("?")) : "";
  if (target.pathname !== path || target.search !== query) {
    throw new Error(`unexpected redirect to ${target.pathname}${target.search}; expected ${expectedPath}`);
  }
  if (target.hash) throw new Error("unexpected redirect fragment");
  return true;
}

function assertSameOrigin(target) {
  if (target.origin !== "http://127.0.0.1") {
    throw new Error("redirect must stay on the tested local origin");
  }
}

export function checkRouteStatus(actual, kind) {
  const expected = kind === "public" ? [200] : kind === "denied" ? [307, 308] : [200];
  if (!expected.includes(actual)) {
    throw new Error(`expected HTTP ${expected.join(" or ")}, received ${actual}`);
  }
}

export function assertHealthyResults(results) {
  if (results.length > 0) {
    throw new Error(`${results.length} failing route(s):\n${results.join("\n")}`);
  }
}
