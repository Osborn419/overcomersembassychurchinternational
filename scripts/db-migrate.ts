/**
 * Apply database migrations.
 *   npm run db:migrate
 * Uses DATABASE_URL when present (Supabase/Postgres), otherwise the embedded
 * PGlite database in data/ — the same SQL either way.
 */
import { ensureMigrated, migrationStatus } from "../src/lib/db/migrate";
import { getDriver } from "../src/lib/db";

const before = await migrationStatus();
const driver = await getDriver();
console.log(`[db] driver: ${driver.label}`);
await ensureMigrated();
const after = await migrationStatus();

for (const step of after) {
  const wasApplied = before.find((entry) => entry.name === step.name)?.applied;
  console.log(`  ${step.applied && !wasApplied ? "applied " : step.applied ? "already " : "pending "} ${step.name}`);
}
console.log("[db] migrations complete");
await driver.close();
