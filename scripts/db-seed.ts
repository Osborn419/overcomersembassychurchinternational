/**
 * Seed the database. Idempotent — safe to run repeatedly.
 *   npm run db:seed
 */
import { seedAll, DEMO_PASSWORD, SUPER_ADMIN_EMAIL } from "../src/lib/db/seed";
import { getDriver } from "../src/lib/db";

const result = await seedAll();
console.log("[seed] created:", result.created.join(", ") || "nothing");
console.log("[seed] skipped:", result.skipped.join(", ") || "nothing");
console.log("");
console.log("Demo sign-in (change immediately):");
console.log(`  Super Admin : ${SUPER_ADMIN_EMAIL} / ${DEMO_PASSWORD}`);
console.log("  Quiz Admin  : quiz@overcomersembassy.org / " + DEMO_PASSWORD);
console.log("  Member      : ama@example.com / " + DEMO_PASSWORD);
await (await getDriver()).close();
