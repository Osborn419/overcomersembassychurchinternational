<#
    Regression tests for scripts/migrate-supabase.ps1.

    Target platform: Windows PowerShell 5.1. Run from the repository root:

        powershell -NoProfile -ExecutionPolicy Bypass -File scripts\tests\migrate-supabase.tests.ps1

    Design
    ------
    The production runner keeps its two interactive prompts and exposes no
    unattended-input switch. This suite therefore builds a throw-away sandbox in
    %TEMP% containing a COPY of the runner, and replaces the two interactive
    statements in that copy only:

        Read-Host -AsSecureString ...   ->  a secure string read from stdin
        Read-Host "Type exactly: ..."   ->  a line read from stdin

    Each substitution is an exact, literal match that must occur EXACTLY ONCE.
    If the production source changes so the statement cannot be found, the suite
    fails instead of silently testing something else. Nothing is ever written
    back to the repository.

    Sandbox layout:

        <root>\scripts\migrate-supabase.ps1   substituted copy of the real runner
        <root>\package.json                    satisfies the runner's precondition
        <root>\node_modules\                   satisfies the runner's precondition
        <root>\ca\test-ca.crt                  a PEM-shaped file (never validated)
        <root>\shims\npm.cmd, node.cmd         recorded, controllable substitutes
        <root>\log\                            call log, counters, observed env

    The runner executes as a CHILD process, so its exit code and its cleanup can
    be observed without touching this session. `npm` and `node` are shims on the
    child's PATH: no package script runs, no network call is made, no credential
    exists, and no database is contacted.

    Additional fault injections, applied only to individual sandbox copies:

      - a terminating exception thrown inside the main try block (catch test)
      - a failing environment restoration for one variable (cleanup test)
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

# --------------------------------------------------------------------------- substitutions

# These two statements are the ONLY interactive input in the runner, and the
# production script is asserted to contain them below. Each replacement is a
# literal string; no regular expression can silently match the wrong thing.
$script:inputSubstitutions = @(
    @{
        What    = 'the interactive database password prompt'
        Find    = '    $secure = Read-Host -AsSecureString -Prompt ''Supabase database password'''
        Replace = '    $secure = ConvertTo-SecureString -String ([Console]::In.ReadLine()) -AsPlainText -Force'
    },
    @{
        What    = 'the interactive confirmation prompt'
        Find    = '        $typed = Read-Host "Type exactly: $ConfirmationPhrase"'
        Replace = '        $typed = [Console]::In.ReadLine()'
    }
)

$script:catchInjection = @(
    @{
        What    = 'the post-confirmation line'
        Find    = '            Write-Ok ''confirmed'''
        Replace = '            throw ''OECI-TEST-INJECTED-TERMINATING-ERROR'''
    }
)

$script:cleanupInjection = @(
    @{
        What    = 'the environment restoration call'
        Find    = '            [Environment]::SetEnvironmentVariable($name, $original, ''Process'')'
        Replace = '            Add-Content -LiteralPath $env:OECI_TEST_RESTORE_LOG -Value $name; if ($name -eq ''DB_SSL_CA'') { throw ''injected restore failure'' }; [Environment]::SetEnvironmentVariable($name, $original, ''Process'')'
    }
)

# --------------------------------------------------------------------------- helpers

function Set-TemporaryStatement {
    param(
        [Parameter(Mandatory)][string]$Text,
        [Parameter(Mandatory)][hashtable]$Substitution,
        [Parameter(Mandatory)][string]$Label
    )

    $hits = ([regex]::Matches($Text, [regex]::Escape($Substitution.Find))).Count
    if ($hits -ne 1) {
        throw ("{0}: expected exactly one occurrence of {1} in the runner, found {2}. " +
               "The production source changed; the test cannot be trusted.") -f $Label, $Substitution.What, $hits
    }
    return $Text.Replace($Substitution.Find, $Substitution.Replace)
}

function New-Sandbox {
    param(
        [string]$Label,
        [hashtable[]]$Extra = @()
    )

    $root = Join-Path $env:TEMP ('oeci-pstest-' + $Label + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Force -Path (Join-Path $root 'scripts')      | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $root 'node_modules') | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $root 'ca')           | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $root 'shims')        | Out-Null
    New-Item -ItemType Directory -Force -Path (Join-Path $root 'log')          | Out-Null

    $patched = Get-Content -LiteralPath $target -Raw
    foreach ($substitution in $script:inputSubstitutions) {
        $patched = Set-TemporaryStatement -Text $patched -Substitution $substitution -Label $Label
    }
    foreach ($substitution in $Extra) {
        $patched = Set-TemporaryStatement -Text $patched -Substitution $substitution -Label $Label
    }
    Set-Content -LiteralPath (Join-Path $root 'scripts\migrate-supabase.ps1') -Value $patched -Encoding ASCII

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
               (Join-Path $Root 'ca\test-ca.crt') + '"'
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
    $si.EnvironmentVariables['OECI_TEST_RESTORE_LOG'] = (Join-Path $Root 'log\restore-order.txt')

    foreach ($key in $Variables.Keys) { $si.EnvironmentVariables[$key] = [string]$Variables[$key] }
    foreach ($key in $UnsetVariables) { [void]$si.EnvironmentVariables.Remove($key) }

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
        # The child can exit before it reads every line (a precondition failure
        # never reaches the prompt). A closed pipe is not a test failure.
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
        'OECI_TEST_PREFLIGHT_EXIT' = $PreflightExit
        'OECI_TEST_MIGRATE_EXIT'   = $MigrateExit
        'OECI_TEST_VERIFY_EXIT'    = $VerifyExit
        'OECI_TEST_IDENTITY_EXIT'  = $IdentityExit
        'DATABASE_URL'             = 'postgresql://seeded:seeded@seeded.invalid:5432/postgres'
        'DB_SSL_CA'                = 'SEEDED-CA-VALUE'
        'DB_DRIVER'                = 'SEEDED-DRIVER'
        'DB_SSL_NO_VERIFY'         = 'SEEDED-NOVERIFY'
        'NODE_ENV'                 = 'SEEDED-NODE-ENV'
        'NEXT_PUBLIC_SITE_URL'     = 'https://seeded.invalid'
        'PGLITE_DATA_DIR'          = 'SEEDED-PGLITE'
        'OECI_ALLOW_PGLITE'        = 'SEEDED-ALLOW-PGLITE'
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

# --------------------------------------------------------------------------- 1. source hygiene

Write-Host '1. The production runner exposes no unattended-input switch' -ForegroundColor Cyan
$productionSource = Get-Content -LiteralPath $target -Raw
Add-Result '1a no -PasswordFromStandardInput in the runner' ($productionSource -notmatch 'PasswordFromStandardInput') 'switch absent'
Add-Result '1b no -ConfirmationFromStandardInput in the runner' ($productionSource -notmatch 'ConfirmationFromStandardInput') 'switch absent'
Add-Result '1c the runner still prompts with Read-Host -AsSecureString' ($productionSource -match 'Read-Host -AsSecureString -Prompt') 'secure prompt present'
Add-Result '1d the runner still prompts for the phrase' ($productionSource -match 'Read-Host "Type exactly: \$ConfirmationPhrase"') 'phrase prompt present'
Add-Result '1e the runner reads no credential from a pipe' ($productionSource -notmatch '\[Console\]::In\.ReadLine') 'no stdin read in production'

$probeRoot = New-Sandbox -Label 'substitution-probe'
$probeCopy = Get-Content -LiteralPath (Join-Path $probeRoot 'scripts\migrate-supabase.ps1') -Raw
$securePromptGone = ($probeCopy -notmatch 'Read-Host -AsSecureString')
$stdinReads = ([regex]::Matches($probeCopy, [regex]::Escape('[Console]::In.ReadLine'))).Count
Add-Result '1f both substitutions applied in the copy' ($securePromptGone -and $stdinReads -eq 2) (
    "secure prompt removed: $securePromptGone; stdin reads in the copy: $stdinReads")
Add-Result '1g the repository file was not modified' ((Get-Content -LiteralPath $target -Raw) -ceq $productionSource) 'source unchanged after sandboxing'

# --------------------------------------------------------------------------- 2. DryRun

Write-Host '2. DryRun exits successfully without calling the migration command' -ForegroundColor Cyan
$root = New-Sandbox -Label 'dryrun'
$r = Invoke-Runner -Root $root -ExtraArguments @('-DryRun') -StdinLines @($secretPassword) -Variables (New-BaseVariables)
$calls = Get-LogText -Root $root -Name 'npm-calls.txt'
Add-Result '2a DryRun exit code is 0' ($r.Exit -eq 0) "exit $($r.Exit)"
Add-Result '2b DryRun ran the read-only preflight' ($calls -match 'db:preflight') ('calls: ' + ($calls -replace "`r?`n", ' | '))
Add-Result '2c DryRun never ran db:migrate' ($calls -notmatch 'db:migrate') 'no migrate call recorded'
Add-Result '2d DryRun said nothing was written' ($r.Text -match 'Dry run: target confirmed') 'banner present'

# --------------------------------------------------------------------------- 3. migration failure

Write-Host '3. Migration failure produces exit code 1' -ForegroundColor Cyan
$root = New-Sandbox -Label 'migrate-fail'
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables -MigrateExit 5)
$calls = Get-LogText -Root $root -Name 'npm-calls.txt'
Add-Result '3a migration failure exit code is 1' ($r.Exit -eq 1) "exit $($r.Exit)"
Add-Result '3b the failure was reported' ($r.Text -match 'migration failed') 'message present'
Add-Result '3c verification was not attempted after a failure' (-not ($calls -match 'db:preflight[\s\S]*db:preflight')) 'only the first preflight ran'

# --------------------------------------------------------------------------- 4. success

Write-Host '4. Successful migration and successful verification produce exit code 0' -ForegroundColor Cyan
$root = New-Sandbox -Label 'success'
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables)
$envObserved = Get-LogText -Root $root -Name 'npm-env.txt'
Add-Result '4a success exit code is 0' ($r.Exit -eq 0) "exit $($r.Exit)"
Add-Result '4b the runner reported the applied result' ($r.Text -match 'RESULT: MIGRATIONS APPLIED') 'result line present'
Add-Result '4c the child really saw the prepared environment' ($envObserved -match 'NODE_ENV=production' -and $envObserved -match 'DB_DRIVER=postgres') (
    'observed: ' + (($envObserved -replace "`r?`n", ' | ')))

# --------------------------------------------------------------------------- 5. post-flight failure

Write-Host '5. Failed post-migration verification produces exit code 1' -ForegroundColor Cyan
$root = New-Sandbox -Label 'verify-fail'
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables -VerifyExit 1)
Add-Result '5a post-flight failure exit code is 1' ($r.Exit -eq 1) "exit $($r.Exit)"
Add-Result '5b the follow-up problem was reported' ($r.Text -match 'follow-up check reports problems') 'message present'

# --------------------------------------------------------------------------- 6. precondition (explicit path)

Write-Host '6. Precondition failure (identity verification) produces exit code 2' -ForegroundColor Cyan
$root = New-Sandbox -Label 'precondition'
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables -IdentityExit 1)
$calls = Get-LogText -Root $root -Name 'npm-calls.txt'
Add-Result '6a precondition failure exit code is 2' ($r.Exit -eq 2) "exit $($r.Exit)"
Add-Result '6b identity failure was reported' ($r.Text -match 'identity verification failed') 'message present'
Add-Result '6c nothing was migrated' ($calls -notmatch 'db:migrate') 'no migrate call recorded'
Add-Result '6d this is the explicit exit path, not the catch' ($r.Text -notmatch 'could not complete') 'no catch banner'

# --------------------------------------------------------------------------- 7. genuine catch

Write-Host '7. A terminating exception inside the try block produces exit code 2' -ForegroundColor Cyan
$root = New-Sandbox -Label 'catch' -Extra $script:catchInjection
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables)
$calls = Get-LogText -Root $root -Name 'npm-calls.txt'
Add-Result '7a catch-block execution exit code is 2' ($r.Exit -eq 2) "exit $($r.Exit)"
Add-Result '7b the catch block reported the exception' ($r.Text -match 'The migration runner could not complete: OECI-TEST-INJECTED-TERMINATING-ERROR') 'catch banner present'
Add-Result '7c the exception text is the injected one, not a precondition' ($r.Text -notmatch 'identity verification failed') 'no precondition message'
Add-Result '7d no migration command was executed' ($calls -notmatch 'db:migrate') 'no migrate call recorded'
Add-Result '7e the finally cleanup still ran' ($r.Text -match 'Environment restored: 8 variables match') 'cleanup line present'
Add-Result '7f no secret appeared in the caught output' ($r.Text -notmatch [regex]::Escape($secretPassword)) 'password absent from stdout and stderr'

# --------------------------------------------------------------------------- 8. phrase mismatch

Write-Host '8. Confirmation mismatch produces exit code 3' -ForegroundColor Cyan
$root = New-Sandbox -Label 'phrase'
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, 'MIGRATE OECI PRODUCTIO') -Variables (New-BaseVariables)
$calls = Get-LogText -Root $root -Name 'npm-calls.txt'
Add-Result '8a mismatch exit code is 3' ($r.Exit -eq 3) "exit $($r.Exit)"
Add-Result '8b the mismatch was reported' ($r.Text -match 'confirmation phrase did not match') 'message present'
Add-Result '8c nothing was migrated' ($calls -notmatch 'db:migrate') 'no migrate call recorded'

# --------------------------------------------------------------------------- 9. restoration

Write-Host '9. All eight environment variables are restored to their original values' -ForegroundColor Cyan
$root = New-Sandbox -Label 'restore'
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables)
Add-Result '9a the runner reports a clean restoration' ($r.Text -match 'Environment restored: 8 variables match') 'restoration line present'
Add-Result '9b no restoration problem was reported' ($r.Text -notmatch 'Environment NOT fully restored') 'no problem line'

# --------------------------------------------------------------------------- 10. unset stays unset

Write-Host '10. Originally unset variables remain unset' -ForegroundColor Cyan
$root = New-Sandbox -Label 'unset'
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) `
    -Variables (New-BaseVariables) -UnsetVariables @('DB_SSL_NO_VERIFY', 'PGLITE_DATA_DIR', 'OECI_ALLOW_PGLITE')
Add-Result '10a restoration still reports eight matches' ($r.Text -match 'Environment restored: 8 variables match') 'restoration line present'
Add-Result '10b no restoration problem was reported' ($r.Text -notmatch 'Environment NOT fully restored') 'no problem line'

# --------------------------------------------------------------------------- 11. secrets

Write-Host '11. Secrets are not printed' -ForegroundColor Cyan
$leaked = $false
$root = New-Sandbox -Label 'secret'
$s = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables)
$allText = $r.Text + "`n" + $s.Text
foreach ($probe in @($secretPassword, 'T3st-Only-Passphrase')) {
    if ($allText -match [regex]::Escape($probe)) { $leaked = $true }
}
Add-Result '11a the password never appears in output' (-not $leaked) 'scanned stdout and stderr of two runs'

# --------------------------------------------------------------------------- 12. cleanup fault injection

Write-Host '12. A failing restoration is reported, isolated and does not change the exit code' -ForegroundColor Cyan
$root = New-Sandbox -Label 'cleanup-fault' -Extra $script:cleanupInjection
$r = Invoke-Runner -Root $root -StdinLines @($secretPassword, $goodPhrase) -Variables (New-BaseVariables -MigrateExit 4)
$orderText = Get-LogText -Root $root -Name 'restore-order.txt'
$order = @($orderText -split "`r?`n" | Where-Object { $_ })
Add-Result '12a the migration exit code survived the cleanup failure' ($r.Exit -eq 1) "exit $($r.Exit)"
Add-Result '12b the failure was reported honestly' ($r.Text -match 'Environment NOT fully restored: DB_SSL_CA') 'problem line names the variable'
Add-Result '12c the failing value was not printed' ($r.Text -notmatch 'SEEDED-CA-VALUE') 'value absent from output'
Add-Result '12d every variable was still visited after the failure' ($order.Count -eq 8) ("visited: " + ($order -join ', '))
$caAt = [array]::IndexOf($order, 'DB_SSL_CA')
$driverAt = [array]::IndexOf($order, 'DB_DRIVER')
Add-Result '12e the variables after the failure were processed' (($caAt -ge 0) -and ($driverAt -gt $caAt)) ("DB_SSL_CA at $caAt, DB_DRIVER at $driverAt")
Add-Result '12f only the failing variable was reported' (($r.Text -match 'NOT fully restored: DB_SSL_CA') -and ($r.Text -notmatch 'DB_SSL_CA, ')) 'single variable listed'

# --------------------------------------------------------------------------- 13. cleanup barrier

Write-Host '13. Cleanup completes on every exit path' -ForegroundColor Cyan
$paths = @(
    @{ Name = 'exit 0'; Expect = 0; Variables = (New-BaseVariables); Stdin = @($secretPassword, $goodPhrase) },
    @{ Name = 'exit 1'; Expect = 1; Variables = (New-BaseVariables -MigrateExit 4); Stdin = @($secretPassword, $goodPhrase) },
    @{ Name = 'exit 2'; Expect = 2; Variables = (New-BaseVariables -IdentityExit 1); Stdin = @($secretPassword, $goodPhrase) },
    @{ Name = 'exit 3'; Expect = 3; Variables = (New-BaseVariables); Stdin = @($secretPassword, 'not the phrase') }
)
$cleanupAll = $true
$detail = @()
foreach ($path in $paths) {
    $root = New-Sandbox -Label ('cleanup-' + $path.Expect)
    $run = Invoke-Runner -Root $root -StdinLines $path.Stdin -Variables $path.Variables
    $barrier = ($run.Text -match 'Environment restored: 8 variables match') -and ($run.Text -notmatch 'NOT fully restored')
    $codeOk = ($run.Exit -eq $path.Expect)
    if (-not ($barrier -and $codeOk)) { $cleanupAll = $false }
    $detail += ('{0}: exit {1}, cleanup {2}' -f $path.Name, $run.Exit, $(if ($barrier) { 'complete' } else { 'INCOMPLETE' }))
}
Add-Result '13a cleanup ran after success, failure, crash and phrase mismatch' $cleanupAll ($detail -join '; ')

# --------------------------------------------------------------------------- summary

Write-Host ''
Write-Host 'Summary' -ForegroundColor Cyan
$script:results | Format-Table -AutoSize | Out-String | Write-Host

$exitLine = ($script:results | Where-Object { $_.Test -match 'exit code' } | ForEach-Object { $_.Test.Split(' ')[0] + '=' + ($_.Detail -replace 'exit ', '') }) -join ', '
Write-Host ('::notice title=observed exit codes::{0}' -f $exitLine)
$restoreLine = ($script:results | Where-Object { $_.Test -match '^(7|9|1[0-3])' } | ForEach-Object { $_.Test.Split(' ')[0] + '=' + $_.Result }) -join ', '
Write-Host ('::notice title=cleanup and catch::{0}' -f $restoreLine)
Write-Host ('::notice title=assertions::{0} run, {1} failed' -f $script:results.Count, $script:failures)

if (-not $Keep) {
    foreach ($root in $script:roots) {
        Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
    }
}
else {
    Write-Host ('Sandboxes kept: ' + ($script:roots -join '; '))
}

if ($script:failures -gt 0) {
    Write-Host ("RESULT: {0} test(s) failed" -f $script:failures) -ForegroundColor Red
    exit 1
}

Write-Host 'RESULT: all tests passed' -ForegroundColor Green
exit 0
