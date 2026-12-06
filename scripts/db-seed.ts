/**
 * Seed a DEVELOPMENT database with demo content.
 *   npm run db:seed
 *
 * Permanently refused when NODE_ENV=production. There is no override flag by
 * design; production administrators are created with `npm run owner:create`.
 */
import { seedAll } from "../src/lib/db/seed";
import { assertSeedAllowed, SEED_PROTECTION_MESSAGE } from "../src/lib/db/seed-guard";
import { getDriver } from "../src/lib/db";

try {
  assertSeedAllowed();
} catch {
  console.error(`\n✗ ${SEED_PROTECTION_MESSAGE}\n`);
  process.exit(1);
}

const result = await seedAll();
console.log("[seed] created:", result.created.join(", ") || "nothing");
console.log("[seed] skipped:", result.skipped.join(", ") || "nothing");
console.log("");
console.log("Development demo accounts were created.");
console.log("They use the local fixture password from DEMO_PASSWORD in the git-ignored");
console.log(".env.development.local. That credential is NEVER valid in production,");
console.log("where seeding is refused and owner creation uses npm run owner:create.");
await (await getDriver()).close();
