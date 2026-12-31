/**
 * The application must not depend on Supabase's Data API.
 *
 * This is a standing security property, not a one-off audit. The application talks to
 * PostgreSQL directly as the table owner; it does not use PostgREST, GoTrue or
 * `supabase-js`. That is what makes it possible to disable the Data API outright — and
 * what keeps a client-role key from ever being worth stealing from this codebase.
 *
 * If someone later adds `@supabase/supabase-js`, a `NEXT_PUBLIC_SUPABASE_*` variable, a
 * `rest/v1` call, or pastes a JWT into a file, these tests fail before it ships.
 *
 * The values of any key are never read or printed: the tests look for *shapes*, never
 * for a secret.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();

function walk(dir: string, extensions: string[], skip: string[] = []): string[] {
  const out: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (skip.includes(entry)) continue;
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) {
      out.push(...walk(full, extensions, skip));
    } else if (extensions.some((extension) => entry.endsWith(extension))) {
      out.push(full);
    }
  }
  return out;
}

/* This file names the patterns it forbids, so it is not a subject of its own scan. */
const SELF = "data-api-free.test.ts";
const sourceFiles = walk(join(ROOT, "src"), [".ts", ".tsx"]).filter((file) => !file.endsWith(SELF));

/** A JWT: three base64url segments, the first starting with the base64 of `{"`. */
const JWT = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/;

test("the Data API client libraries are not dependencies", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  const forbidden = names.filter((name) => /^@supabase\//.test(name) || /postgrest|gotrue/i.test(name));
  assert.deepEqual(forbidden, [], `the app must not depend on: ${forbidden.join(", ")}`);
});

test("no source file calls the Data API or reads a client key", () => {
  const offenders: string[] = [];
  for (const file of sourceFiles) {
    const text = readFileSync(file, "utf8");
    if (/\/rest\/v1\//.test(text)) offenders.push(`${relative(ROOT, file)} uses /rest/v1/`);
    if (/NEXT_PUBLIC_SUPABASE_/.test(text)) offenders.push(`${relative(ROOT, file)} uses NEXT_PUBLIC_SUPABASE_`);
    if (/SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY/.test(text)) {
      offenders.push(`${relative(ROOT, file)} names a Supabase key`);
    }
  }
  assert.deepEqual(offenders, [], offenders.join("; "));
});

test("the content security policy does not let the browser reach the Data API", () => {
  const middleware = readFileSync(join(ROOT, "src", "middleware.ts"), "utf8");

  const connectSrc = middleware.match(/"connect-src ([^"]+)"/)?.[1];
  assert.ok(connectSrc, "connect-src directive must exist");
  assert.deepEqual(
    connectSrc.split(/\s+/),
    ["'self'", "https://api.paystack.co"],
    "connect-src may reach only OECI and Paystack's transaction API",
  );

  /* The only Supabase entry allowed anywhere in the policy is media-src, which is
     Storage (audio and video), not PostgREST. */
  const policyBlock = middleware.slice(middleware.indexOf("const csp = ["), middleware.indexOf("].join"));
  for (const line of policyBlock.split("\n")) {
    if (!/supabase/i.test(line)) continue;
    assert.match(line.trim(), /^"media-src /, `only media-src may name the Supabase host: ${line.trim()}`);
  }
});

test("no repository file contains a JWT", () => {
  const files = [
    ...walk(join(ROOT, "src"), [".ts", ".tsx", ".json"]),
    ...walk(join(ROOT, "public"), [".js", ".json", ".txt", ".webmanifest", ".svg", ".xml"]),
    ...walk(join(ROOT, "config"), [".json", ".ts", ".js"]),
  ];
  const offenders = files.filter((file) => JWT.test(readFileSync(file, "utf8")));
  assert.deepEqual(
    offenders.map((file) => relative(ROOT, file)),
    [],
    "a JWT-shaped string is committed; that is a key leak, not a fixture",
  );
});

test("no environment file in the repository carries a key", () => {
  const candidates = readdirSync(ROOT).filter((name) => name.startsWith(".env"));
  assert.deepEqual(candidates, [".env.example"], "only .env.example may be tracked");

  const example = readFileSync(join(ROOT, ".env.example"), "utf8");
  assert.ok(!JWT.test(example), ".env.example must not contain a JWT");
  assert.match(example, /SUPABASE_PROJECT_REF=/, "the example documents the variables it needs");
  for (const line of example.split("\n")) {
    if (!/^\s*[A-Z_]*(KEY|SECRET|PASSWORD|ANON)/.test(line)) continue;
    assert.match(line.trim(), /^#/, `a secret variable must be commented out: ${line.split("=")[0].trim()}`);
  }
});

test("the public assets carry no credential and no database host", () => {
  const files = walk(join(ROOT, "public"), [".js", ".json", ".txt", ".webmanifest", ".xml", ".html"]);
  const offenders: string[] = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    if (JWT.test(text)) offenders.push(`${relative(ROOT, file)} contains a JWT`);
    if (/pooler\.supabase\.com|db\.[a-z0-9]{20}\.supabase\.co/.test(text)) {
      offenders.push(`${relative(ROOT, file)} names a database endpoint`);
    }
  }
  assert.deepEqual(offenders, [], offenders.join("; "));
});
