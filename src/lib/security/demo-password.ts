/**
 * Server-side demo-password policy.
 *
 * Single source of truth for the development fixture password used by the seed
 * script, and for the permanent refusal of the retired public value.
 *
 * Why this module exists
 * ----------------------
 * The demo password used to be a string literal in `src/lib/db/seed.ts`. It was
 * published with this repository and must never be usable again. Two things are
 * needed:
 *
 *   1. the live fixture value must come from the environment, never from source;
 *   2. the retired value must stay refused *even when the environment is empty*.
 *
 * (2) is the subtle half. A guard written as `password === process.env.DEMO_PASSWORD`
 * silently stops working when the variable is unset, because the submitted
 * password is then compared against `undefined` and never matches. So the retired
 * value is pinned below as a PBKDF2 digest and matched with a constant-time
 * comparison — no environment variable required, and no plaintext in the tree.
 *
 * The digest is a tripwire, not a secret: it identifies a value that is already
 * public, so that the code can keep refusing it. It is deliberately expensive
 * (PBKDF2-HMAC-SHA256, 600k iterations) so it cannot be turned back into the
 * value by cheap guessing.
 *
 * Server-side only — this module uses `node:crypto` and must never be imported
 * into a client component.
 */
import { createHash, pbkdf2Sync, timingSafeEqual } from "node:crypto";

/** Environment variable holding the live development fixture password. */
export const DEMO_CREDENTIAL_ENV = "DEMO_PASSWORD";

/** Where a developer is told to put it. Git-ignored. */
export const DEMO_CREDENTIAL_FILE = ".env.development.local";

/** Fixed, non-secret salt: the pin must not depend on the environment. */
const LEGACY_SALT = "oeci:demo-password:v1";
const LEGACY_ITERATIONS = 600_000;
const LEGACY_KEYLEN = 32;

/**
 * PBKDF2 digest of the retired, publicly-exposed demo password.
 *
 * Pinned so `owner:create` refuses that value permanently — on a fresh clone, in
 * CI, and with no environment configured. Verified against the historical value
 * when it was retired. The refusal is enforced and tested in
 * `src/lib/security/demo-password.test.ts`.
 */
export const DEMO_PASSWORD_DIGEST =
  "778e5d219181e22b9180e9299efd7c3b9ea480f2b149d8915033615cafe41a4b";

function derive(password: string): Buffer {
  return pbkdf2Sync(
    Buffer.from(password.normalize("NFKC"), "utf8"),
    Buffer.from(LEGACY_SALT, "utf8"),
    LEGACY_ITERATIONS,
    LEGACY_KEYLEN,
    "sha256",
  );
}

/** Constant-time comparison of two strings of any length. */
function fixedTimeEquals(a: string, b: string): boolean {
  // Hash first so the comparison is length-independent and cannot leak length.
  const left = createHash("sha256").update(a, "utf8").digest();
  const right = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(left, right);
}

/**
 * True when `password` is the retired demo value.
 *
 * Environment-independent by design: works with `DEMO_PASSWORD` unset, and keeps
 * working if a developer later sets their fixture back to the published value.
 */
export function isRetiredDemoPassword(password: unknown): boolean {
  if (typeof password !== "string" || password.length === 0) return false;
  const expected = Buffer.from(DEMO_PASSWORD_DIGEST, "hex");
  if (expected.length !== LEGACY_KEYLEN) return false;
  return timingSafeEqual(derive(password), expected);
}

/**
 * The configured development fixture password, or `undefined` when unset.
 * Never falls back to a hardcoded value — a fallback would recreate the exposure.
 */
export function demoPassword(): string | undefined {
  const raw = process.env[DEMO_CREDENTIAL_ENV];
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * The configured fixture password, or a thrown error telling the developer how
 * to set one. Used by the seed script so it fails closed and legibly.
 */
export function requireDemoPassword(): string {
  const value = demoPassword();
  if (!value) {
    throw new Error(
      "Seeding demo accounts needs a local fixture password.\n" +
        `Set ${DEMO_CREDENTIAL_ENV} in ${DEMO_CREDENTIAL_FILE} (git-ignored) and run again.\n` +
        "There is no built-in default: a shared, committed password is what this replaced.",
    );
  }
  return value;
}

/**
 * True when `password` must be refused as a demo credential: either the value
 * this checkout currently seeds with, or the retired public value.
 *
 * An unset environment never makes this return true by accident.
 */
export function isDemoPassword(password: unknown): boolean {
  if (typeof password !== "string" || password.length === 0) return false;
  const configured = demoPassword();
  if (configured !== undefined && fixedTimeEquals(password, configured)) return true;
  return isRetiredDemoPassword(password);
}

/** Message shown when owner creation is handed a demo credential. */
export const DEMO_PASSWORD_REFUSAL =
  "That is a development demo password. Choose a real, unique password.";
