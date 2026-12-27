/**
 * Read-only go/no-go check before the production migration release.
 *
 *   DATABASE_URL=... npm run db:release-check
 *
 * Runs the checks in src/lib/db/release-check.ts against the configured database,
 * prints them, and exits 0 for GO and 1 for NO-GO. It never writes, never applies a
 * migration and never asks for anything beyond the connection the application
 * already uses.
 */
import { getDriver } from "../src/lib/db/index";
import { releaseCheck, type ReleaseQuery } from "../src/lib/db/release-check";

async function main() {
  const driver = await getDriver();

  const query: ReleaseQuery = async (sql, params) =>
    driver.query(sql, params as readonly never[] | undefined);

  let report;
  try {
    report = await releaseCheck(query);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`\nrelease check could not run: ${message}`);
    console.error("Nothing was written. The ledger could not be read, which usually");
    console.error("means the connection, the TLS settings, or the target database.");
    process.exit(2);
  } finally {
    if ("close" in driver && typeof driver.close === "function") {
      await driver.close();
    }
  }

  console.log("\nOECI production migration release check\n");
  console.log(`  ledger:   ${report.ledger.length} migration(s) recorded`);
  console.log(`  pending:  ${report.pending.length ? report.pending.join(", ") : "(none)"}`);
  console.log(`  tables:   ${report.tables} in public`);
  if (report.databaseBytes !== null) {
    console.log(`  size:     ${(report.databaseBytes / 1024 / 1024).toFixed(2)} MB`);
  }
  console.log(`  roles:    ${report.roles.length ? report.roles.join(", ") : "(none found)"}`);
  console.log(`  RLS on:   ${report.rlsTables} table(s); exposed to anon/authenticated: ${report.exposedTables}`);

  console.log("\n  findings:");
  if (report.findings.length === 0) console.log("    (none)");
  for (const finding of report.findings) {
    const marker = finding.severity === "blocker" ? "BLOCKER" : finding.severity.toUpperCase();
    console.log(`    ${marker.padEnd(8)} ${finding.code}: ${finding.message}`);
  }

  console.log("");
  if (report.verdict === "GO") {
    console.log("GO: the pending migrations can be applied, after a verified backup.");
    console.log("    Apply them with: npm run db:migrate   (one command, in order)");
    process.exit(0);
  }

  const blockers = report.findings.filter((finding) => finding.severity === "blocker");
  console.log(`NO-GO: ${blockers.length} blocker(s). Do not apply anything yet.`);
  process.exit(1);
}

void main();
