<#
.SYNOPSIS
Regression tests for scripts/backup-stage0-rehearsal.ps1: the restore path and the
interrupted-run cleanup that must follow it.

.DESCRIPTION
Windows PowerShell 5.1 rejects a stdin pipe that .NET creates for pg_restore, and puts
three bytes in front of the PGDMP signature when .NET streams pg_dump into 7-Zip. The
hazard is the interpreter, so no mock can reproduce it here: these tests pin the contract
that replaced it (a shell pipeline for the dump, a file for the restore) against the script
text, and then exercise the cleanup rules for real on a run that was interrupted after the
dump had been decrypted.

No PostgreSQL, no 7-Zip, no network, no credentials, no production data. Every assertion is
recorded; the script exits 1 if any failed.

.EXAMPLE
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\tests\backup-stage0-rehearsal.tests.ps1
#>
$ErrorActionPreference = 'Stop'

# This file lives in scripts\tests, so the parent is the scripts directory.
$scriptsDir = Split-Path -Parent $PSScriptRoot
$mainScript = Join-Path $scriptsDir 'backup-stage0-rehearsal.ps1'
$prodScript = Join-Path $scriptsDir 'backup-production.ps1'
$verifyLib  = Join-Path $scriptsDir 'backup-verify.ps1'
$cleanLib   = Join-Path $scriptsDir 'backup-cluster-cleanup.ps1'

foreach ($needed in @($mainScript, $prodScript, $verifyLib, $cleanLib)) {
    if (-not (Test-Path -LiteralPath $needed)) { throw "Missing $needed" }
}

. $verifyLib
. $cleanLib

$failures = New-Object System.Collections.ArrayList
$checks   = 0

function Assert-True {
    param([bool]$Condition, [string]$Message)
    $script:checks = $script:checks + 1
    if (-not $Condition) {
        [void]$script:failures.Add($Message)
        Write-Host "FAIL  $Message"
        Write-Output ("::error title=stage0::$Message")
    }
    else { Write-Host "ok    $Message" }
}

function Assert-Contains {
    param([string]$Haystack, [string]$Needle, [string]$Message)
    Assert-True $Haystack.Contains($Needle) ($Message + ' [missing: ' + $needle + ']')
}

function Assert-Absent {
    param([string]$Haystack, [string]$Needle, [string]$Message)
    Assert-True (-not $Haystack.Contains($Needle)) ($Message + ' [present: ' + $needle + ']')
}

# The two pipes this suite exists to forbid. They are gone from the whole script, not just
# from the restore block, because a leftover in the dump block corrupts the archive just as
# reliably and shows up much later.
$text = Get-Content -LiteralPath $mainScript -Raw
$prod = Get-Content -LiteralPath $prodScript -Raw

Write-Host ''
Write-Host '1. No .NET process pipe survives in the rehearsal script'
Assert-Absent $text 'System.Diagnostics.Process' 'no manually started native process remains'
Assert-Absent $text 'RedirectStandardInput'      'no stdin redirection into pg_restore remains'
Assert-Absent $text 'RedirectStandardOutput'     'no stdout capture from pg_dump remains'
Assert-Absent $text 'BaseStream'                 'no .NET stream copy remains'

Write-Host ''
Write-Host '2. The dump is one shell pipeline, and a failed pg_dump cannot pass'
Assert-Contains $text 'Invoke-ShellLineToLog -CommandLine $dumpLine' 'pg_dump and 7-Zip run through the shell'
Assert-Contains $text '|| echo failed>'                              'a failing pg_dump writes a flag file'
Assert-Contains $text 'Test-Path -LiteralPath $dumpFlag'             'the flag file is read back before the archive is trusted'
Assert-Contains $text '-sioeci.dump'                                 'the encrypted member keeps the name oeci.dump'
Assert-Contains $text '-mhe=on'                                      '7-Zip encrypts the headers as well as the data'
Assert-Contains $text '.INCOMPLETE'                                 'a partial archive is renamed instead of being reported'

Write-Host ''
Write-Host '3. The restore reads a file, and the plaintext is protected and removed'
Assert-Contains $text 'Invoke-ShellLineToLog -CommandLine $restoreLine' 'pg_restore is given a file, not stdin'
Assert-Contains $text '--exit-on-error'                                  'a partial restore fails the rehearsal'
Assert-Contains $text '(ConvertTo-ToolArgument -Value $plainDump)'       'the dump path is quoted for the shell'
Assert-Contains $text 'Set-OwnerOnlyFile -Path $plainDump'               'the dump file is created owner-only'
Assert-Contains $text "'PGDMP'"                                          'the decrypted data is checked for the custom-format signature'
Assert-Contains $text 'x -so -y -bd -bso0'                               '7-Zip writes the dump without a progress banner on stdout'

$ownerOnlyIndex   = $text.IndexOf('Set-OwnerOnlyFile -Path $plainDump')
$decryptLineIndex = $text.IndexOf('x -so -y -bd -bso0')
Assert-True ($ownerOnlyIndex -ge 0 -and $decryptLineIndex -gt $ownerOnlyIndex) 'the owner-only file exists before any plaintext is written'

$removals = ([regex]::Matches($text, 'Remove-Item -LiteralPath \$plainDump')).Count
Assert-True ($removals -ge 3) ('the decrypted dump is deleted on every path (found ' + $removals + ' removals, want at least 3)')

Assert-Contains $text '-PlaintextDump $plainDump' 'cleanup is handed the dump path for the paths that never reach the delete'
Assert-Contains $text '-ToolLogDir $LogDir'       'cleanup is handed the tool-log directory'
Assert-Contains $text '$keepLogs = -not $passed'  'a failed run keeps its evidence, a clean run removes it'
Assert-Contains $text '.git'                      'the rehearsal refuses a work folder inside a git repository'

Write-Host ''
Write-Host '4. The throwaway clusters are created the way initdb requires'
# CI found this one: when the data directory already exists, initdb only tries to *fix* its
# permissions, and on a volume whose ACLs the account cannot rewrite - the GitHub Windows
# runner's temp drive - that fails with "could not change permissions of directory".
$clusterFn = ''
$fnStart = $text.IndexOf('function Start-ScratchCluster')
if ($fnStart -ge 0) {
    $fnEnd = $text.IndexOf("`n}", $fnStart)
    if ($fnEnd -gt $fnStart) { $clusterFn = $text.Substring($fnStart, $fnEnd - $fnStart) }
}
Assert-True ($clusterFn.Length -gt 0) 'the rehearsal still builds its clusters in one function'
Assert-Absent $clusterFn 'New-Item -ItemType Directory -Force -Path $Cluster.DataDir' 'initdb is handed a directory it creates itself'
Assert-Contains $clusterFn 'Invoke-ToolToLog -FilePath $InitDb' 'initdb runs bounded, with its output in a file'
Assert-Contains $clusterFn 'Invoke-ToolToLog -FilePath $PgCtl' 'pg_ctl runs bounded, so PowerShell cannot wait on the server'
Assert-Contains $clusterFn '$LogDir' 'the cluster logs live where cleanup will find them'
Assert-Contains $clusterFn 'listen_addresses=' 'each cluster is bound to the loopback interface'
Assert-Contains $clusterFn "'-A', 'trust'" 'the throwaway clusters need no password of any kind'
# A log directory outside $LogDir would leave the work root non-empty, and a successful
# rehearsal would then be reported as a cleanup failure.
Assert-True ($text.IndexOf("-ToolLogDir `$LogDir") -gt 0) 'cleanup is told which directory holds those logs'

Write-Host ''
Write-Host '5. One shared implementation of the owner-only rule'
Assert-True ((Get-Content -LiteralPath $verifyLib -Raw).Contains('function Set-OwnerOnlyFile')) 'the verification library defines Set-OwnerOnlyFile'
Assert-True (-not ($prod.Contains('function Set-OwnerOnlyFile'))) 'the production script does not carry a second copy'
Assert-True ($prod.Contains('backup-verify.ps1')) 'the production script dot-sources the verification library'

Write-Host ''
Write-Host '6. An interrupted run still removes the plaintext dump'
$root = Join-Path ([System.IO.Path]::GetTempPath()) ('oeci-stage0-test-' + [System.Guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Force -Path $root

try {
    $work    = Join-Path $root 'work'
    $logs    = Join-Path $work 'tool-logs'
    $plain   = Join-Path $work 'restore-dump.custom'
    $archive = Join-Path $work 'stage0-rehearsal.7z'
    $null = New-Item -ItemType Directory -Force -Path $logs
    # Stands in for the decrypted dump of a run that was interrupted between the
    # decryption and the delete.
    Set-Content -LiteralPath $plain -Encoding ASCII -Value 'PGDMP synthetic dump bytes'
    Set-Content -LiteralPath (Join-Path $logs 'restore-pg_restore.log') -Encoding ASCII -Value 'pg_restore did not finish'
    Set-Content -LiteralPath $archive -Encoding ASCII -Value 'synthetic archive'
    Set-Content -LiteralPath ($archive + '.sha256') -Encoding ASCII -Value '0  stage0-rehearsal.7z'
    $dummyPgCtl = Join-Path $root 'pg_ctl-not-used'

    # The failed-run shape: the tool logs are evidence, so they stay, but the plaintext
    # must not. Keeping them is not allowed to be scored as a cleanup failure.
    $failedRun = Invoke-ClusterCleanup -Clusters @() -PgCtlPath $dummyPgCtl -WorkRoot $work -Archive $archive -ToolLogDir $logs -PlaintextDump $plain -KeepToolLogs:$true
    Assert-True (-not (Test-Path -LiteralPath $plain)) 'the decrypted dump of an interrupted run is removed'
    Assert-True ($failedRun.Ok -eq $true) 'keeping the tool logs is not reported as a cleanup failure'
    Assert-True (Test-Path -LiteralPath $logs) 'the tool logs of a failed run survive for diagnosis'

    # The clean-run shape: nothing is asked to be kept, so the work folder ends up gone.
    $null = Set-Content -LiteralPath $plain -Encoding ASCII -Value 'PGDMP synthetic dump bytes'
    $cleanRun = Invoke-ClusterCleanup -Clusters @() -PgCtlPath $dummyPgCtl -WorkRoot $work -Archive $archive -ToolLogDir $logs -PlaintextDump $plain
    Assert-True (-not (Test-Path -LiteralPath $plain)) 'a clean run removes the decrypted dump too'
    Assert-True (-not (Test-Path -LiteralPath $logs)) 'a clean run removes the tool logs'
    Assert-True ($cleanRun.Ok -eq $true) 'a clean run reports a clean cleanup'

    # A dump that cannot be removed must fail the cleanup rather than be ignored.
    if ($env:OS -eq 'Windows_NT') {
        $locked = Join-Path $root 'work2'
        $lockedLogs = Join-Path $locked 'tool-logs'
        $lockedDump = Join-Path $locked 'restore-dump.custom'
        $null = New-Item -ItemType Directory -Force -Path $lockedLogs
        $handle = [System.IO.File]::Open($lockedDump, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
        try {
            $stuckRun = Invoke-ClusterCleanup -Clusters @() -PgCtlPath $dummyPgCtl -WorkRoot $locked -PlaintextDump $lockedDump
            Assert-True ($stuckRun.Ok -eq $false) 'an undeletable plaintext dump fails the cleanup instead of passing it'
        }
        finally { $handle.Dispose() }
    }
    else {
        Write-Host 'skip  the undeletable-file case needs a Windows file lock'
    }

    Write-Host ''
    Write-Host '7. The exit decision never lets cleanup hide the real failure'
    $okRun = Get-Stage0Outcome -Passed $true -CleanupOk $true -FailureMessage ''
    Assert-True ($okRun.ExitCode -eq 0) 'a passed run with a clean cleanup exits 0'

    $dirtyCleanup = Get-Stage0Outcome -Passed $true -CleanupOk $false -FailureMessage '' -Preserved @('C:\oeci-stage0')
    Assert-True ($dirtyCleanup.ExitCode -eq 1) 'a passed run with an incomplete cleanup does not exit 0'

    $failed = Get-Stage0Outcome -Passed $false -CleanupOk $false -FailureMessage 'The restore failed (pg_restore exit 1).' -Preserved @('C:\oeci-stage0')
    Assert-True ($failed.ExitCode -eq 1) 'a failed run exits 1'
    Assert-True (@($failed.Lines | Where-Object { $_ -like 'STAGE 0 FAILED: The restore failed*' }).Count -eq 1) 'the reason for the failure is still reported when cleanup also failed'
}
finally {
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host ('Assertions: ' + $checks + ', failures: ' + $failures.Count)
if ($failures.Count -gt 0) {
    foreach ($failure in $failures) { Write-Host ('FAILED  ' + $failure) }
    exit 1
}
Write-Host 'All Stage 0 rehearsal regression tests passed.'
exit 0
