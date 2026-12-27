<#
.SYNOPSIS
Stopping, verifying and removing the throwaway PostgreSQL clusters used by the
Stage 0 rehearsal (scripts/backup-stage0-rehearsal.ps1).

.DESCRIPTION
Deleting a data directory while its server is still running corrupts state and
leaves a process nobody can find later. The rule here is therefore blunt: a
directory is removed only after the server is proven stopped, twice - by
pg_ctl status and by an independent check for a listener on the cluster's port.

Every native call is followed immediately by an exit-code check, because
$ErrorActionPreference = 'Stop' does not act on native exit codes in Windows
PowerShell 5.1. Nothing here throws: a cleanup failure must not replace the
reason the run failed, and must not stop the rest of the cleanup.
#>

function Test-PortListening {
    <# True when anything is listening on the local port. Fails closed. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][int]$Port)

    try {
        $properties = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties()
        foreach ($endpoint in $properties.GetActiveTcpListeners()) {
            if ($endpoint.Port -eq $Port) { return $true }
        }
        return $false
    }
    catch {
        # If the check itself fails, assume the worst and keep the files.
        return $true
    }
}

function Test-ClusterRunning {
    <#
      True when pg_ctl reports the cluster running, or when anything is
      listening on its port. The port check is what catches the case where
      pg_ctl cannot see the postmaster but a server is still there.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$PgCtlPath,
        [Parameter(Mandatory)][string]$DataDir,
        [Parameter(Mandatory)][int]$Port
    )

    $statusRunning = $false
    if (Test-Path -LiteralPath $DataDir) {
        try {
            & $PgCtlPath -D $DataDir status 2>&1 | Out-Null
            $statusCode = $LASTEXITCODE
            if ($statusCode -eq 0) { $statusRunning = $true }
        }
        catch {
            # A stub or a missing binary: fall through to the port check.
            $statusRunning = $true
        }
    }

    return ($statusRunning -or (Test-PortListening -Port $Port))
}

function Stop-ScratchCluster {
    <#
      Stops one cluster and returns $true only when it is safe to delete the
      data directory. On any doubt it returns $false, keeps the files and warns
      with the cluster name, port and directory.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)][string]$PgCtlPath,
        [Parameter(Mandatory)][string]$DataDir,
        [Parameter(Mandatory)][int]$Port,
        [int]$WaitSeconds = 30
    )

    if (-not (Test-Path -LiteralPath $DataDir)) { return $true }

    if (-not (Test-ClusterRunning -PgCtlPath $PgCtlPath -DataDir $DataDir -Port $Port)) {
        return $true
    }

    $stopCode = -1
    $stopError = ''
    try {
        & $PgCtlPath -D $DataDir -m fast -w stop 2>&1 | Out-Null
        $stopCode = $LASTEXITCODE
    }
    catch {
        $stopCode = -1
        $stopError = ' (' + $_.Exception.Message + ')'
    }

    # pg_ctl can return non-zero for a stop that is merely slow, so the exit
    # code alone proves nothing. Wait for the evidence instead.
    $deadline = (Get-Date).AddSeconds($WaitSeconds)
    while ((Get-Date) -lt $deadline) {
        if (-not (Test-ClusterRunning -PgCtlPath $PgCtlPath -DataDir $DataDir -Port $Port)) {
            return $true
        }
        Start-Sleep -Milliseconds 500
    }

    Write-Warning ("Cluster '{0}' on port {1} may still be running (pg_ctl stop exit code {2}{4}). Keeping {3}. Stop it by hand with: pg_ctl -D ""{3}"" -m fast stop" -f $Name, $Port, $stopCode, $DataDir, $stopError)
    return $false
}

function Remove-ScratchCluster {
    <#
      Stop, verify, then delete. Idempotent: a directory that is already gone
      returns $true. Files are never removed unless the cluster is proven
      stopped.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)][string]$PgCtlPath,
        [Parameter(Mandatory)][string]$DataDir,
        [Parameter(Mandatory)][int]$Port,
        [int]$WaitSeconds = 30
    )

    $safe = Stop-ScratchCluster -Name $Name -PgCtlPath $PgCtlPath -DataDir $DataDir -Port $Port -WaitSeconds $WaitSeconds
    if (-not $safe) { return $false }

    if (-not (Test-Path -LiteralPath $DataDir)) { return $true }

    try {
        Remove-Item -LiteralPath $DataDir -Recurse -Force -ErrorAction Stop
    }
    catch {
        Write-Warning ("Could not remove " + $DataDir + " for cluster '" + $Name + "'. It is not running; delete it by hand.")
        return $false
    }

    return (-not (Test-Path -LiteralPath $DataDir))
}

function Remove-EmptyWorkRoot {
    <#
      Removes the work directory only when it is empty. A preserved cluster
      directory therefore keeps its parent, and nothing inside it is touched.
    #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$WorkRoot)

    if (-not (Test-Path -LiteralPath $WorkRoot)) { return $true }

    $remaining = @(Get-ChildItem -LiteralPath $WorkRoot -Force)
    if ($remaining.Count -gt 0) {
        $names = ($remaining | ForEach-Object { $_.Name }) -join ', '
        Write-Warning ("Keeping " + $WorkRoot + ": it still contains " + $names + ". Nothing inside it was deleted.")
        return $false
    }

    try {
        Remove-Item -LiteralPath $WorkRoot -Force -ErrorAction Stop
        return $true
    }
    catch {
        Write-Warning ("Could not remove the empty directory " + $WorkRoot + ".")
        return $false
    }
}

function Invoke-ClusterCleanup {
    <#
      Cleans up everything a run created, and reports whether it succeeded.
      Returns Ok = $true only when every cluster was proven stopped and removed
      and the work root is gone (unless -KeepWork / -KeepArchive asked for it to
      be kept). Preserved lists every directory that was deliberately left
      behind. Nothing here throws, so it cannot replace the reason a run failed.
    #>
    [CmdletBinding()]
    param(
        [object[]]$Clusters = @(),
        [Parameter(Mandatory)][string]$PgCtlPath,
        [Parameter(Mandatory)][string]$WorkRoot,
        [string]$Archive = '',
        [string]$ToolLogDir = '',
        [switch]$KeepArchive,
        [switch]$KeepWork,
        # Set after a failed run: the tool logs stay in the work root, which is then kept
        # on purpose. That is evidence, not a cleanup failure.
        [switch]$KeepToolLogs,
        # The decrypted dump written by the drill's restore. It is removed on every path,
        # even when the work root is kept, and a failure to remove it fails cleanup.
        [string]$PlaintextDump = ''
    )

    $ok = $true
    $preserved = New-Object System.Collections.ArrayList

    foreach ($cluster in $Clusters) {
        $removed = $false
        try {
            $removed = Remove-ScratchCluster -Name $cluster.Name -PgCtlPath $PgCtlPath -DataDir $cluster.DataDir -Port $cluster.Port
        }
        catch {
            Write-Warning ('Cleaning up the ' + $cluster.Name + ' cluster failed: ' + $_.Exception.Message)
            $removed = $false
        }
        if (-not $removed) {
            $ok = $false
            if (-not $preserved.Contains($cluster.DataDir)) { [void]$preserved.Add($cluster.DataDir) }
        }
    }

    if (-not $KeepArchive -and $Archive -ne '' -and (Test-Path -LiteralPath $Archive)) {
        try {
            Remove-Item -LiteralPath $Archive -Force -ErrorAction Stop
            if (Test-Path -LiteralPath ($Archive + '.sha256')) {
                Remove-Item -LiteralPath ($Archive + '.sha256') -Force -ErrorAction Stop
            }
        }
        catch {
            Write-Warning ('Could not remove the rehearsal archive ' + $Archive + ': ' + $_.Exception.Message)
            $ok = $false
        }
    }

    # The per-run tool logs are removed only when every cluster was proven stopped and
    # removed. A failed run keeps them, because they are the evidence of what happened.
    if ($PlaintextDump -ne '' -and (Test-Path -LiteralPath $PlaintextDump)) {
        try {
            Remove-Item -LiteralPath $PlaintextDump -Force -ErrorAction Stop
        }
        catch {
            Write-Warning ('Could not remove the decrypted dump ' + $PlaintextDump + ': ' + $_.Exception.Message + '. Delete it by hand.')
            $ok = $false
            if (-not $preserved.Contains($PlaintextDump)) { [void]$preserved.Add($PlaintextDump) }
        }
    }
    if ($KeepToolLogs -and $ToolLogDir -ne '' -and -not $preserved.Contains($ToolLogDir)) {
        [void]$preserved.Add($ToolLogDir)
    }
    if ($ToolLogDir -ne '' -and -not $KeepToolLogs -and $ok -and (Test-Path -LiteralPath $ToolLogDir)) {
        try {
            Remove-Item -LiteralPath $ToolLogDir -Recurse -Force -ErrorAction Stop
        }
        catch {
            Write-Warning ('Could not remove the tool logs in ' + $ToolLogDir + ': ' + $_.Exception.Message)
            $ok = $false
        }
    }

    if ($KeepWork -or $KeepArchive -or $KeepToolLogs) {
        # Kept deliberately, so it is not a cleanup failure: the work root can
        # never be empty here, and trying would warn about the kept files.
        if (-not $preserved.Contains($WorkRoot)) { [void]$preserved.Add($WorkRoot) }
        Write-Host ('Work directory kept: ' + $WorkRoot + ' (-KeepWork / -KeepArchive / -KeepToolLogs)')
    }
    else {
        if (-not (Remove-EmptyWorkRoot -WorkRoot $WorkRoot)) {
            $ok = $false
            if (-not $preserved.Contains($WorkRoot)) { [void]$preserved.Add($WorkRoot) }
        }
    }

    return [pscustomobject]@{ Ok = $ok; Preserved = @($preserved) }
}

function Get-Stage0Outcome {
    <#
      The single decision point for how a Stage 0 run ends. Cleanup failure can
      never be reported as success, and an earlier failure reason is never
      replaced by a cleanup warning.
    #>
    [CmdletBinding()]
    param(
        [bool]$Passed = $false,
        [bool]$CleanupOk = $false,
        [string]$FailureMessage = '',
        [string[]]$Preserved = @()
    )

    if ($Passed -and $CleanupOk) {
        return [pscustomobject]@{
            ExitCode = 0
            Lines    = @('STAGE 0 PASSED: local dump, encryption, restore and exact comparison all succeeded.')
        }
    }

    $lines = New-Object System.Collections.ArrayList

    if ($FailureMessage) {
        [void]$lines.Add('STAGE 0 FAILED: ' + $FailureMessage)
    }
    if (-not $CleanupOk) {
        $detail = 'STAGE 0 FAILED: cleanup incomplete'
        if ($Preserved.Count -gt 0) {
            $detail = $detail + ' - kept: ' + ($Preserved -join '; ')
        }
        [void]$lines.Add($detail)
    }
    if ($lines.Count -eq 0) {
        [void]$lines.Add('STAGE 0 FAILED: the run did not complete.')
    }

    return [pscustomobject]@{ ExitCode = 1; Lines = @($lines) }
}
