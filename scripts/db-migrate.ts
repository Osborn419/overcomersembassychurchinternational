/**
 * Apply database migrations.
 *   npm run db:migrate
 *
 * This is the ONLY supported way to change schema. The application never
 * migrates during a build or in production; it fails with a clear message and
 * tells the operator to run this command.
 * Uses DATABASE_URL when present (Supabase/Postgres), otherwise the embedded
 * PGlite database in data/ — the same SQL either way.
 */
import { migrateExplicitly, migrationStatus } from "../src/lib/db/migrate";
import { getDriver } from "../src/lib/db";

const before = await migrationStatus();
const driver = await getDriver();
console.log(`[db] driver: ${driver.label}`);
await migrateExplicitly();
const after = await migrationStatus();

for (const step of after) {
  const wasApplied = before.find((entry) => entry.name === step.name)?.applied;
  console.log(`  ${step.applied && !wasApplied ? "applied " : step.applied ? "already " : "pending "} ${step.name}`);
}
console.log("[db] migrations complete");
await driver.close();
