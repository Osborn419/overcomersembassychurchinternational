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
    try {
        & $PgCtlPath -D $DataDir -m fast -w stop 2>&1 | Out-Null
        $stopCode = $LASTEXITCODE
    }
    catch {
        $stopCode = -1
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

    Write-Warning ("Cluster '" + $Name + "' on port " + $Port + " may still be running (pg_ctl stop exit code " + $stopCode + "). Keeping " + $DataDir + ". Stop it by hand with: pg_ctl -D \"" + $DataDir + "\" -m fast stop")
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
