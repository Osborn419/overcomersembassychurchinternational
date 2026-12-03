/**
 * Idempotent migration runner. Executes each step once and records it.
 * Safe to call on every boot; guarded so concurrent requests share one run.
 */
import { MIGRATIONS } from "./schema";
import { getDriver, q } from "./index";

let migrationPromise: Promise<void> | null = null;

export async function ensureMigrated(): Promise<void> {
  if (!migrationPromise) {
    migrationPromise = run().catch(async (error) => {
      // Supabase pools may briefly race on DDL; retry once after a short pause.
      if (/already exists|duplicate key/i.test(String(error))) {
        try {
          await run();
          return;
        } catch (retryError) {
          migrationPromise = null;
          throw retryError;
        }
      }
      migrationPromise = null;
      throw error;
    });
  }
  return migrationPromise;
}

async function run(): Promise<void> {
  const driver = await getDriver();
  await driver.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name text PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     );`,
  );
  const applied = new Set(
    (await driver.query<{ name: string }>("SELECT name FROM schema_migrations")).map(
      (row) => row.name,
    ),
  );

  for (const step of MIGRATIONS) {
    if (applied.has(step.name)) continue;
    try {
      await driver.exec(step.sql);
    } catch (error) {
      // Some statements (generated columns, extension creation) are not idempotent
      // on re-run after a partial failure. Re-apply statement by statement.
      await applyStatementByStatement(driver, step.sql, error);
    }
    await q("INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT DO NOTHING", [
      step.name,
    ]);
  }
}

async function applyStatementByStatement(
  driver: Awaited<ReturnType<typeof getDriver>>,
  sql: string,
  originalError: unknown,
): Promise<void> {
  const statements = splitStatements(sql);
  let lastError: unknown = originalError;
  let failures = 0;
  for (const statement of statements) {
    try {
      await driver.exec(statement);
      lastError = null;
    } catch (error) {
      const message = String(error);
      if (/already exists|duplicate key|duplicate column/i.test(message)) continue;
      failures += 1;
      lastError = error;
      console.error("[db] migration statement failed:", message.slice(0, 400));
    }
  }
  if (failures > 0 && lastError) throw lastError;
}

/** Split SQL on top-level semicolons (ignores those inside $$ ... $$ blocks). */
export function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inDollarQuote = false;
  for (let i = 0; i < sql.length; i += 1) {
    const char = sql[i];
    if (char === "$" && sql[i + 1] === "$") {
      inDollarQuote = !inDollarQuote;
      current += "$$";
      i += 1;
      continue;
    }
    if (char === ";" && !inDollarQuote) {
      if (current.trim()) statements.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

/** Used by the CLI migration script to report progress. */
export async function migrationStatus(): Promise<{ name: string; applied: boolean }[]> {
  let applied = new Set<string>();
  try {
    const driver = await getDriver();
    applied = new Set(
      (await driver.query<{ name: string }>("SELECT name FROM schema_migrations")).map((row) => row.name),
    );
  } catch {
    applied = new Set();
  }
  return MIGRATIONS.map((step) => ({ name: step.name, applied: applied.has(step.name) }));
}
