param([string]$PgBin, [string]$Root)
$ErrorActionPreference = 'Continue'
$child = Join-Path $PSScriptRoot 'pgctl-probe-child.ps1'
New-Item -ItemType Directory -Path $Root -Force | Out-Null
foreach ($variant in @(1, 2, 4)) {
    $p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $child, '-Variant', [string]$variant, '-PgBin', ('"' + $PgBin + '"'), '-Root', $Root) -NoNewWindow -PassThru
    $exited = $p.WaitForExit(150000)
    if (-not $exited) {
        & (Join-Path $env:SystemRoot 'System32\taskkill.exe') /PID $p.Id /T /F > $null 2>&1
        $verdict = 'STALLED: the child PowerShell did not finish within 150 seconds'
    }
    else { $verdict = 'child finished, exit ' + $p.ExitCode }
    $notes = ''
    $f = Join-Path $Root ('probe-' + $variant + '.txt')
    if (Test-Path -LiteralPath $f) { $notes = ((Get-Content -LiteralPath $f) -join ' || ') }
    $running = @(Get-Process -Name postgres -ErrorAction SilentlyContinue).Count
    $tail = ''
    $lf = Join-Path $Root ('server-' + $variant + '.log')
    if (Test-Path -LiteralPath $lf) { $tail = ((Get-Content -LiteralPath $lf -Tail 3) -join ' | ') }
    $il = Join-Path $Root ('initdb-' + $variant + '.log')
    if (Test-Path -LiteralPath $il) { $tail = $tail + ' :: initdb log: ' + ((Get-Content -LiteralPath $il -Tail 2) -join ' | ') }
    Write-Output ('::notice title=probe variant ' + $variant + ' tail::' + $tail)
    Write-Output ('::notice title=probe variant ' + $variant + '::' + $verdict + ' :: ' + $notes + ' :: postgres processes now: ' + $running)
    # Tidy-up for this variant's data directory only.
    & (Join-Path $PgBin 'pg_ctl.exe') -D (Join-Path $Root ('v' + $variant)) -m fast -w stop > $null 2>&1
}
