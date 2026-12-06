/**
 * Demo-seeding guard.
 *
 * Demo seeding creates administrator accounts with a shared, publicly-known
 * password and inserts sample content. It must never be possible in production,
 * and there is deliberately **no environment override** that could enable it —
 * a bypass flag is the thing an attacker (or a tired operator) would reach for.
 *
 * The only supported way to create the first administrator in a real
 * environment is `scripts/create-owner.ts`, which is interactive, requires
 * policy-compliant credentials, and refuses to run when an owner already exists.
 */

export const SEED_PROTECTION_MESSAGE =
  "Demo seeding is permanently disabled in production. " +
  "Create the platform owner with `npm run owner:create` instead.";

/** Throws when demo seeding is attempted in a production environment. */
export function assertSeedAllowed(): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error(SEED_PROTECTION_MESSAGE);
  }
}

/**
 * True when demo seeding is permitted. Used by scripts for a friendly message
 * before any database work is attempted.
 */
export function seedAllowed(): boolean {
  return process.env.NODE_ENV !== "production";
}
