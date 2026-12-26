<#
.SYNOPSIS
Failure-path tests for scripts/backup-production.ps1, on Windows PowerShell 5.1.

.DESCRIPTION
Every case here must stop the production backup script in preflight, before it
dumps anything, with exit code 2. No database, no certificate and no password is
needed: the point is that a mistake is caught before a single byte of production
data is read, and that no half-made archive is left behind.

Cases:
  1. missing CA certificate
  2. destination inside the repository
  3. -Mode Restore with no archive in an empty destination

The corrupt-archive path is exercised by the drill job instead, where a local
PostgreSQL server exists to fail the restore against.

Exit code 0 means every case behaved as designed.
#>
$ErrorActionPreference = 'Stop'

$script = Join-Path $PSScriptRoot '..\backup-production.ps1'
if (-not (Test-Path -LiteralPath $script)) { throw "Missing $script" }
$script = (Resolve-Path -LiteralPath $script).ProviderPath

$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('oeci-guard-' + [System.Guid]::NewGuid().ToString('N').Substring(0, 8))
$null = New-Item -ItemType Directory -Path $tempRoot -Force

$failures = New-Object System.Collections.ArrayList
$casesRun = 0

function Invoke-Guard {
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)][string[]]$Arguments,
        [Parameter(Mandatory)][int]$ExpectedExit,
        [Parameter(Mandatory)][string]$ExpectedText
    )
    $script:casesRun = $script:casesRun + 1
    # Native stderr becomes an ErrorRecord in Windows PowerShell 5.1; with
    # ErrorActionPreference = Stop that would end the suite on the first line the
    # guard script writes. The exit code is what these cases assert.
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        # *>&1 captures Write-Host too: in Windows PowerShell 5.1 the information
        # stream is not part of 2>&1, and a script whose every message goes
        # through Write-Host would otherwise look silent.
        $lines = @(& $powershell -NoProfile -ExecutionPolicy Bypass -File $script @Arguments *>&1)
        $code = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousPreference
    }
    $text = ($lines | Out-String)

    $ok = $true
    if ($code -ne $ExpectedExit) {
        Write-Host ("FAIL  $Name : expected exit $ExpectedExit, got $code")
        $ok = $false
    }
    if ($text -notmatch $ExpectedText) {
        Write-Host ("FAIL  $Name : output did not match '$ExpectedText'")
        $ok = $false
    }
    if ($text -match 'Dumping and encrypting in a single pass') {
        Write-Host ("FAIL  $Name : the script reached the dump stage")
        $ok = $false
    }
    if ($ok) { Write-Host "OK    $Name (exit $code)" }
    else {
        [void]$failures.Add($Name)
        Write-Host '--- the script said ---'
        foreach ($line in @($lines)) { Write-Host ([string]$line) }
        Write-Host '--- end ---'
    }
}

# 1. A missing CA certificate: TLS is never relaxed, so nothing runs.
Invoke-Guard -Name 'missing CA certificate' `
    -Arguments @('-CaPath', (Join-Path $tempRoot 'absent.crt'), '-Destination', $tempRoot, '-AllowSystemDrive') `
    -ExpectedExit 2 `
    -ExpectedText 'CA certificate'

# 2. A destination inside the repository must be refused: a backup must never be
#    committed or synced with source code.
Invoke-Guard -Name 'destination inside the repository' `
    -Arguments @('-CaPath', (Join-Path $root 'scripts'), '-Destination', (Join-Path $root 'scripts'), '-AllowSystemDrive') `
    -ExpectedExit 2 `
    -ExpectedText 'repository'

# 3. Restore mode with an empty destination has nothing to restore.
$empty = Join-Path $tempRoot 'empty'
$null = New-Item -ItemType Directory -Path $empty -Force
Invoke-Guard -Name 'restore with no archive' `
    -Arguments @('-Mode', 'Restore', '-CaPath', (Join-Path $root 'scripts'), '-Destination', $empty, '-AllowSystemDrive') `
    -ExpectedExit 2 `
    -ExpectedText 'No archive'

# No archive may have been produced by any case.
$leftovers = @(Get-ChildItem -LiteralPath $tempRoot -Recurse -Filter '*.7z' -ErrorAction SilentlyContinue)
if ($leftovers.Count -gt 0) {
    Write-Host ("FAIL  an archive was produced by a guard case: " + ($leftovers | ForEach-Object { $_.Name }))
    [void]$failures.Add('no archive produced')
}

Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue

Write-Host ''
if ($failures.Count -gt 0) {
    Write-Host ("$($failures.Count) guard case(s) failed.")
    exit 1
}
Write-Host ("All $casesRun guard cases behaved as designed.")
exit 0
