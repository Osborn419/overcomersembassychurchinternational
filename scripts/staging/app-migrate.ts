/**
 * Apply migrations through the application's own runner.
 *
 * `migrateExplicitly()` is the only function in the product permitted to change
 * schema, and `npm run db:migrate` is its only caller. A staging rehearsal that
 * hand-rolled the SQL would prove nothing about the code path production uses, so
 * the fresh-install and upgrade phases both go through this file.
 *
 * Guard rails: loopback host only, never `NODE_ENV=production`, never a hosted
 * Supabase host.
 */
import { migrateExplicitly } from "../../src/lib/db/migrate";
import { getDriver } from "../../src/lib/db/index";
import { MIGRATIONS } from "../../src/lib/db/schema";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
if (process.env.NODE_ENV === "production") {
  throw new Error("Refusing to migrate with NODE_ENV=production: this harness is staging-only.");
}
if (/supabase\.(co|com)|pooler\.supabase/i.test(url)) {
  throw new Error("Refusing to run against a hosted Supabase database.");
}
const host = new URL(url).hostname;
if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
  throw new Error(`Refusing to run against non-loopback host ${host}.`);
}

await migrateExplicitly();
const driver = await getDriver();
const rows = await driver.query<{ name: string }>("SELECT name FROM schema_migrations ORDER BY name");
const ledger = rows.map((row) => row.name);
console.log(
  JSON.stringify({ via: "migrateExplicitly", ledger, order: MIGRATIONS.map((step) => step.name) }),
);
await driver.close();
