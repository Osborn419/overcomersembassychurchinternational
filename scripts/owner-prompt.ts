/**
 * The interactive half of owner creation: the four questions and every
 * validation that can refuse an answer before anything is written.
 *
 * Pulled out of `create-owner.ts` so the *whole* prompt sequence can be driven
 * in a test - the order of the prompts, which one hides its input, the
 * refusals, and the answers that come back - without a database, a terminal, or
 * an account. The database work (the single-owner guard, the insert, the audit
 * record) stays in `create-owner.ts`; nothing here imports it, so a test cannot
 * reach a database by accident.
 *
 * A refusal throws `OwnerPromptRefusal`; the caller turns it into the same
 * `✗ message` + exit 1 it always printed.
 */
import {
  DEMO_PASSWORD_REFUSAL,
  isDemoPassword as isDemoPasswordByDigest,
} from "../src/lib/security/demo-password";
import { checkPasswordPolicy } from "../src/lib/security/passwords";

export interface OwnerAnswers {
  fullName: string;
  email: string;
  password: string;
}

/** What the operator sees when an answer is refused. */
export class OwnerPromptRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OwnerPromptRefusal";
  }
}

export type ReadLine = (label: string, hidden?: boolean) => Promise<string>;

export interface PromptOptions {
  /**
   * Injection point for the demo-password tripwire. The real implementation is
   * a 600k-iteration PBKDF2 comparison against a pinned digest, and the retired
   * value is deliberately not in the tree, so a test supplies a stub to drive
   * the refusal path. Production always uses the real one.
   */
  isDemoPassword?: (password: unknown) => boolean;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

/**
 * Ask for the owner's details and return them only if every answer is
 * acceptable. Nothing is written; no database is opened.
 */
export async function promptForOwner(
  readLine: ReadLine,
  { isDemoPassword = isDemoPasswordByDigest }: PromptOptions = {},
): Promise<OwnerAnswers> {
  const fullName = (await readLine("Head Pastor's full name: ")).trim();
  if (fullName.length < 3) throw new OwnerPromptRefusal("A full name is required.");

  const email = (await readLine("Church email address: ")).trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) {
    throw new OwnerPromptRefusal("That does not look like a valid email address.");
  }

  const password = await readLine("Choose a password (not echoed): ", true);
  // Refuses both the locally-configured fixture password and the retired,
  // publicly-exposed one. Environment-independent: the retired value is pinned
  // as a PBKDF2 digest, so this still fires when DEMO_PASSWORD is unset.
  if (isDemoPassword(password)) {
    throw new OwnerPromptRefusal(DEMO_PASSWORD_REFUSAL);
  }
  const policy = checkPasswordPolicy(password, [fullName, email.split("@")[0]]);
  if (!policy.ok) {
    throw new OwnerPromptRefusal(`Password rejected: ${policy.problems.join(" ")}`);
  }

  const confirmation = (
    await readLine(
      `\nCreate the protected owner for ${email}? This account cannot be demoted or deleted. Type CREATE: `,
    )
  ).trim();
  if (confirmation !== "CREATE") {
    throw new OwnerPromptRefusal("Confirmation did not match. Nothing was written.");
  }

  return { fullName, email, password };
}
