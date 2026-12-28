<#
.SYNOPSIS
Isolated regression tests for scripts/backup-cluster-cleanup.ps1.

.DESCRIPTION
Runs under Windows PowerShell 5.1 with no PostgreSQL, no 7-Zip, no network and
no credentials. pg_ctl is replaced by two .cmd stubs, and a real TCP listener on
loopback stands in for a server that is still running, so both the "stop worked"
and the "stop failed" branches are exercised for real.

Every assertion is recorded; the script exits 1 if any failed.
#>
$ErrorActionPreference = 'Stop'

# This file lives in scripts\tests, so the parent is the scripts directory.
$scriptsDir = Split-Path -Parent $PSScriptRoot
$library    = Join-Path $scriptsDir 'backup-cluster-cleanup.ps1'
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
        # Also emitted as a GitHub annotation: the raw job log is not always
        # retrievable, but annotations are.
        Write-Output ("::error title=cleanup::$Message")
    }
    else { Write-Host "ok    $Message" }
}

$root = Join-Path ([System.IO.Path]::GetTempPath()) ('oeci-cleanup-' + [System.Guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Force -Path $root

# ---------------------------------------------------------------- the stubs
$runningStub = Join-Path $root 'pgctl-running.cmd'
$stuckStub   = Join-Path $root 'pgctl-stuck.cmd'
$flag        = Join-Path $root 'running.flag'

Set-Content -LiteralPath $runningStub -Encoding ASCII -Value @(
    '@echo off',
    'echo %* | findstr /C:"status" >nul',
    'if errorlevel 1 goto dostop',
    ('if exist "' + $flag + '" exit /b 3'),
    'exit /b 0',
    ':dostop',
    ('> "' + $flag + '" echo stopped'),
    'exit /b 0'
)

Set-Content -LiteralPath $stuckStub -Encoding ASCII -Value @(
    '@echo off',
    'echo %* | findstr /C:"status" >nul',
    'if errorlevel 1 goto dostop',
    'exit /b 0',
    ':dostop',
    'exit /b 1'
)

function New-FakeCluster {
    param([string]$Name)
    $dir = Join-Path $root $Name
    $null = New-Item -ItemType Directory -Force -Path $dir
    Set-Content -LiteralPath (Join-Path $dir 'PG_VERSION') -Encoding ASCII -Value '17'
    return $dir
}

try {
    # ------------------------------------------------- 1. port detection
    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 55556)
    $listener.Start()
    try {
        Assert-True (Test-PortListening -Port 55556) 'a listening port is detected'
        Assert-True (-not (Test-PortListening -Port 55557)) 'a free port is not reported as listening'
        Assert-True (Test-ClusterRunning -PgCtlPath $runningStub -DataDir (New-FakeCluster 'probe') -Port 55556) 'a listener alone counts as running'
    }
    finally {
        $listener.Stop()
    }

    # ------------------------------------------------- 2. successful stop
    if (Test-Path -LiteralPath $flag) { Remove-Item -LiteralPath $flag -Force }
    $dir = New-FakeCluster 'stopped'
    $removed = Remove-ScratchCluster -Name 'stopped' -PgCtlPath $runningStub -DataDir $dir -Port 55558 -WaitSeconds 5
    Assert-True ($removed -eq $true) 'a cluster that stops cleanly is reported removable'
    Assert-True (-not (Test-Path -LiteralPath $dir)) 'its directory is gone after a verified stop'

    # ------------------------------------------------- 3. idempotent
    $again = Remove-ScratchCluster -Name 'stopped' -PgCtlPath $runningStub -DataDir $dir -Port 55558 -WaitSeconds 1
    Assert-True ($again -eq $true) 'removing an already absent cluster is a no-op that returns true'
    Assert-True ($null -eq (Get-ChildItem -LiteralPath $root -Filter 'stopped' -ErrorAction SilentlyContinue)) 'nothing is recreated by the second call'

    # ------------------------------------------------- 4. failed stop keeps files
    $dir = New-FakeCluster 'stuck'
    $marker = Join-Path $dir 'PG_VERSION'
    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 55559)
    $listener.Start()
    $warnings = $null
    try {
        $removed = Stop-ScratchCluster -Name 'stuck' -PgCtlPath $stuckStub -DataDir $dir -Port 55559 -WaitSeconds 2 -WarningVariable warnings -WarningAction SilentlyContinue
    }
    finally {
        $listener.Stop()
    }
    $warningText = ($warnings | Out-String)
    Assert-True ($removed -eq $false) 'a cluster that will not stop is reported as not removable'
    Assert-True (Test-Path -LiteralPath $marker) 'its data directory is preserved'
    Assert-True ($warningText -match '55559') 'the warning names the port'
    Assert-True ($warningText.Contains($dir)) 'the warning names the directory'

    $kept = Remove-ScratchCluster -Name 'stuck' -PgCtlPath $stuckStub -DataDir $dir -Port 55559 -WaitSeconds 1 -WarningAction SilentlyContinue
    Assert-True ($kept -eq $false) 'Remove-ScratchCluster refuses to delete a possibly running cluster'
    Assert-True (Test-Path -LiteralPath $marker) 'the files are still there after the refusal'

    # ------------------------------------------------- 5. partial startup
    # A directory exists but no server ever started (initdb or pg_ctl start failed).
    $partial = New-FakeCluster 'partial'
    $leftover = Remove-ScratchCluster -Name 'partial' -PgCtlPath $runningStub -DataDir $partial -Port 55560 -WaitSeconds 1
    Assert-True ($leftover -eq $true) 'a partially initialised cluster with no server is cleaned up'
    Assert-True (-not (Test-Path -LiteralPath $partial)) 'its leftover directory is removed'

    # ------------------------------------------------- 6. work root handling
    $work = Join-Path $root 'work'
    $null = New-Item -ItemType Directory -Force -Path $work
    Set-Content -LiteralPath (Join-Path $work 'keep.txt') -Encoding ASCII -Value 'x'
    $emptyChecks = @()
    $keptWork = Remove-EmptyWorkRoot -WorkRoot $work -WarningVariable emptyChecks -WarningAction SilentlyContinue
    Assert-True ($keptWork -eq $false) 'a non-empty work root is not deleted'
    Assert-True (Test-Path -LiteralPath (Join-Path $work 'keep.txt')) 'its contents survive'
    Assert-True ((($emptyChecks | Out-String)) -match 'keep\.txt') 'the warning names what was preserved'

    Remove-Item -LiteralPath (Join-Path $work 'keep.txt') -Force
    Assert-True (Remove-EmptyWorkRoot -WorkRoot $work) 'an empty work root is removed'
    Assert-True (-not (Test-Path -LiteralPath $work)) 'and is gone from disk'
    Assert-True (Remove-EmptyWorkRoot -WorkRoot $work) 'removing it twice is still a success'

    # ------------------------------------------------- 7. the main script uses it
    $main = Get-Content -LiteralPath $mainScript -Raw
    Assert-True ($main -match '\. \$cleanupLibrary') 'the rehearsal script dot-sources the cleanup library'
    Assert-True ($main -match 'Registered BEFORE anything is created') 'the clusters are registered before startup'
    Assert-True ($main -match 'Invoke-ClusterCleanup -Clusters \$clusters') 'cleanup covers every registered cluster'
    Assert-True ($main -match 'Get-Stage0Outcome') 'the exit code comes from the tested decision'
    Assert-True (-not ($main -match 'Remove-Item -LiteralPath \$SourceData')) 'no blind delete of the source cluster remains'
    Assert-True (-not ($main -match 'Remove-Item -LiteralPath \$RestoreData')) 'no blind delete of the restore cluster remains'

    $lib = Get-Content -LiteralPath $library -Raw
    Assert-True ($lib -match '-m fast -w stop[\s\S]{0,200}\$LASTEXITCODE') 'the stop exit code is read immediately'
    Assert-True ($lib -match 'Test-ClusterRunning') 'the running check is used before deletion'

    # ------------------------------- 8. the default run leaves nothing behind
    $workRoot = Join-Path $root 'stage0'
    $srcDir = Join-Path $workRoot 'source'
    $rstDir = Join-Path $workRoot 'restore'
    $null = New-Item -ItemType Directory -Force -Path $srcDir
    $null = New-Item -ItemType Directory -Force -Path $rstDir
    Set-Content -LiteralPath (Join-Path $srcDir 'postgres.log') -Encoding ASCII -Value 'source log'
    Set-Content -LiteralPath (Join-Path $rstDir 'postgres.log') -Encoding ASCII -Value 'restore log'
    $arch = Join-Path $workRoot 'stage0-rehearsal.7z'
    Set-Content -LiteralPath $arch -Encoding ASCII -Value 'archive'
    Set-Content -LiteralPath ($arch + '.sha256') -Encoding ASCII -Value 'hash'

    $bothClusters = @(
        [pscustomobject]@{ Name = 'source';  DataDir = $srcDir; Port = 55561 },
        [pscustomobject]@{ Name = 'restore'; DataDir = $rstDir; Port = 55562 }
    )

    $cleanupWarnings = @()
    $result = Invoke-ClusterCleanup -Clusters $bothClusters -PgCtlPath $runningStub -WorkRoot $workRoot -Archive $arch -WarningAction SilentlyContinue -WarningVariable cleanupWarnings
    Assert-True ($result.Ok -eq $true) 'a normal cleanup reports success'
    if ($result.Ok -ne $true) {
        $flatWarnings = (($cleanupWarnings | Out-String) -replace '\r?\n', ' | ').Trim()
        $diagnostic = 'kept=' + ($result.Preserved -join ',') + ' ; warnings=' + $flatWarnings
        if ($Error.Count -gt 0) {
            $diagnostic = $diagnostic + ' ; lastError=' + (($Error[0] | Out-String) -replace '\r?\n', ' | ')
        }
        $direct = Remove-ScratchCluster -Name 'source' -PgCtlPath $runningStub -DataDir $srcDir -Port 55561 -WaitSeconds 2 -WarningAction SilentlyContinue -WarningVariable directWarnings
        $diagnostic = $diagnostic + ' ; directOk=' + $direct + ' ; directWarnings=' + ((($directWarnings | Out-String) -replace '\r?\n', ' | ').Trim())
        if ($diagnostic.Length -gt 5000) { $diagnostic = $diagnostic.Substring(0, 5000) }
        Write-Output ('::error title=cleanup detail::' + $diagnostic)
    }
    Assert-True (-not (Test-Path -LiteralPath $srcDir)) 'the source cluster directory is removed'
    Assert-True (-not (Test-Path -LiteralPath $rstDir)) 'the restore cluster directory is removed'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $srcDir 'postgres.log'))) 'the source log goes with its directory'
    Assert-True (-not (Test-Path -LiteralPath (Join-Path $rstDir 'postgres.log'))) 'the restore log goes with its directory'
    Assert-True (-not (Test-Path -LiteralPath $arch)) 'the rehearsal archive is removed'
    Assert-True (-not (Test-Path -LiteralPath ($arch + '.sha256'))) 'its checksum file is removed too'
    Assert-True (-not (Test-Path -LiteralPath $workRoot)) 'the work root itself is removed'

    # --------------------------- 9. the same default work root is usable again
    Assert-True (-not (Test-Path -LiteralPath $workRoot)) 'the leftover-directory preflight would pass on a second run'
    $second = Invoke-ClusterCleanup -Clusters $bothClusters -PgCtlPath $runningStub -WorkRoot $workRoot -Archive $arch
    Assert-True ($second.Ok -eq $true) 'a second cleanup of the same paths is still a success'

    # ----------------------- 10. a cluster that will not stop fails the whole run
    $workRoot2 = Join-Path $root 'stage0-stuck'
    $stuckDir = Join-Path $workRoot2 'restore'
    $null = New-Item -ItemType Directory -Force -Path $stuckDir
    Set-Content -LiteralPath (Join-Path $stuckDir 'postgres.log') -Encoding ASCII -Value 'still running'

    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 55563)
    $listener.Start()
    try {
        $stuckClusters = @([pscustomobject]@{ Name = 'restore'; DataDir = $stuckDir; Port = 55563 })
        $bad = Invoke-ClusterCleanup -Clusters $stuckClusters -PgCtlPath $stuckStub -WorkRoot $workRoot2 -Archive '' -WarningAction SilentlyContinue
    }
    finally {
        $listener.Stop()
    }

    Assert-True ($bad.Ok -eq $false) 'an unremovable cluster makes cleanup fail'
    Assert-True (Test-Path -LiteralPath $stuckDir) 'its directory is preserved'
    Assert-True (($bad.Preserved -contains $stuckDir)) 'the preserved directory is reported'

    $failedOutcome = Get-Stage0Outcome -Passed $true -CleanupOk $bad.Ok -FailureMessage '' -Preserved $bad.Preserved
    Assert-True ($failedOutcome.ExitCode -ne 0) 'a run whose cleanup failed cannot exit 0'
    Assert-True (-not (($failedOutcome.Lines -join ' ') -match 'STAGE 0 PASSED')) 'PASSED is never printed when cleanup failed'
    Assert-True (($failedOutcome.Lines -join ' ') -match 'cleanup incomplete') 'the reason names incomplete cleanup'
    Assert-True (($failedOutcome.Lines -join ' ').Contains($stuckDir)) 'the preserved directory is named in the reason'

    # ------------------- 11. cleanup never replaces an earlier failure reason
    $both = Get-Stage0Outcome -Passed $false -CleanupOk $false -FailureMessage 'pg_dump failed with exit code 1.' -Preserved @('C:\example\source')
    $bothText = $both.Lines -join ' '
    Assert-True ($bothText -match 'pg_dump failed with exit code 1') 'the original dump failure reason survives'
    Assert-True ($bothText -match 'cleanup incomplete') 'cleanup is reported as well'
    Assert-True ($both.ExitCode -ne 0) 'and the run still exits non-zero'

    $runOnly = Get-Stage0Outcome -Passed $false -CleanupOk $true -FailureMessage 'the restore failed.'
    Assert-True (($runOnly.Lines -join ' ') -match 'the restore failed') 'a run failure is reported when cleanup succeeded'
    Assert-True ($runOnly.ExitCode -ne 0) 'with a non-zero exit'

    $clean = Get-Stage0Outcome -Passed $true -CleanupOk $true
    Assert-True ($clean.ExitCode -eq 0) 'success requires both the run and the cleanup to pass'
    Assert-True (($clean.Lines -join ' ') -match 'STAGE 0 PASSED') 'and only then says PASSED'

    # --------------------------- 12. the main script wires the pieces together
    Assert-True ($main -match 'LogFile = \(Join-Path \$SourceData') 'the source log lives inside the source data directory'
    Assert-True ($main -match 'LogFile = \(Join-Path \$RestoreData') 'the restore log lives inside the restore data directory'
    Assert-True ($main -match 'Invoke-ClusterCleanup') 'cleanup goes through the tested routine'
    Assert-True ($main -match 'Get-Stage0Outcome') 'the exit code comes from the tested decision'
    Assert-True (-not ($main -match '(?m)^exit 0\s*$')) 'there is no unconditional exit 0 left in the main script'

    # ------------- 13. keeping the archive is deliberate, not a failed cleanup
    $workRoot3 = Join-Path $root 'stage0-keep'
    $keepDir = Join-Path $workRoot3 'source'
    $null = New-Item -ItemType Directory -Force -Path $keepDir
    $keepArchive = Join-Path $workRoot3 'stage0-rehearsal.7z'
    Set-Content -LiteralPath $keepArchive -Encoding ASCII -Value 'archive'
    $keepClusters = @([pscustomobject]@{ Name = 'source'; DataDir = $keepDir; Port = 55564 })

    $kept = Invoke-ClusterCleanup -Clusters $keepClusters -PgCtlPath $runningStub -WorkRoot $workRoot3 -Archive $keepArchive -KeepArchive
    Assert-True ($kept.Ok -eq $true) 'keeping the archive on request is still a successful cleanup'
    Assert-True (Test-Path -LiteralPath $keepArchive) 'the archive is kept when asked for'
    Assert-True (-not (Test-Path -LiteralPath $keepDir)) 'but the cluster directory is still removed'

    # The decrypted dump is removed even when the work root and the logs are kept.
    $plainWork = Join-Path $root 'plain-work'
    New-Item -ItemType Directory -Path $plainWork | Out-Null
    $plainDump = Join-Path $plainWork 'restore-dump.custom'
    [System.IO.File]::WriteAllBytes($plainDump, [byte[]](80, 71, 68, 77, 80))
    $plainLogs = Join-Path $plainWork 'tool-logs-test'
    New-Item -ItemType Directory -Path $plainLogs | Out-Null
    $plainResult = Invoke-ClusterCleanup -Clusters @() -PgCtlPath (Join-Path $root 'no-pg_ctl.exe') -WorkRoot $plainWork -ToolLogDir $plainLogs -PlaintextDump $plainDump -KeepToolLogs
    Assert-True (-not (Test-Path -LiteralPath $plainDump)) 'the decrypted dump is removed on a failed run'
    Assert-True (Test-Path -LiteralPath $plainLogs) 'the tool logs of a failed run are kept'
    Assert-True ($plainResult.Ok -eq $true) 'keeping the logs is not a cleanup failure'

}
catch {
    $detail = $_.Exception.Message
    $where = ''
    if ($_.InvocationInfo) { $where = ' at line ' + $_.InvocationInfo.ScriptLineNumber + ': ' + $_.InvocationInfo.Line.Trim() }
    [void]$failures.Add('Unexpected error: ' + $detail + $where)
    Write-Host ('FAIL  unexpected error: ' + $detail + $where)
    Write-Output ('::error title=cleanup-fatal::' + $detail + $where)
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
Write-Host 'All cleanup regression tests passed.'
exit 0
