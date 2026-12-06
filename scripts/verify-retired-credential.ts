/**
 * Verify that the retired demo credential is still refused.
 *   npm run verify:retired-credential
 *
 * Why this is a separate script and not a unit test
 * ------------------------------------------------
 * The digest pinned in `@/lib/security/demo-password` is only meaningful if it
 * actually corresponds to the retired, once-published value. Proving that
 * requires reading the value from the commit that introduced it, which makes the
 * check depend on local Git history.
 *
 * An earlier version of this check lived in the test suite and returned `null`
 * when history was unavailable — so in a shallow clone or a source archive it
 * silently skipped the only assertion that ties the pin to reality, while the
 * suite still reported success. That is worse than no check at all.
 *
 * This script therefore fails loudly. Every unavailable precondition is an error
 * with an explanation, never a quiet pass. It prints no credential value: the
 * historical value is held in memory only, and every message uses a fingerprint.
 *
 * Exit codes
 *   0  the pin matches the retired value, and the value is absent from the tree
 *   1  a check failed, or a precondition is missing (see the diagnostic)
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  DEMO_PASSWORD_DIGEST,
  isRetiredDemoPassword,
} from "../src/lib/security/demo-password";

/** The commit that introduced the retired value, and still carries it. */
const RETIRED_VALUE_COMMIT = "add43bc";
const RETIRED_VALUE_PATH = "src/lib/db/seed.ts";
const DEFINITION = /export const DEMO_PASSWORD = "([^"]+)";/;

const failures: string[] = [];

function fail(message: string): void {
  failures.push(message);
  console.error(`  ✗ ${message}`);
}

function ok(message: string): void {
  console.log(`  ✓ ${message}`);
}

function fingerprint(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex").slice(0, 12);
}

function git(args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

console.log("\nRetired credential verification");
console.log("────────────────────────────────\n");

// ── Precondition 1: this must be a Git working tree ──────────────────────────
try {
  git(["rev-parse", "--git-dir"]);
  ok("running inside a Git working tree");
} catch {
  fail(
    "Not a Git working tree, so the retired value cannot be re-derived.\n" +
      "     This check needs history by design. Run it from the full checkout:\n" +
      "       git clone <repo> && npm install && npm run verify:retired-credential\n" +
      "     It deliberately does not pass when history is missing.",
  );
}

// ── Precondition 2: the introducing commit must be present ───────────────────
let historical: string | null = null;
if (failures.length === 0) {
  try {
    git(["cat-file", "-e", `${RETIRED_VALUE_COMMIT}^{commit}`]);
    ok(`commit ${RETIRED_VALUE_COMMIT} is available locally`);
  } catch {
    const shallow = (() => {
      try {
        return git(["rev-parse", "--is-shallow-repository"]).trim() === "true";
      } catch {
        return false;
      }
    })();
    fail(
      `commit ${RETIRED_VALUE_COMMIT} is not available in this clone.\n` +
        `     ${shallow ? "This is a SHALLOW clone." : "The commit may have been pruned or the clone filtered."}\n` +
        `     Fetch the history and re-run:\n` +
        `       git fetch --unshallow origin    # shallow clone\n` +
        `       git fetch origin ${RETIRED_VALUE_COMMIT}\n` +
        `     The pin in src/lib/security/demo-password.ts is UNVERIFIED until this passes.`,
    );
  }
}

// ── Precondition 3: the historical definition must be readable ───────────────
if (failures.length === 0) {
  try {
    historical = git(["show", `${RETIRED_VALUE_COMMIT}:${RETIRED_VALUE_PATH}`]);
  } catch {
    fail(
      `could not read ${RETIRED_VALUE_PATH} at ${RETIRED_VALUE_COMMIT}.\n` +
        `     The path or the commit layout has changed; update RETIRED_VALUE_PATH\n` +
        `     in scripts/verify-retired-credential.ts after confirming the move.`,
    );
  }
}

let retired: string | null = null;
if (historical !== null) {
  const match = historical.match(DEFINITION);
  if (match) {
    retired = match[1];
    ok(`retired value located in history (fingerprint ${fingerprint(retired)}, ${retired.length} chars)`);
  } else {
    fail(
      `no \`export const DEMO_PASSWORD = "…";\` found in ${RETIRED_VALUE_PATH} at ${RETIRED_VALUE_COMMIT}.\n` +
        `     The definition was reformatted; update DEFINITION to match.`,
    );
  }
}

// ── Check 1: the pin must correspond to the retired value ────────────────────
if (retired !== null) {
  if (isRetiredDemoPassword(retired)) {
    ok("the PBKDF2 pin matches the retired value (refusal is effective)");
  } else {
    fail(
      "the PBKDF2 pin does NOT match the retired value.\n" +
        "     The refusal in owner:create would not fire for the published password.\n" +
        `     Expected digest: ${DEMO_PASSWORD_DIGEST}\n` +
        "     Re-derive it with scripts/verify-retired-credential.ts and update\n" +
        "     DEMO_PASSWORD_DIGEST in src/lib/security/demo-password.ts.",
    );
  }

  // A pin that matches everything is as useless as one that matches nothing.
  if (!isRetiredDemoPassword(retired + "-not-the-password")) {
    ok("the pin does not match unrelated input (no false positives)");
  } else {
    fail("the pin matches unrelated input — the comparison is broken.");
  }
}

// ── Check 2: the retired value must be gone from the current tree ────────────
if (retired !== null) {
  const tracked = git(["ls-files"]).split("\n").filter(Boolean);
  const hits: string[] = [];
  for (const file of tracked) {
    let content: string;
    try {
      content = readFileSync(file, "utf8");
    } catch {
      continue; // binary or unreadable
    }
    if (content.includes(retired)) hits.push(file);
  }
  if (hits.length === 0) {
    ok(`retired value absent from all ${tracked.length} tracked files`);
  } else {
    fail(
      `retired value still present in ${hits.length} tracked file(s):\n` +
        hits.map((h) => `       ${h}`).join("\n"),
    );
  }
}

// ── Check 3: the seeding module must not carry a literal ─────────────────────
{
  const source = readFileSync(new URL("../src/lib/db/seed.ts", import.meta.url), "utf8");
  if (/DEMO_PASSWORD\s*=\s*["'`]/.test(source)) {
    fail("src/lib/db/seed.ts assigns a demo password literal");
  } else {
    ok("src/lib/db/seed.ts carries no demo password literal");
  }
}

// ── Verdict ──────────────────────────────────────────────────────────────────
console.log("");
if (failures.length > 0) {
  console.error(`✗ FAILED — ${failures.length} check(s) did not pass.`);
  console.error("  The retired credential is NOT verified. Do not treat this as a pass.\n");
  process.exit(1);
}
console.log("✓ PASSED — the retired credential is pinned, refused, and absent from the tree.\n");
