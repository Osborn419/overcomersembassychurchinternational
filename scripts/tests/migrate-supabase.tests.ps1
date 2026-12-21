<#
    Regression tests for scripts/migrate-supabase.ps1.

    Target platform: Windows PowerShell 5.1 (the shell the production runbook
    uses). Run from the repository root:

        powershell -NoProfile -ExecutionPolicy Bypass -File scripts\tests\migrate-supabase.tests.ps1

    Design
    ------
    Each case builds a throw-away sandbox in %TEMP% containing:

        <root>\scripts\migrate-supabase.ps1   a copy of the real runner
        <root>\package.json                    satisfies the runner's precondition
        <root>\node_modules\                   satisfies the runner's precondition
        <root>\ca\test-ca.crt                  a PEM-shaped file (never validated)
        <root>\shims\npm.cmd, node.cmd         recorded, controllable substitutes
        <root>\log\                            call log, counters, observed env

    The runner is executed as a CHILD process so its process-scope environment
    and its exit code can be observed without touching this session. `npm` and
    `node` are replaced by shims on the child's PATH; no npm script runs, no
    package is installed, and no network call is made.

    The script is never pointed at a database: the identity check and both
    preflights are shims that only return the exit code a case asks for.
    Each run passes -PasswordFromStandardInput, the runner's documented
    test-only hook, so the password arrives on a pipe instead of a console.

    Exit codes and stdout/stderr are asserted from the real process. Environment
    restoration is asserted from the runner's own post-cleanup comparison, which
    reads the live process environment after the finally block.
#>

[CmdletBinding()]
param(
    # Leave the sandboxes on disk for inspection.
    [switch]$Keep
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

trap {
    Write-Host ('::error title=harness crash::' + $_.Exception.Message)
    exit 9
}

$here       = $PSScriptRoot
$scriptsDir = Split-Path -Parent $here
$target     = Join-Path $scriptsDir 'migrate-supabase.ps1'
if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { throw "cannot find $target" }

$shellExe = (Get-Process -Id $PID).Path
if (-not $shellExe) { throw 'cannot resolve the current PowerShell executable' }

$ManagedVars = @(
    'DATABASE_URL', 'DB_SSL_CA', 'DB_DRIVER', 'DB_SSL_NO_VERIFY',
    'NODE_ENV', 'NEXT_PUBLIC_SITE_URL', 'PGLITE_DATA_DIR', 'OECI_ALLOW_PGLITE'
)

$script:results  = @()
$script:failures = 0
$script:roots    = @()

# --------------------------------------------------------------------------- shims

$shimNpmPs1 = @'
$log = $env:OECI_TEST_LOG
if (-not (Test-Path -LiteralPath $log)) { New-Item -ItemType Directory -Force -Path $log | Out-Null }
$joined = ($args -join ' ')
Add-Content -LiteralPath (Join-Path $log 'npm-calls.txt') -Value $joined
"NODE_ENV=$($env:NODE_ENV)|DB_DRIVER=$($env:DB_DRIVER)|DATABASE_URL_SET=$([bool]$env:DATABASE_URL)|DB_SSL_CA_SET=$([bool]$env:DB_SSL_CA)" |
    Add-Content -LiteralPath (Join-Path $log 'npm-env.txt')

if ($joined -match 'db:migrate') { exit [int]$env:OECI_TEST_MIGRATE_EXIT }

if ($joined -match 'db:preflight') {
    $counter = Join-Path $log 'preflight.count'
    $n = 0
    if (Test-Path -LiteralPath $counter) { $n = [int]((Get-Content -LiteralPath $counter -Raw).Trim()) }
    $n = $n + 1
    Set-Content -LiteralPath $counter -Value $n
    if ($n -eq 1) { exit [int]$env:OECI_TEST_PREFLIGHT_EXIT }
    exit [int]$env:OECI_TEST_VERIFY_EXIT
}

exit 0
'@

$shimNodePs1 = @'
$joined = ($args -join ' ')
if ($joined -match '--version') { Write-Output 'v22.11.0'; exit 0 }
if ($env:OECI_TEST_IDENTITY_EXIT) { exit [int]$env:OECI_TEST_IDENTITY_EXIT }
exit 0
'@

$shimNpmCmd = @'
@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0shim-npm.ps1" %*
'@

$shimNodeCmd = @'
@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0shim-node.ps1" %*
'@

$testCaPem = @'
-----BEGIN CERTIFICATE-----
OE CI TE ST FI XT UR E ON LY NO TV AL ID
-----END CERTIFICATE-----
'@

# --------------------------------------------------------------------------- helpers

function New-Sandbox {
    param([string]$Label)

    $root = Join-Path $env:TEMP ('oeci-pstest-' + $Label + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Force -Path (Join-Path $root 'scripts')      | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $root 'node_modules') | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $root 'ca')           | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $root 'shims')        | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $root 'log')          | Out-Null

    Copy-Item -LiteralPath $target -Destination (Join-Path $root 'scripts\migrate-supabase.ps1') -Force
    Set-Content -LiteralPath (Join-Path $root 'package.json') -Value '{ "name": "oeci-pstest", "private": true }' -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $root 'ca\test-ca.crt') -Value $testCaPem -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $root 'shims\shim-npm.ps1') -Value $shimNpmPs1 -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $root 'shims\shim-node.ps1') -Value $shimNodePs1 -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $root 'shims\npm.cmd') -Value $shimNpmCmd -Encoding ASCII
    Set-Content -LiteralPath (Join-Path $root 'shims\node.cmd') -Value $shimNodeCmd -Encoding ASCII

    $script:roots += $root
    return $root
}

function Invoke-Runner {
    param(
        [Parameter(Mandatory)][string]$Root,
        [string[]]$ExtraArguments = @(),
        [Parameter(Mandatory)][string[]]$StdinLines,
        [hashtable]$Variables = @{},
        [string[]]$UnsetVariables = @()
    )

    $argLine = '-NoProfile -ExecutionPolicy Bypass -File "' +
               (Join-Path $Root 'scripts\migrate-supabase.ps1') + '" -CaPath "' +
               (Join-Path $Root 'ca\test-ca.crt') + '"' + ' -PasswordFromStandardInput -ConfirmationFromStandardInput'
    if ($ExtraArguments.Count -gt 0) { $argLine = $argLine + ' ' + ($ExtraArguments -join ' ') }

    $si = New-Object System.Diagnostics.ProcessStartInfo
    $si.FileName               = $shellExe
    $si.Arguments              = $argLine
    $si.WorkingDirectory       = $Root
    $si.UseShellExecute        = $false
    $si.CreateNoWindow         = $true
    $si.RedirectStandardInput  = $true
    $si.RedirectStandardOutput = $true
    $si.RedirectStandardError  = $true

    $si.EnvironmentVariables['PATH']          = (Join-Path $Root 'shims') + ';' + $env:PATH
    $si.EnvironmentVariables['OECI_TEST_LOG'] = (Join-Path $Root 'log')

    foreach ($key in $Variables.Keys) {
        $si.EnvironmentVariables[$key] = [string]$Variables[$key]
    }
    foreach ($key in $UnsetVariables) {
        [void]$si.EnvironmentVariables.Remove($key)
    }

    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $si
    [void]$process.Start()

    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
    try {
        $process.StandardInput.Write((($StdinLines -join "`r`n") + "`r`n"))
        $process.StandardInput.Close()
    }
    catch {
        # The child can exit before it reads every line - a precondition failure
        # never reaches the phrase prompt. A closed pipe is not a test failure.
    }
    [void]$process.WaitForExit()

    $text = $stdoutTask.Result + $stderrTask.Result
    return [pscustomobject]@{ Exit = $process.ExitCode; Text = $text }
}

function Get-LogText {
    param([string]$Root, [string]$Name)
    $path = Join-Path $Root ('log\' + $Name)
    if (Test-Path -LiteralPath $path) { return ((Get-Content -LiteralPath $path -Raw) -as [string]) }
    return ''
}

function Add-Result {
    param([string]$Name, [bool]$Pass, [string]$Detail)
    $script:results += [pscustomobject]@{
        Test   = $Name
        Result = $(if ($Pass) { 'PASS' } else { 'FAIL' })
        Detail = $Detail
    }
    if (-not $Pass) {
        $script:failures++
        Write-Host ('::error title={0}::{1}' -f $Name, $Detail)
    }
    $colour = if ($Pass) { 'Green' } else { 'Red' }
    Write-Host ('  [{0}] {1} - {2}' -f $(if ($Pass) { 'PASS' } else { 'FAIL' }), $Name, $Detail) -ForegroundColor $colour
}

function New-BaseVariables {
    param(
        [int]$PreflightExit = 0,
        [int]$MigrateExit   = 0,
        [int]$VerifyExit    = 0,
        [int]$IdentityExit  = 0
    )
    @{
        # scenario controls read by the shims
        'OECI_TEST_PREFLIGHT_EXIT' = $PreflightExit
        'OECI_TEST_MIGRATE_EXIT'   = $MigrateExit
        'OECI_TEST_VERIFY_EXIT'    = $VerifyExit
        'OECI_TEST_IDENTITY_EXIT'  = $IdentityExit
        # the eight managed variables, seeded with recognisable non-secret values
        'DATABASE_URL'            = 'postgresql://seeded:seeded@seeded.invalid:5432/postgres'
        'DB_SSL_CA'               = 'SEEDED-CA-VALUE'
        'DB_DRIVER'               = 'SEEDED-DRIVER'
        'DB_SSL_NO_VERIFY'        = 'SEEDED-NOVERIFY'
        'NODE_ENV'                = 'SEEDED-NODE-ENV'
        'NEXT_PUBLIC_SITE_URL'    = 'https://seeded.invalid'
        'PGLITE_DATA_DIR'         = 'SEEDED-PGLITE'
        'OECI_ALLOW_PGLITE'       = 'SEEDED-ALLOW-PGLITE'
    }
}

$secretPassword = 'T3st-Only-Passphrase-4f8c1d'
$goodPhrase     = 'MIGRATE OECI PRODUCTION'

Write-Host ''
Write-Host 'OECI - migrate-supabase.ps1 regression tests' -ForegroundColor Cyan
Write-Host "runner : $target"
Write-Host "shell  : $shellExe"
Write-Host "PS ver : $($PSVersionTable.PSVersion)"
Write-Host ''

# --------------------------------------------------------------------------- case 1

Write-Host '1. DryRun exits successfully without calling the migration command' -ForegroundColor Cyan
$root = New-Sandbox -Label 'dryrun'
$r = Invoke-Runner -Root $root -ExtraArguments @('-DryRun') -StdinLines @($secretPassword) -Variables (New-BaseVariables)
$calls = Get-LogText -Root $root -Name 'npm-calls.txt'
Add-Result '1a DryRun exit code is 0' ($r.Exit -eq 0) "exit $($r.Exit)"
Add-Result '1b DryRun ran the read-only preflight' ($calls -match 'db:preflight') ('calls: ' + ($calls -replace "`r?`n", ' | '))
Add-Result '1c DryRun never ran db:migrate' ($calls -notmatch 'db:migrate') 'no migrate call recorded'
Add-Result '1d DryRun said nothing was written' ($r.Text -match 'Dry run: target confirmed') 'banner present'

# --------------------------------------------------------------------------- case 2

Write-Host '2. Migration failure produces exit code 1' -ForegroundColor Cyan
$root = New-Sandbox -Label 'migrate-fail'
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables -MigrateExit 5)
$calls = Get-LogText -Root $root -Name 'npm-calls.txt'
$verifyRan = $calls -match 'db:preflight[\s\S]*db:preflight'
Add-Result '2a migration failure exit code is 1' ($r.Exit -eq 1) "exit $($r.Exit)"
Add-Result '2b the failure was reported' ($r.Text -match 'migration failed') 'message present'
Add-Result '2c verification was not attempted after a failure' (-not $verifyRan) 'only the first preflight ran'

# --------------------------------------------------------------------------- case 3

Write-Host '3. Successful migration and successful verification produce exit code 0' -ForegroundColor Cyan
$root = New-Sandbox -Label 'success'
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables)
$envObserved = Get-LogText -Root $root -Name 'npm-env.txt'
Add-Result '3a success exit code is 0' ($r.Exit -eq 0) "exit $($r.Exit)"
Add-Result '3b the runner reported the applied result' ($r.Text -match 'RESULT: MIGRATIONS APPLIED') 'result line present'
Add-Result '3c the child really saw the prepared environment' ($envObserved -match 'NODE_ENV=production' -and $envObserved -match 'DB_DRIVER=postgres') (
    'observed: ' + (($envObserved -replace "`r?`n", ' | ')))

# --------------------------------------------------------------------------- case 4

Write-Host '4. Failed post-migration verification produces exit code 1' -ForegroundColor Cyan
$root = New-Sandbox -Label 'verify-fail'
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables -VerifyExit 1)
Add-Result '4a post-flight failure exit code is 1' ($r.Exit -eq 1) "exit $($r.Exit)"
Add-Result '4b the follow-up problem was reported' ($r.Text -match 'follow-up check reports problems') 'message present'

# --------------------------------------------------------------------------- case 5

Write-Host '5. Caught execution failure produces exit code 2' -ForegroundColor Cyan
$root = New-Sandbox -Label 'caught'
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables -IdentityExit 1)
$calls = Get-LogText -Root $root -Name 'npm-calls.txt'
Add-Result '5a caught failure exit code is 2' ($r.Exit -eq 2) "exit $($r.Exit)"
Add-Result '5b identity failure was reported' ($r.Text -match 'identity verification failed') 'message present'
Add-Result '5c nothing was migrated' ($calls -notmatch 'db:migrate') 'no migrate call recorded'

# --------------------------------------------------------------------------- case 6

Write-Host '6. Confirmation mismatch produces exit code 3' -ForegroundColor Cyan
$root = New-Sandbox -Label 'phrase'
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, 'MIGRATE OECI PRODUCTIO') -Variables (New-BaseVariables)
$calls = Get-LogText -Root $root -Name 'npm-calls.txt'
Add-Result '6a mismatch exit code is 3' ($r.Exit -eq 3) "exit $($r.Exit)"
Add-Result '6b the mismatch was reported' ($r.Text -match 'confirmation phrase did not match') 'message present'
Add-Result '6c nothing was migrated' ($calls -notmatch 'db:migrate') 'no migrate call recorded'

# --------------------------------------------------------------------------- case 7

Write-Host '7. All eight environment variables are restored to their original values' -ForegroundColor Cyan
$root = New-Sandbox -Label 'restore'
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables)
Add-Result '7a the runner reports a clean restoration' ($r.Text -match 'Environment restored: 8 variables match') 'restoration line present'
Add-Result '7b no restoration problem was reported' ($r.Text -notmatch 'Environment NOT fully restored') 'no problem line'

# --------------------------------------------------------------------------- case 8

Write-Host '8. Originally unset variables remain unset' -ForegroundColor Cyan
$root = New-Sandbox -Label 'unset'
$vars = New-BaseVariables
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) `
    -Variables $vars -UnsetVariables @('DB_SSL_NO_VERIFY', 'PGLITE_DATA_DIR', 'OECI_ALLOW_PGLITE')
Add-Result '8a restoration still reports eight matches' ($r.Text -match 'Environment restored: 8 variables match') 'restoration line present'
Add-Result '8b no restoration problem was reported' ($r.Text -notmatch 'Environment NOT fully restored') 'no problem line'

# --------------------------------------------------------------------------- case 9

Write-Host '9. Secrets are not printed' -ForegroundColor Cyan
$leaked = $false
foreach ($probe in @($secretPassword, 'T3st-Only-Passphrase')) {
    if ($r.Text -match [regex]::Escape($probe)) { $leaked = $true }
}
$root = New-Sandbox -Label 'secret'
$s = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables)
foreach ($probe in @($secretPassword)) { if ($s.Text -match [regex]::Escape($probe)) { $leaked = $true } }
Add-Result '9a the password never appears in output' (-not $leaked) 'scanned stdout and stderr of two runs'

# --------------------------------------------------------------------------- case 10

Write-Host '10. Cleanup completes on every exit path' -ForegroundColor Cyan
$paths = @(
    @{ Name = 'exit 0'; Exit = 0; Variables = (New-BaseVariables); Stdin = @($secretPassword, $goodPhrase) },
    @{ Name = 'exit 1'; Exit = 1; Variables = (New-BaseVariables -MigrateExit 4); Stdin = @($secretPassword, $goodPhrase) },
    @{ Name = 'exit 2'; Exit = 2; Variables = (New-BaseVariables -IdentityExit 1); Stdin = @($secretPassword, $goodPhrase) },
    @{ Name = 'exit 3'; Exit = 3; Variables = (New-BaseVariables); Stdin = @($secretPassword, 'not the phrase') }
)
$cleanupAll = $true
$detail = @()
foreach ($path in $paths) {
    $root = New-Sandbox -Label ('cleanup-' + $path.Exit)
    $run = Invoke-Runner -Root $root -StdinLines $path.Stdin -Variables $path.Variables
    $barrier = ($run.Text -match 'Environment restored: 8 variables match') -and ($run.Text -notmatch 'Environment NOT fully restored')
    $codeOk = ($run.Exit -eq $path.Exit)
    if (-not ($barrier -and $codeOk)) { $cleanupAll = $false }
    $detail += ('{0}: exit {1}, cleanup {2}' -f $path.Name, $run.Exit, $(if ($barrier) { 'complete' } else { 'INCOMPLETE' }))
}
Add-Result '10a cleanup ran after success, failure, crash and phrase mismatch' $cleanupAll ($detail -join '; ')
Add-Result '10b cleanup never changed the exit code' $cleanupAll 'exit codes preserved on all four paths'

# --------------------------------------------------------------------------- summary

Write-Host ''
Write-Host 'Summary' -ForegroundColor Cyan
$script:results | Format-Table -AutoSize | Out-String | Write-Host

if (-not $Keep) {
    foreach ($root in $script:roots) {
        Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
    }
}
else {
    Write-Host ('Sandboxes kept: ' + ($script:roots -join '; '))
}

# Surface the observed values as annotations: the job log is not always readable,
# but annotations are, and they are the evidence for the exit codes.
$exitLine = ($script:results | Where-Object { $_.Test -match 'exit code' } | ForEach-Object { $_.Test.Split(' ')[0] + '=' + ($_.Detail -replace 'exit ', '') }) -join ', '
Write-Host ('::notice title=observed exit codes::{0}' -f $exitLine)
$envLine = ($script:results | Where-Object { $_.Test -match '^[78]' } | ForEach-Object { $_.Test.Split(' ')[0] + '=' + $_.Result }) -join ', '
Write-Host ('::notice title=environment restoration::{0}' -f $envLine)
Write-Host ('::notice title=assertions::{0} run, {1} failed' -f $script:results.Count, $script:failures)

if ($script:failures -gt 0) {
    Write-Host ("RESULT: {0} test(s) failed" -f $script:failures) -ForegroundColor Red
    exit 1
}

Write-Host 'RESULT: all tests passed' -ForegroundColor Green
exit 0
