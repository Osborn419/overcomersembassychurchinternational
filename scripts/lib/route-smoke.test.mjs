import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import {
  assertHealthyResults,
  assertRedirect,
  checkRouteStatus,
  readSessionCookie,
} from "./route-smoke.mjs";

test("protected routes refuse missing cookies and redirects, rather than calling them healthy", () => {
  assert.throws(() => checkRouteStatus(307, "admin"), /expected HTTP 200/);
  assert.throws(() => checkRouteStatus(500, "admin"), /expected HTTP 200/);
  assert.equal(checkRouteStatus(200, "admin"), undefined);
});

test("session setup rejects HTTP errors and responses with no session cookie", () => {
  assert.throws(() => readSessionCookie(new Response(null, { status: 500 })), /HTTP 500/);
  assert.throws(() => readSessionCookie(new Response(null, {
    status: 200,
    headers: { "set-cookie": "unrelated=fixture; Path=/" },
  })), /did not establish an oeci_session cookie/);
});

test("session setup extracts only its own opaque session cookie", () => {
  const response = new Response(null, {
    status: 200,
    headers: { "set-cookie": "unrelated=fixture; Path=/, oeci_session=fixture-token; HttpOnly; SameSite=Lax; Path=/" },
  });
  assert.equal(readSessionCookie(response), "oeci_session=fixture-token");
  assert.throws(() => readSessionCookie(new Response(null, {
    status: 200,
    headers: { "set-cookie": "oeci_session=; Path=/" },
  })), /did not establish/);
});

test("denied routes must redirect to the exact local sign-in destination", () => {
  assert.equal(assertRedirect("/login?next=%2Fadmin%2Fcontent", "/login?next=%2Fadmin%2Fcontent"), true);
  assert.throws(() => assertRedirect("/portal?denied=admin", "/login?next=%2Fadmin"), /unexpected redirect/);
  assert.throws(() => assertRedirect("https://example.invalid/login", "/login"), /local origin/);
  assert.throws(() => assertRedirect("http://127.0.0.1:3001/login", "/login"), /local origin/);
  assert.throws(() => assertRedirect("/login?next=%2Fadmin#fragment", "/login?next=%2Fadmin"), /fragment/);
});

test("summary refuses failures instead of reporting a false green result", () => {
  assert.equal(assertHealthyResults([]), undefined);
  assert.throws(() => assertHealthyResults(["/admin → 307"]), /1 failing route/);
});

test("the smoke script has real negative assertions, a local-origin restriction and non-owner fixtures", () => {
  const source = readFileSync(new URL("../smoke.mjs", import.meta.url), "utf8");
  assert.match(source, /explicit loopback origin/);
  assert.match(source, /anonymous.*denied/s);
  assert.match(source, /`member denied \$\{line\}`/);
  assert.match(source, /cookieFor\("content@overcomersembassy\.org"\)/);
  assert.doesNotMatch(source, /cookieFor\("pastor@overcomersembassy\.org"\)/);
  assert.doesNotMatch(source, /actual < 400/);
});

test("the real smoke entrypoint fails when a protected route redirects without a session", () => {
  const source = readFileSync(new URL("../smoke.mjs", import.meta.url), "utf8")
    .replace(/^import \{[\s\S]*?\} from "\.\/lib\/route-smoke\.mjs";\n/, "");
  const mock = `
    import { pathToFileURL } from 'node:url';
    globalThis.fetch = async (input, options = {}) => {
      const url = new URL(String(input));
      if (url.pathname === '/api/dev/session') return new Response(null, { status: 200, headers: { 'set-cookie': 'oeci_session=fixture; Path=/' } });
      const cookie = options.headers?.cookie || '';
      return new Response('synthetic fixture', { status: cookie || url.pathname.startsWith('/admin/') ? 200 : 307 });
    };
    await import(pathToFileURL(${JSON.stringify(new URL("../smoke.mjs", import.meta.url).pathname)}));
  `;
  const result = spawnSync(process.execPath, ["--input-type=module", "--eval", mock, "http://127.0.0.1:3000"], {
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stderr, /5 failing route\(s\)/);
  assert.doesNotMatch(result.stdout, /healthy/);
});

test("the smoke entrypoint rejects a production origin before issuing fixture sessions", () => {
  const result = spawnSync(process.execPath, [new URL("../smoke.mjs", import.meta.url).pathname, "https://church.example.invalid"], { encoding: "utf8" });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /only at an explicit loopback origin/);
  assert.doesNotMatch(result.stdout, /healthy/);
});
