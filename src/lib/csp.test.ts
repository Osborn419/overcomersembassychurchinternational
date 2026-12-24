import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("CSP allows audio from the church Supabase project only", async () => {
  const middleware = await readFile(
    new URL("../middleware.ts", import.meta.url),
    "utf8",
  );

  assert.ok(
    middleware.includes("media-src 'self' https://afgjvlxvcxezjbodyumo.supabase.co"),
    "The church Supabase storage origin must be allowed.",
  );

  assert.equal(
    middleware.includes("*.supabase.co"),
    false,
    "Other Supabase projects must not be allowed.",
  );
});
