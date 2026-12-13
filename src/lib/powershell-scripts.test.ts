/**
 * Windows PowerShell 5.1 compatibility of the operational scripts.
 *
 * These scripts are the only path to the production database, and they are the
 * only files in this repository that are executed by an interpreter we cannot
 * run in the test environment. That makes them easy to break silently: the
 * failure surfaces on the operator's Windows machine, at the worst moment.
 *
 * This file pins the properties that caused a real failure.
 *
 * THE BUG
 * -------
 * `complete-oeci-production.ps1` failed to parse under `powershell.exe` with
 * errors around lines 163, 268, 313 and 385. The script contained three em
 * dashes (U+2014). It was saved as UTF-8 **without a BOM**, and Windows
 * PowerShell 5.1 decodes a BOM-less file using the system ANSI code page. Under
 * cp1252 the three bytes `E2 80 94` become `â`, `€`, `”` - and `”` (U+201D) is a
 * quote character to PowerShell's tokenizer. On line 268 it sat inside a
 * double-quoted string, so the string terminated early, the rest of the line
 * became code, and the tokenizer desynchronised. The parser then reported
 * "missing closing '}'" against the `try` at line 163, and further errors at
 * 313 and 385 - three innocent lines downstream of one bad byte sequence.
 *
 * THE FIX (and why it is not just "replace the dash")
 * ---------------------------------------------------
 * Swapping one character would have left the file in the same fragile state:
 * UTF-8 without a BOM, waiting for the next em dash to break it again. The fix
 * removes the ambiguity at both levels:
 *
 *   1. The scripts are pure ASCII, so they decode identically under cp1252, as
 *      UTF-8, and under any other code page. There is no byte sequence left that
 *      can be mis-read as a quote.
 *   2. They carry a UTF-8 BOM, so Windows PowerShell 5.1 identifies the encoding
 *      explicitly instead of guessing, which protects any future non-ASCII edit.
 *
 * The tests below assert both, plus the safety properties that must survive any
 * future edit to these scripts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const SCRIPT_DIR = "scripts";
const SCRIPTS = readdirSync(SCRIPT_DIR)
  .filter((name) => name.endsWith(".ps1"))
  .sort();

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

/** Characters PowerShell's tokenizer treats as string delimiters. */
const SMART_QUOTES = ["\u2018", "\u2019", "\u201c", "\u201d"];

function readScript(name: string): { raw: Buffer; text: string; hasBom: boolean } {
  const raw = readFileSync(`${SCRIPT_DIR}/${name}`);
  const hasBom = raw.subarray(0, 3).equals(BOM);
  const body = hasBom ? raw.subarray(3) : raw;
  return { raw, text: body.toString("utf8"), hasBom };
}

/* ------------------------------------------------------------ the encoding */

test("every PowerShell script exists (guards against a silent rename)", () => {
  assert.ok(SCRIPTS.length >= 3, `expected the operational scripts, found ${SCRIPTS}`);
});

test("every PowerShell script is pure ASCII", () => {
  /*
   * The direct cause of the parse failure. An ASCII file cannot be mis-decoded,
   * whatever code page the host uses.
   */
  for (const name of SCRIPTS) {
    const { raw, hasBom } = readScript(name);
    const body = hasBom ? raw.subarray(3) : raw;
    const offenders: string[] = [];

    for (let i = 0; i < body.length; i += 1) {
      const byte = body[i];
      if (byte > 0x7f) {
        const line = body.subarray(0, i).toString("latin1").split("\n").length;
        offenders.push(`line ${line}: 0x${byte.toString(16)}`);
      }
    }

    assert.deepEqual(
      offenders.slice(0, 5),
      [],
      `${name} contains non-ASCII bytes, which Windows PowerShell 5.1 will decode ` +
        `with the ANSI code page; found ${offenders.length}`,
    );
  }
});

test("every PowerShell script carries a UTF-8 BOM", () => {
  /*
   * Belt and braces. Even with the scripts pure ASCII today, the BOM tells
   * Windows PowerShell 5.1 the encoding explicitly, so a future non-ASCII
   * character is decoded as UTF-8 rather than guessed at.
   */
  for (const name of SCRIPTS) {
    const { hasBom } = readScript(name);
    assert.ok(hasBom, `${name} must start with a UTF-8 BOM (EF BB BF)`);
  }
});

test("no script contains a character PowerShell treats as a quote", () => {
  /*
   * The specific trap: U+201D terminates a double-quoted string, and it is what
   * the cp1252 mis-decode of an em dash produces. Asserted separately from the
   * ASCII check so the failure message names the real hazard.
   */
  for (const name of SCRIPTS) {
    const { text } = readScript(name);
    for (const quote of SMART_QUOTES) {
      assert.ok(
        !text.includes(quote),
        `${name} contains U+${quote.codePointAt(0)!.toString(16).toUpperCase()}, ` +
          "which PowerShell treats as a string delimiter",
      );
    }
  }
});

test("no script writes a BOM-dependent file with -Encoding UTF8", () => {
  /*
   * `-Encoding UTF8` means "with BOM" in Windows PowerShell 5.1 and "without BOM"
   * in PowerShell 7. Any file the scripts generate must be byte-identical on
   * both, so generated content is written as ASCII.
   */
  for (const name of SCRIPTS) {
    const { text } = readScript(name);
    const bad = text
      .split("\n")
      .map((line, index) => ({ line, number: index + 1 }))
      .filter(({ line }) => /-Encoding\s+UTF8\b/i.test(line) && !/^\s*#/.test(line));
    assert.deepEqual(
      bad.map(({ number }) => number),
      [],
      `${name} uses '-Encoding UTF8', whose BOM behaviour differs between ` +
        "Windows PowerShell 5.1 and PowerShell 7",
    );
  }
});

/* --------------------------------------------------- safety properties */

test("the combined script defaults to read-only", () => {
  const { text } = readScript("complete-oeci-production.ps1");

  // Every switch defaults to off, so a bare invocation verifies and stops.
  for (const sw of ["DryRun", "Migrate", "CreateOwner"]) {
    assert.match(text, new RegExp(`\\[switch\\]\\$${sw}`), `${sw} must be a switch`);
  }
  assert.ok(
    !/\[switch\]\$(Migrate|CreateOwner)\s*=\s*\$true/.test(text),
    "no switch may default to on",
  );

  // The read-only branch returns before the confirmation gates.
  const readOnly = text.indexOf("Read-only run complete");
  const confirmGate = text.indexOf("8. confirmation");
  assert.ok(readOnly > 0 && confirmGate > readOnly, "read-only must short-circuit first");
});

test("migrations and owner creation keep separate confirmation phrases", () => {
  const { text } = readScript("complete-oeci-production.ps1");

  assert.match(text, /\$MigrationPhrase\s*=\s*'MIGRATE OECI PRODUCTION'/);
  assert.match(text, /\$OwnerPhrase\s*=\s*'CREATE OECI OWNER'/);

  // Different phrases, and each compared case-sensitively (-cne).
  assert.notEqual(
    text.match(/\$MigrationPhrase\s*=\s*'([^']*)'/)![1],
    text.match(/\$OwnerPhrase\s*=\s*'([^']*)'/)![1],
  );
  assert.match(text, /\$typed\s+-cne\s+\$MigrationPhrase/);
  assert.match(text, /\$typedOwner\s+-cne\s+\$OwnerPhrase/);
});

test("TLS verification cannot be bypassed by the scripts", () => {
  const { text } = readScript("complete-oeci-production.ps1");

  assert.match(text, /\$env:DB_SSL_CA\s*=\s*\$caPem/, "the CA must be passed to the driver");
  assert.match(text, /Remove-Item Env:\\DB_SSL_NO_VERIFY/, "a bypass variable must be cleared");
  assert.match(text, /sslrootcert/, "ssl parameters in the URL must be rejected");
  assert.ok(
    !/DB_SSL_NO_VERIFY\s*=\s*'?(true|1)'?/i.test(text),
    "the script must never set the verification bypass",
  );
});

test("the project identity check runs before anything is written", () => {
  const { text } = readScript("complete-oeci-production.ps1");

  const identity = text.indexOf("verify-connection-identity.ts");
  const migrate = text.indexOf("npm.cmd run db:migrate");
  assert.ok(identity > 0, "the identity probe must be invoked");
  assert.ok(identity < migrate, "identity must be verified before migrating");

  // The expected project ref is a parameter, so a wrong target is not assumed.
  assert.match(text, /\[string\]\$ExpectedProjectRef\s*=/);
});

test("credentials and certificate contents are never written to output", () => {
  const { text } = readScript("complete-oeci-production.ps1");

  // The plaintext password may not appear in any output or logging call.
  const outputLines = text
    .split("\n")
    .filter((line) => /Write-(Host|Info|Ok|Warn|Fail)/.test(line));
  for (const line of outputLines) {
    assert.ok(
      !/\$plainPassword/.test(line),
      `a logging call references the password: ${line.trim()}`,
    );
    assert.ok(
      !/\$caPem|\$env:DB_SSL_CA/.test(line),
      `a logging call references certificate material: ${line.trim()}`,
    );
  }

  // Only a masked form of the user is printed.
  assert.match(text, /\$\{?\w+\}?`:\*\*\*|\*\*\*/, "the user must be masked in output");
});

test("environment variables are restored and secrets wiped in finally", () => {
  const { text } = readScript("complete-oeci-production.ps1");

  const finallyBlock = text.slice(text.lastIndexOf("finally {"));
  assert.match(finallyBlock, /SetEnvironmentVariable\(\$name, \$saved\[\$name\]/, "env must be restored");
  assert.match(finallyBlock, /ZeroFreeBSTR/, "the secure-string buffer must be freed");
  assert.match(finallyBlock, /Remove-Variable caPem, encodedPass, encodedUser/);
});

test("no script uses a variable name that collides with a scope qualifier", () => {
  /*
   * The second real defect, found by the Windows PowerShell 5.1 workflow rather
   * than by reading the code:
   *
   *     Write-Host "    host     : $DbHost:$DbPort"
   *
   * PowerShell parses `$DbHost:` as a scope-qualified variable reference, the
   * way `$env:PATH` is one. Because `:` is followed by `$` - not a name
   * character - the parser rejects the whole file:
   *
   *     Variable reference is not valid. ':' was not followed by a valid
   *     variable name character. Consider using ${} to delimit the name.
   *
   * This is not version-specific; the file could never be parsed by any
   * PowerShell. The safe forms are `${DbHost}:${DbPort}` or a backtick escape,
   * and the parser's own advice - `${}` - is what the scripts now use.
   */
  const SCOPES = new Set([
    "env", "global", "script", "local", "private", "using",
    "variable", "function", "alias", "cert", "wsman",
  ]);
  // `$name:` where the colon is NOT followed by a name character.
  const pattern = /\$([A-Za-z_][A-Za-z0-9_]*):(?![A-Za-z0-9_])/g;

  for (const name of SCRIPTS) {
    const { text } = readScript(name);
    const offenders: string[] = [];

    text.split("\n").forEach((line, index) => {
      for (const match of line.matchAll(pattern)) {
        if (SCOPES.has(match[1].toLowerCase())) continue;
        offenders.push(`line ${index + 1}: ${match[0]} in ${line.trim().slice(0, 60)}`);
      }
    });

    assert.deepEqual(
      offenders,
      [],
      `${name} has a variable reference that collides with a scope qualifier`,
    );
  }
});

/* --------------------------------------------- -DryRun is an absolute stop */

test("-DryRun neutralises every other switch before the mode banner", () => {
  /*
   * A safety switch that another switch can override is not a safety switch.
   * `-DryRun -Migrate -CreateOwner` must still be read-only, so the flags are
   * forced off before anything reads them.
   */
  const { text } = readScript("complete-oeci-production.ps1");

  const guardAt = text.indexOf("if ($DryRun) {");
  assert.ok(guardAt > 0, "the dry-run guard must exist");

  const guard = text.slice(guardAt, text.indexOf("\n}\n", guardAt));
  assert.match(guard, /\$Migrate\s*=\s*\$false/, "the guard must clear -Migrate");
  assert.match(guard, /\$CreateOwner\s*=\s*\$false/, "the guard must clear -CreateOwner");

  // It must run before the banner, or the operator is told the wrong mode.
  const bannerAt = text.indexOf("$modes = @()");
  assert.ok(bannerAt > guardAt, "the guard must precede the mode banner");
});

test("the dry-run condition does not depend on which switches were passed", () => {
  const { text } = readScript("complete-oeci-production.ps1");

  // A single, unconditional `if ($DryRun)`. Anything that makes the guard
  // conditional - `-not $DryRun`, or `$DryRun -and -not $Migrate` - reopens the
  // hole this test exists to close.
  assert.ok(!/-not\s+\$DryRun/.test(text), "nothing may negate -DryRun");
  assert.ok(
    !/\$DryRun\s+-and\s+-not\s+\$(Migrate|CreateOwner)/.test(text),
    "the guard must not be bypassable by another switch",
  );

  const guards = text.match(/if \(\$DryRun\)/g) ?? [];
  assert.equal(guards.length >= 1, true);
});

test("every write phase sits after the dry-run stop", () => {
  /*
   * The structural guarantee for all four combinations: -DryRun alone, with
   * -Migrate, with -CreateOwner, and with both.
   */
  const { text } = readScript("complete-oeci-production.ps1");

  const stopAt = text.indexOf("if ($DryRun -or");
  assert.ok(stopAt > 0, "the write barrier must also test -DryRun directly");

  for (const sink of ["& npm.cmd run db:migrate", "& npm.cmd run owner:create"]) {
    const at = text.indexOf(sink);
    assert.ok(at > stopAt, `${sink} must come after the dry-run stop`);
  }
});

/* ------------------------------ -CreateOwner refuses an unmigrated schema */

test("-CreateOwner refuses to run before the schema is migrated", () => {
  const { text } = readScript("complete-oeci-production.ps1");

  const probeAt = text.indexOf("$schemaProbe");
  assert.ok(probeAt > 0, "a schema probe must run before owner creation");

  const ownerAt = text.indexOf("& npm.cmd run owner:create");
  assert.ok(ownerAt > probeAt, "the schema check must precede owner:create");

  // The gate must use the real migration record, not a weaker heuristic.
  const probe = text.slice(probeAt, ownerAt);
  assert.match(probe, /migrationStatus\(\)/, "the probe must call migrationStatus()");
  assert.match(probe, /filter\(\(s\) => !s\.applied\)/, "it must look for unapplied migrations");

  // A non-zero probe result must abort with a refusal, before the prompt.
  const refusalAt = probe.indexOf("$schemaExit -ne 0");
  assert.ok(refusalAt > 0, "a failing probe must be handled");
  const refusal = probe.slice(refusalAt, refusalAt + 260);
  assert.match(refusal, /exit 2/, "a failing probe must exit non-zero");
  assert.match(refusal, /no owner account was created/i);

  // And it must run before the confirmation phrase is even requested, so the
  // operator is never asked to approve something that cannot work.
  const promptAt = text.indexOf('Read-Host "Type exactly: $OwnerPhrase"');
  assert.ok(promptAt > 0 && probeAt < promptAt, "schema is checked before the phrase prompt");
});

test("the schema probe is written as ASCII and always cleaned up", () => {
  const { text } = readScript("complete-oeci-production.ps1");
  const probeAt = text.indexOf("$schemaProbe");
  const block = text.slice(probeAt, probeAt + 1400);

  assert.match(block, /-Encoding ASCII/, "the probe must not write a BOM");
  assert.match(block, /Remove-Item -LiteralPath \$schemaProbePath/, "the probe must be deleted");
});
