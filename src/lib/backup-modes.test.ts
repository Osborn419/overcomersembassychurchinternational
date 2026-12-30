/**
 * The backup runbook has two modes that must never touch each other:
 *
 *   synthetic  - scripts/backup-stage0-rehearsal.ps1, loopback only, no
 *                credentials, no Supabase, ports 55432 (source) and 55433
 *                (restore) on two separate clusters;
 *   production - Stages 1-3 in docs/OPERATIONS.md, Supabase only, mandatory
 *                verify-full TLS preflight on port 5432.
 *
 * These are structural assertions on the files the owner will actually run.
 * They cannot prove PowerShell behaves - the stage0-windows-51 job of
 * .github/workflows/backup-drill-windows.yml runs the rehearsal for real on Windows
 * PowerShell 5.1 with PostgreSQL 17 and 7-Zip - but they do prove that the rehearsal
 * cannot reach production, even by accident, that it never returns to the hand-rolled
 * .NET pipes Windows PowerShell 5.1 rejects, and that the production path cannot lose
 * its TLS preflight.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SCRIPT = readFileSync("scripts/backup-stage0-rehearsal.ps1", "utf8");
const DOC = readFileSync("docs/OPERATIONS.md", "utf8");

function section(start: string, end: string): string {
  const from = DOC.indexOf(start);
  const to = DOC.indexOf(end, from + 1);
  assert.ok(from >= 0 && to > from, `section ${start} .. ${end} not found`);
  return DOC.slice(from, to);
}

const STAGE0 = section("### Stage 0", "### The connection, and TLS");
const PRODUCTION =
  section("### The connection, and TLS", "### Failure handling");

test("the rehearsal script cannot reach production or read a credential", () => {
  const forbidden = [
    "Assert-SupabaseTarget",
    "PGPASSWORD",
    "PGSSLMODE",
    "PGSSLROOTCERT",
    "verify-full",
    "project-ref",
    "ProjectRef",
    "DATABASE_URL",
    ".supabase.co",
    "supabase.com",
    "5432",
    "6543",
  ];
  for (const needle of forbidden) {
    /* Word boundaries matter: "55432" contains "5432" as a substring. */
    assert.equal(
      new RegExp(`(?<![0-9])${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![0-9])`, "i").test(SCRIPT),
      false,
      `the Stage 0 script must not mention ${needle}`,
    );
  }
});

test("the rehearsal uses loopback only, on two different ports", () => {
  const addresses = SCRIPT.match(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g) ?? [];
  assert.ok(addresses.length > 0, "the script must name its loopback address");
  assert.deepEqual(
    [...new Set(addresses)],
    ["127.0.0.1"],
    "the only network address in the rehearsal is 127.0.0.1",
  );

  assert.match(SCRIPT, /\$SourcePort\s*=\s*55432\b/, "the source cluster keeps port 55432");
  assert.match(SCRIPT, /\$RestorePort\s*=\s*55433\b/, "the restore cluster has its own port 55433");

  /* The ports are used through the variables only: a literal port in a command
     would mean a second, undocumented cluster or a hard-coded restore target. */
  assert.equal(/-p\s*55432/.test(SCRIPT), false, "no command may hard-code the source port");
  assert.equal(/-p\s*55433/.test(SCRIPT), false, "no command may hard-code the restore port");
  assert.match(SCRIPT, /'-p'\s*,\s*\$SourcePort|' -p ' \+ \$SourcePort/, "pg_dump/psql use the source port variable");
  /* An int concatenated into a command line is fine in PowerShell, and the current script
     casts it explicitly; either way the port must come from the variable, never a literal. */
  assert.match(SCRIPT, /-p ' \+ (\[string\])?\$RestorePort/, "restore uses the restore port variable");

  assert.match(SCRIPT, /'-A',\s*'trust'/, "the throwaway clusters use local trust auth");
  assert.match(SCRIPT, /listen_addresses=/, "the clusters are bound to the loopback interface");
});

/* Windows PowerShell 5.1 is the reason this test exists. It rejects a stdin pipe that .NET
   creates for pg_restore, and a .NET pipe from pg_dump into 7-Zip put three bytes in front of
   the PGDMP signature. An earlier revision of the rehearsal did both by hand and only ever got
   parsed in CI; the corrected form delegates to the tested runner in backup-verify.ps1 and is
   now executed by the stage0-windows-51 job. These assertions pin the corrected form, so a
   regression back to hand-rolled .NET streams fails here rather than on the owner's machine. */
test("the rehearsal checks every native exit code and never drives a native process itself", () => {
  assert.match(
    SCRIPT,
    /\$code = \$LASTEXITCODE\s*\r?\n\s*if \(\$code -ne 0\)/,
    "Invoke-Native must read the exit code immediately after the call",
  );
  assert.equal(
    SCRIPT.includes("cmd.exe"),
    false,
    "the script builds no shell command runner of its own; it calls the tested helper",
  );
  assert.equal(
    SCRIPT.includes("System.Diagnostics.Process"),
    false,
    "no hand-rolled native process: PowerShell 5.1 rejects a .NET stdin pipe into pg_restore",
  );
  assert.equal(
    SCRIPT.includes("BaseStream"),
    false,
    "no .NET stream copy: it corrupted the PGDMP header on Windows",
  );
  assert.match(SCRIPT, /\. \$verifyLibrary/, "the rehearsal uses the tested tool runner from backup-verify.ps1");
  assert.ok(
    (SCRIPT.match(/Invoke-ShellLineToLog/g) ?? []).length >= 3,
    "dump, decrypt and restore each run through the bounded shell runner",
  );
  /* Bounded means the outcome is read, not assumed: every runner call in the script is
     followed by a check of its exit code or its timeout flag. */
  for (const marker of ["TimedOut", "ExitCode"]) {
    assert.ok(SCRIPT.includes(marker), `the script must read ${marker} from every tool run`);
  }
  assert.equal(
    /STAGE 0 (PASSED|FAILED)/.test(SCRIPT),
    false,
    "the script must not print a verdict of its own; Get-Stage0Outcome decides",
  );
  assert.match(CLEANUP, /STAGE 0 PASSED/, "success is only announced on the passing path");
  assert.match(CLEANUP, /STAGE 0 FAILED: ' \+ \$FailureMessage/, "a failure reason must be reported");
});

test("the Stage 0 section of the runbook needs no production input", () => {
  for (const needle of ["Assert-SupabaseTarget", "PGPASSWORD", "project-ref", "PGSSLROOTCERT"]) {
    assert.equal(
      STAGE0.includes(needle),
      false,
      `the Stage 0 instructions must not require ${needle}`,
    );
  }
  assert.match(STAGE0, /backup-stage0-rehearsal\.ps1/, "Stage 0 is one script, not a procedure");
  assert.match(STAGE0, /55432/, "the source port is stated");
  assert.match(STAGE0, /55433/, "the restore port is stated");
  assert.equal(
    /instead of the production connection/i.test(STAGE0),
    false,
    "Stage 0 must not ask the owner to adapt the production commands",
  );
});

test("the production path still demands verified TLS on 5432", () => {
  assert.match(PRODUCTION, /verify-full/, "verify-full must remain mandatory");
  assert.match(PRODUCTION, /PGSSLROOTCERT/, "the root certificate must be supplied");
  assert.match(PRODUCTION, /Assert-SupabaseTarget/, "the identity preflight must be called");
  assert.match(PRODUCTION, /5432/, "the session port must be 5432");
  assert.equal(/-p\s*6543/.test(DOC), false, "no command may target the transaction pooler");
  assert.equal(/postgres(ql)?:\/\/[^\s`]*6543/.test(DOC), false, "no connection string may target port 6543");
  for (const line of DOC.split("\n")) {
    if (!line.includes(":6543")) continue;
    assert.ok(
      /transaction pool(?:er|ing)/i.test(line),
      `a connection string targets port 6543: ${line.trim()}`,
    );
  }
});

test("production stages never point at the rehearsal clusters", () => {
  assert.equal(
    PRODUCTION.includes("55433"),
    false,
    "the production drill must not use the rehearsal restore port",
  );
  assert.equal(
    PRODUCTION.includes("127.0.0.1:55432") && PRODUCTION.includes("rehearsal"),
    false,
    "the production stages must not target the synthetic source database",
  );
});

/* ---------------------------------------------------- cleanup contract */

const CLEANUP = readFileSync("scripts/backup-cluster-cleanup.ps1", "utf8");
const VERIFY = readFileSync("scripts/backup-verify.ps1", "utf8");

test("cleanup checks the stop exit code and proves the cluster is down first", () => {
  assert.match(
    CLEANUP,
    /-m fast -w stop[\s\S]{0,200}\$LASTEXITCODE/,
    "the exit code must be read immediately after pg_ctl stop",
  );
  assert.match(CLEANUP, /function Test-ClusterRunning/, "a running check must exist");
  assert.match(CLEANUP, /GetActiveTcpListeners/, "the port is checked independently of pg_ctl");
  assert.match(
    CLEANUP,
    /if \(-not \$safe\) \{ return \$false \}/,
    "removal must refuse when stopping was not proven",
  );
  const warning = CLEANUP.slice(CLEANUP.indexOf("Write-Warning (\"Cluster '"));
  assert.match(warning, /\$Port/, "the warning must name the port");
  assert.match(warning, /\$DataDir/, "the warning must name the directory");
});

test("the rehearsal script registers both clusters before it starts either", () => {
  const firstStart = SCRIPT.indexOf("Start-ScratchCluster -Cluster");
  const registration = SCRIPT.indexOf("$clusters       = @($sourceCluster, $restoreCluster)");
  assert.ok(registration > 0, "the clusters must be registered up front");
  assert.ok(
    registration < firstStart,
    "registration must happen before the first start, so partial startup is covered",
  );
  assert.match(
    SCRIPT,
    /Invoke-ClusterCleanup -Clusters \$clusters/,
    "cleanup must cover every registered cluster, started or not",
  );
  assert.equal(
    /Remove-Item -LiteralPath \$(SourceData|RestoreData)/.test(SCRIPT),
    false,
    "no blind delete of a cluster directory may remain",
  );
  assert.match(
    SCRIPT,
    /\$failureMessage = \$_\.[A-Za-z]+/,
    "the original failure reason must be retained",
  );
  assert.ok(
    SCRIPT.lastIndexOf("Get-Stage0Outcome") > SCRIPT.lastIndexOf("finally {"),
    "the verdict must be computed after cleanup, so cleanup cannot hide the reason",
  );
  assert.ok(
    CLEANUP.indexOf("'STAGE 0 FAILED: ' + $FailureMessage") <
      CLEANUP.indexOf("cleanup incomplete"),
    "the original reason must be listed before the cleanup warning",
  );
});

test("cleanup success gates the rehearsal's exit code", () => {
  assert.match(
    SCRIPT,
    /LogFile\s*=\s*\(Join-Path \$SourceData 'postgres\.log'\)/,
    "the source log must live inside the cluster directory so it is removed with it",
  );
  assert.match(
    SCRIPT,
    /LogFile\s*=\s*\(Join-Path \$RestoreData 'postgres\.log'\)/,
    "the restore log must live inside the cluster directory too",
  );
  assert.match(SCRIPT, /Invoke-ClusterCleanup/, "cleanup must go through the tested routine");
  assert.match(
    SCRIPT,
    /Get-Stage0Outcome -Passed \$passed -CleanupOk \$cleanup\.Ok/,
    "the exit decision must take the cleanup result",
  );
  assert.match(SCRIPT, /exit \$outcome\.ExitCode/, "the script must exit with the computed code");
  const unconditional = SCRIPT.split(/\r?\n/).some((line) => line.trim() === "exit 0");
  assert.equal(
    unconditional,
    false,
    "no unconditional exit 0 may remain anywhere in the rehearsal script",
  );
  assert.match(CLEANUP, /function Invoke-ClusterCleanup/, "the cleanup routine must exist");
  assert.match(CLEANUP, /function Get-Stage0Outcome/, "the outcome decision must exist");
  assert.match(
    CLEANUP,
    /if \(\$Passed -and \$CleanupOk\)/,
    "success must require both the run and the cleanup",
  );
});

/* ------------------------------------------- query result shape contract */

test("no psql result is indexed before its row count is known", () => {
  const psqlCalls = SCRIPT.split(/\r?\n/).filter((line) => line.includes("Invoke-Psql -Port"));
  assert.ok(psqlCalls.length >= 6, "the rehearsal still runs several queries");
  for (const line of psqlCalls) {
    assert.ok(
      line.includes("@(Invoke-Psql"),
      `every psql result must be wrapped in @(...) at the call site: ${line.trim()}`,
    );
  }
  for (const trap of ["$wide[0]", "$uni[0]", "$anon[0]", "$rls[0]"]) {
    assert.equal(SCRIPT.includes(trap), false, `no direct indexing of ${trap} may remain`);
  }
  assert.match(SCRIPT, /Get-SingleRow/, "single-row results go through the checked helper");
  assert.match(SCRIPT, /Get-MultiRow/, "multi-row results go through the checked helper");
  assert.match(
    SCRIPT,
    /Assert-LengthField -Value \$wide -Expected 20000/,
    "the 20,000 character value is checked by its full length field",
  );
  assert.match(
    SCRIPT,
    /Assert-ExactValue -Value \$anon -Expected 'false'/,
    "the anon privilege is checked as the complete string",
  );
  assert.match(SCRIPT, /Assert-RoundTripEqual/, "source and restored values are compared whole");
  assert.match(SCRIPT, /Assert-Md5/, "the unicode digest is validated as a full md5");
});

test("an expected failure is reported as expected, not as a crash", () => {
  assert.match(
    SCRIPT,
    /Wrong passphrase rejected \(expected\)/,
    "the wrong passphrase must be reported as the expected outcome",
  );
  assert.equal(
    /THIS-IS-NOT-THE-PASSPHRASE' \$Archive \| Out-Null/.test(SCRIPT),
    false,
    "the wrong passphrase output must not be discarded",
  );
  assert.match(SCRIPT, /Invoke-CapturedProcess/, "the expected failure is captured with its exit code");
  assert.match(
    SCRIPT,
    /if \(\$wrong\.ExitCode -eq 0\) \{ throw/,
    "a wrong passphrase that opens the archive must still fail the run",
  );
});

test("the verification helpers fail closed on a missing or ambiguous row", () => {
  assert.match(VERIFY, /function Get-SingleRow/, "the single-row helper must exist");
  assert.match(VERIFY, /function Get-MultiRow/, "the multi-row helper must exist");
  assert.match(VERIFY, /function Assert-RoundTripEqual/, "the round-trip comparison must exist");
  assert.match(VERIFY, /function Assert-LengthField/, "the length:md5 check must exist");
  assert.match(VERIFY, /function Assert-Md5/, "the md5 shape check must exist");
  assert.match(VERIFY, /function Assert-ExactValue/, "the exact value check must exist");
  assert.match(VERIFY, /function Invoke-CapturedProcess/, "the captured-process helper must exist");
  assert.match(VERIFY, /\$items\.Count -eq 0/, "no rows must be rejected");
  assert.match(VERIFY, /\$items\.Count -gt 1/, "duplicate rows must be rejected");
  assert.match(
    VERIFY,
    /\$parts\[0\] -ne \(\[string\]\$Expected\)/,
    "the length field is compared as a whole",
  );
  assert.match(VERIFY, /return , \$items/, "the multi-row helper must not unroll a single row");
});
