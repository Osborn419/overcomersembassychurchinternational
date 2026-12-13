/**
 * Create the platform's single protected owner (the Head Pastor).
 *   npm run owner:create
 *
 * This is the ONLY supported way to create the first administrator in a real
 * environment. Demo seeding is permanently refused in production, and this
 * command never prints or transmits a password.
 *
 * Refusals:
 *   • Demo password, or any password failing the policy.
 *   • An owner already designated (ownership transfer is separate + audited).
 *   • Any existing super_admin account in the database.
 *   • Non-interactive execution without an explicit confirmation.
 */
import { stdin, stdout } from "node:process";
import { q, queryOne, getDriver } from "../src/lib/db";
import { ensureMigrated } from "../src/lib/db/migrate";
import { hashPassword, verifyPassword } from "../src/lib/security/passwords";
import { designateOwner, getOwner, OWNER_PROFILE_KEY, recordOwnerCreation } from "../src/lib/governance";
import { randomUUID } from "node:crypto";
import { createLineReader } from "./line-reader";
import { OwnerPromptRefusal, promptForOwner, type OwnerAnswers } from "./owner-prompt";

/**
 * Interactive reader. Terminal handling - raw mode, Windows CR, Unix LF, piped
 * CRLF, backspace, escape sequences and restore-on-exit - lives in
 * `line-reader.ts` so it can be tested without a terminal; see the comment
 * there for the raw-mode bugs that produced it.
 */
const { readLine, cleanup } = createLineReader({
  input: stdin,
  output: stdout,
  processEvents: process,
});

function fail(message: string): never {
  cleanup();
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

async function main() {
  if (process.argv.includes("--yes") && !process.stdin.isTTY) {
    fail(
      "Refusing to run non-interactively: owner creation must be a deliberate, typed confirmation.",
    );
  }

  try {
    await ensureMigrated();

    const existingOwner = await getOwner();
    if (existingOwner) {
      fail(
        "A protected owner is already designated. Ownership can only change through an explicit transfer by the current owner (password + TOTP).",
      );
    }
    const existingAdmin = await queryOne<{ email: string }>(
      "SELECT email FROM profiles WHERE role = 'super_admin' LIMIT 1",
    );
    if (existingAdmin) {
      fail(
        `A super_admin account already exists (${existingAdmin.email}). Refusing to create a second owner. Resolve this account deliberately before continuing.`,
      );
    }

    // The four questions and every refusal that can happen before a write.
    // `promptForOwner` owns no database access; see scripts/owner-prompt.ts.
    let answers: OwnerAnswers;
    try {
      answers = await promptForOwner(readLine);
    } catch (error) {
      if (error instanceof OwnerPromptRefusal) fail(error.message);
      throw error;
    }
    const { fullName, email, password } = answers;

    const id = randomUUID();
    const hash = await hashPassword(password);
    await q(
      `INSERT INTO profiles
         (id, email, full_name, password_hash, role, status, must_change_password, mfa_enabled)
       VALUES ($1, $2, $3, $4, 'super_admin', 'active', false, false)`,
      [id, email, fullName, hash],
    );
    await designateOwner(id);

    // Prove the hash round-trips before declaring success.
    const stored = await queryOne<{ password_hash: string }>(
      "SELECT password_hash FROM profiles WHERE id = $1",
      [id],
    );
    if (!stored || !(await verifyPassword(password, stored.password_hash))) {
      fail("Verification of the stored password failed. Investigate before using this account.");
    }

    const audited = await recordOwnerCreation(
      { id, email, fullName, role: "super_admin", status: "active" },
      { source: "scripts/create-owner.ts" },
    );

    cleanup();
    console.log("\n✓ Protected owner created.");
    if (!audited) {
      console.warn("  ! The audit entry could not be written. Record this creation manually.");
    }
    console.log(`  ${fullName} <${email}>`);
    console.log(`  settings.${OWNER_PROFILE_KEY} = ${id}`);
    console.log("\nThis account is NOT production-ready yet. Before going live it must:");
    console.log("  1. enrol multi-factor authentication;");
    console.log("  2. be issued recovery codes;");
    console.log("  3. be marked setup-complete (governance.ownerSetupComplete).");
    console.log("");
  } finally {
    cleanup();
  }
  await (await getDriver()).close();
}

await main();
