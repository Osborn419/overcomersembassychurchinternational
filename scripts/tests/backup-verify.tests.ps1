<#
.SYNOPSIS
Regression tests for scripts/backup-verify.ps1.

.DESCRIPTION
Runs under Windows PowerShell 5.1 with no PostgreSQL, no 7-Zip, no network and
no credentials. The helpers are exercised against the exact shape that broke the
owner's rehearsal: a single-row Query result arrives as a bare string.

Every assertion is recorded; the script exits 1 if any failed.
#>
$ErrorActionPreference = 'Stop'

$scriptsDir = Split-Path -Parent $PSScriptRoot
$library    = Join-Path $scriptsDir 'backup-verify.ps1'
$mainScript = Join-Path $scriptsDir 'backup-stage0-rehearsal.ps1'

if (-not (Test-Path -LiteralPath $library)) { throw "Missing $library" }
if (-not (Test-Path -LiteralPath $mainScript)) { throw "Missing $mainScript" }

. $library

$failures = New-Object System.Collections.ArrayList
$checks   = 0

function Assert-True {
    param([bool]$Condition, [string]$Message)
    $script:checks = $script:checks + 1
    if (-not $Condition) {
        [void]$script:failures.Add($Message)
        Write-Host "FAIL  $Message"
        Write-Output ("::error title=verify::$Message")
    }
    else { Write-Host "ok    $Message" }
}

function Assert-Throws {
    param([scriptblock]$Action, [string]$Contains, [string]$Message)
    $script:checks = $script:checks + 1
    $thrown = $null
    try { & $Action } catch { $thrown = $_.Exception.Message }
    if ($null -eq $thrown) {
        [void]$script:failures.Add($Message + ' (nothing was thrown)')
        Write-Host ("FAIL  {0} (nothing was thrown)" -f $Message)
        Write-Output ("::error title=verify::{0} (nothing was thrown)" -f $Message)
        return
    }
    if ($Contains -ne '' -and $thrown -notlike ('*' + $Contains + '*')) {
        [void]$script:failures.Add($Message + ' (said: ' + $thrown + ')')
        Write-Host ("FAIL  {0} (said: {1})" -f $Message, $thrown)
        Write-Output ("::error title=verify::{0} (said: {1})" -f $Message, $thrown)
        return
    }
    Write-Host "ok    $Message"
}

# Stands in for Invoke-Psql: a function returning an array, which PowerShell
# unrolls on the way out. This is the behaviour that broke Stage 0.
function Invoke-FakePsql {
    param([object]$Result)
    if ($null -eq $Result) { return @() }
    return @($Result)
}

function Get-Md5Hex {
    param([string]$Text)
    $md5 = [System.Security.Cryptography.MD5]::Create()
    try {
        $hash = $md5.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($Text))
    }
    finally {
        $md5.Dispose()
    }
    return (($hash | ForEach-Object { $_.ToString('x2') }) -join '')
}

$root = Join-Path ([System.IO.Path]::GetTempPath()) ('oeci-verify-' + [System.Guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Force -Path $root

try {
    # ------------------------------------------- 1. one row stays a full string
    $scalar = Invoke-FakePsql -Result '20000:abc'
    Assert-True ($scalar -is [string]) 'a one-row result reaches a bare variable as a string'
    Assert-True ($scalar[0] -eq '2') 'and indexing it directly would only see its first character'
    Assert-True ($scalar.Length -ne 4) 'which is not the whole value'

    $rows = @(Invoke-FakePsql -Result '20000:abc')
    Assert-True ($rows.Count -eq 1) '@(...) keeps a one-row result as one element'
    $value = Get-SingleRow -Rows $rows -What 'the probe value'
    Assert-True ($value -eq '20000:abc') 'Get-SingleRow returns the complete value, not its first character'

    # --------------------------------------------- 2. many rows stay an array
    $many = @(Invoke-FakePsql -Result @('a|1', 'b|2', 'c|3'))
    Assert-True ($many.Count -eq 3) 'a multi-row result keeps every row'
    $kept = Get-MultiRow -Rows $many -What 'the probe rows'
    Assert-True ($kept.Count -eq 3) 'Get-MultiRow returns them all'
    $single = Get-MultiRow -Rows @(Invoke-FakePsql -Result 'only|1') -What 'one probe row'
    Assert-True ($single.Count -eq 1) 'and returns a one-row result as an array, not a string'

    # --------------------------------- 3. 20,000 characters, by length and hash
    $message = (-join ('x' * 20000))
    Assert-True ($message.Length -eq 20000) 'the fixture string is 20,000 characters'
    $hash = Get-Md5Hex $message
    $wide = '20000:' + $hash
    $wideRows = @(Invoke-FakePsql -Result $wide)
    $checked = Assert-LengthField -Value (Get-SingleRow -Rows $wideRows -What 'the wide message') -Expected 20000 -What 'the restored wide message'
    Assert-True ($checked -eq $wide) 'the complete length:md5 value is accepted'
    Assert-True ($wide[0] -eq '2') 'a first-character check would have compared 2 with 20000'
    Assert-True (($wide -split ':')[0] -eq '20000') 'the length field is 20000'
    Assert-True (($wide -split ':')[1].Length -eq 32) 'the digest is a full 32 character md5'

    Assert-Throws { Assert-LengthField -Value ('19999:' + $hash) -Expected 20000 -What 'the restored wide message' } '19999' 'a length of 19,999 is rejected'
    Assert-Throws { Assert-LengthField -Value '20000' -Expected 20000 -What 'the restored wide message' } 'length:md5' 'a value without a digest is rejected'
    Assert-Throws { Assert-LengthField -Value ('20000:' + $hash.Substring(0, 8)) -Expected 20000 -What 'the restored wide message' } 'malformed md5' 'a truncated digest is rejected'

    # ------------------- 4. a changed hash is caught when the first character matches
    $base = 'Gr' + [char]0x00FC + 'sse aus Accra - ' + [char]0x2013 + ' ' + [char]0x65E5 + [char]0x672C + [char]0x8A9E
    $baseHash = Get-Md5Hex $base
    $changedHash = $null
    for ($i = 0; $i -lt 500; $i++) {
        $candidate = $base + [char](65 + ($i % 26))
        $candidateHash = Get-Md5Hex $candidate
        if ($candidateHash[0] -eq $baseHash[0] -and $candidateHash -ne $baseHash) {
            $changedHash = $candidateHash
            break
        }
    }
    Assert-True ($null -ne $changedHash) 'a different message with the same first hash character was found'
    Assert-True ($changedHash[0] -eq $baseHash[0]) 'the two hashes share their first character, so a first-character check would pass'
    Assert-True ($changedHash -ne $baseHash) 'yet the hashes differ'
    $same = Assert-RoundTripEqual -Source @(Invoke-FakePsql -Result $baseHash) -Restored @(Invoke-FakePsql -Result $baseHash) -What 'the non-ASCII message hash'
    Assert-True ($same -eq $baseHash) 'identical hashes compare equal'
    Assert-Throws { Assert-RoundTripEqual -Source @(Invoke-FakePsql -Result $baseHash) -Restored @(Invoke-FakePsql -Result $changedHash) -What 'the non-ASCII message hash' } 'did not survive' 'a changed hash is caught even though its first character matches'
    Assert-True ((Assert-Md5 -Value $baseHash -What 'the hash') -eq $baseHash) 'a full md5 is accepted'
    Assert-Throws { Assert-Md5 -Value $baseHash.Substring(0, 1) -What 'the hash' } 'not an md5' 'a single character is not accepted as a hash'

    # ------------------------------------- 5. missing and duplicate rows fail
    Assert-Throws { Get-SingleRow -Rows @() -What 'the fixture row' } 'no rows' 'a missing row fails closed'
    Assert-Throws { Get-SingleRow -Rows @(Invoke-FakePsql -Result @('a', 'b')) -What 'the fixture row' } '2 rows' 'a duplicate row fails closed'
    Assert-Throws { Get-MultiRow -Rows @() -What 'the fixture rows' } 'no rows' 'a missing set of rows fails closed'
    Assert-Throws { Assert-RoundTripEqual -Source @() -Restored @(Invoke-FakePsql -Result 'x') -What 'the value' } 'no rows' 'a round-trip comparison fails when the source row is missing'

    # ------------------------------------------ 6. anon false, compared in full
    $anon = Get-SingleRow -Rows @(Invoke-FakePsql -Result 'false') -What 'the anon privilege'
    Assert-True ($anon -eq 'false') 'the anon privilege result is the complete string false'
    Assert-True ($anon[0] -eq 'f') 'whose first character alone would prove nothing'
    Assert-True ((Assert-ExactValue -Value $anon -Expected 'false' -What 'the anon privilege') -eq 'false') 'the full false is accepted'
    Assert-Throws { Assert-ExactValue -Value 'true' -Expected 'false' -What 'the anon privilege' } "'true'" 'a true privilege is rejected'
    Assert-Throws { Assert-ExactValue -Value 'fals' -Expected 'false' -What 'the anon privilege' } "'fals'" 'a truncated value is rejected'
    Assert-Throws { Assert-ExactValue -Value 'False' -Expected 'false' -What 'the anon privilege' } "'False'" 'the comparison is exact, not case insensitive'

    # --------------------------- 7. an expected failure is captured, not hidden
    $denyStub = Join-Path $root 'sevenzip-deny.cmd'
    Set-Content -LiteralPath $denyStub -Encoding ASCII -Value @(
        '@echo off',
        'echo ERROR: Cannot open encrypted archive >&2',
        'exit /b 2'
    )
    $denied = Invoke-CapturedProcess -FilePath $denyStub -Arguments @('t', '-bd', '-pWRONG')
    Assert-True ($denied.ExitCode -eq 2) 'the exit code of a deliberately failing command is captured'
    Assert-True ($denied.Output -like '*Cannot open encrypted archive*') 'its output is captured too, so it can be reported as expected'
    Assert-True ($denied.StdErr -like '*Cannot open encrypted archive*') 'the error stream is kept separately'

    # --------------------------------- 8. the rehearsal script wires it together
    $main = Get-Content -LiteralPath $mainScript -Raw
    $psqlLines = @($main -split '\r?\n' | Where-Object { $_ -match 'Invoke-Psql -Port' })
    Assert-True ($psqlLines.Count -ge 6) 'the rehearsal still runs several queries'
    $unwrapped = @($psqlLines | Where-Object { $_.IndexOf('@(Invoke-Psql', [System.StringComparison]::Ordinal) -lt 0 })
    Assert-True ($unwrapped.Count -eq 0) 'every query result is wrapped in @(...) at the call site'
    foreach ($pattern in @('\$wide\[0\]', '\$uni\[0\]', '\$anon\[0\]', '\$rls\[0\]')) {
        Assert-True (-not ($main -match $pattern)) ('no direct indexing of ' + $pattern + ' remains')
    }
    Assert-True ($main -match 'Get-SingleRow') 'single-row results go through Get-SingleRow'
    Assert-True ($main -match 'Get-MultiRow') 'multi-row results go through Get-MultiRow'
    Assert-True ($main -match 'Assert-LengthField -Value \$wide -Expected 20000') 'the 20,000 character length is checked in full'
    Assert-True ($main -match 'Assert-ExactValue -Value \$anon -Expected ''false''') 'the anon privilege is checked in full'
    Assert-True ($main -match 'Assert-RoundTripEqual') 'the source and restored values are compared as a whole'
    Assert-True ($main -match 'Wrong passphrase rejected \(expected\)') 'the expected wrong-passphrase failure is reported as expected'
    Assert-True (-not ($main -match 'THIS-IS-NOT-THE-PASSPHRASE'' \$Archive \| Out-Null')) 'the wrong passphrase output is no longer discarded'
}
catch {
    $detail = $_.Exception.Message
    $where = ''
    if ($_.InvocationInfo) { $where = ' at line ' + $_.InvocationInfo.ScriptLineNumber + ': ' + $_.InvocationInfo.Line.Trim() }
    [void]$failures.Add('Unexpected error: ' + $detail + $where)
    Write-Host ('FAIL  unexpected error: ' + $detail + $where)
    Write-Output ('::error title=verify-fatal::' + $detail + $where)
}
finally {
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host ("Assertions: " + $checks + ", failures: " + $failures.Count)
if ($failures.Count -gt 0) {
    foreach ($failure in $failures) { Write-Host ('FAILED  ' + $failure) }
    exit 1
}
Write-Host 'All verification regression tests passed.'
exit 0
