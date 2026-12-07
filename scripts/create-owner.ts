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
import { hashPassword, checkPasswordPolicy, verifyPassword } from "../src/lib/security/passwords";
import { DEMO_PASSWORD_REFUSAL, isDemoPassword } from "../src/lib/security/demo-password";
import { designateOwner, getOwner, OWNER_PROFILE_KEY, recordOwnerCreation } from "../src/lib/governance";
import { randomUUID } from "node:crypto";
import { createLineReader } from "./line-reader";

/**
 * Interactive reader. Enter handling - Windows CR, Unix LF, and piped CRLF -
 * lives in `line-reader.ts` so it can be tested without a terminal; see the
 * comment there for the raw-mode bug that produced it.
 */
const { readLine, cleanup } = createLineReader({ input: stdin, output: stdout });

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

    const fullName = (await readLine("Head Pastor's full name: ")).trim();
    if (fullName.length < 3) fail("A full name is required.");

    const email = (await readLine("Church email address: ")).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) {
      fail("That does not look like a valid email address.");
    }

    const password = await readLine("Choose a password (not echoed): ", true);
    // Refuses both the locally-configured fixture password and the retired,
    // publicly-exposed one. Environment-independent: the retired value is pinned
    // as a PBKDF2 digest, so this still fires when DEMO_PASSWORD is unset.
    if (isDemoPassword(password)) {
      fail(DEMO_PASSWORD_REFUSAL);
    }
    const policy = checkPasswordPolicy(password, [fullName, email.split("@")[0]]);
    if (!policy.ok) fail(`Password rejected: ${policy.problems.join(" ")}`);

    const confirmation = (
      await readLine(`\nCreate the protected owner for ${email}? This account cannot be demoted or deleted. Type CREATE: `)
    ).trim();
    if (confirmation !== "CREATE") fail("Confirmation did not match. Nothing was written.");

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
