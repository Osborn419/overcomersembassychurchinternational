<#
.SYNOPSIS
    Apply OECI database migrations to the production Supabase database.

.DESCRIPTION
    The guarded path to running `npm run db:migrate` against production.

    Safety model, in the order the script enforces it:

      1. Preconditions. The CA file must exist, the repo must be intact, Node must
         be new enough, and `pg` must be installed.
      2. Password. A hidden secure prompt. Never echoed, never on a command line
         (a password passed as a param would appear in process listings), never
         written to disk.
      3. SSL parameter rejection. The connection string is built with NO sslmode
         or ssl parameter, and then *re-parsed* to prove none slipped in. This
         matters because `pg` merges URL parameters OVER the explicit TLS config
         (`Object.assign({}, config, parse(connectionString))`), so an sslmode in
         the URL silently defeats the CA and can disable verification outright.
      4. Driver check. DB_DRIVER must be `postgres` and DATABASE_URL must be
         present. A PGlite target - the embedded local database - is refused.
      5. Read-only preflight. `npm run db:preflight` must report READY. It issues
         only statements on a read-only allow-list, so it cannot write.
      6. Identity. The session pooler tells us the database and user. The user
         must contain the expected Supabase project ref, which proves the target
         is the OECI project and not another project in the same organisation.
      7. Explicit confirmation. The exact phrase `MIGRATE OECI PRODUCTION` must be
         typed. Anything else aborts with nothing written.
      8. Migration, then a second preflight to confirm the result.

    Every environment variable it touches is captured up front and restored in
    `finally`, so it cannot leak into a later command in the same shell.

    Exit codes:
      0  migrations applied and the follow-up check passed
      1  the migration run failed (read the output)
      2  a precondition failed; nothing was written
      3  confirmation phrase did not match; nothing was written

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\migrate-supabase.ps1

.EXAMPLE
    # Steps 1-6 only: print the target and stop before the confirmation phrase.
    .\scripts\migrate-supabase.ps1 -DryRun
#>

[CmdletBinding()]
param(
    [string]$CaPath = 'C:\Users\DELL\Downloads\prod-ca-2021.crt',

    # Session pooler. Port 5432 is session mode; 6543 (transaction mode) does not
    # support the prepared statements this driver relies on.
    [string]$DbHost = 'aws-0-eu-west-1.pooler.supabase.com',
    [int]$DbPort = 5432,
    [string]$DbName = 'postgres',
    [string]$DbUser = 'postgres.afgjvlxvcxezjbodyumo',

    # Used to prove we are pointed at the OECI project and not another one. The
    # pooler username embeds a different ref for every Supabase project.
    [string]$ExpectedProjectRef = 'afgjvlxvcxezjbodyumo',

    # The database role `current_user` should report. This is NOT the login user:
    # Supabase's shared pooler logs in as `postgres.<project-ref>` for routing but
    # the session runs as the plain `postgres` role. Verified against a real
    # PostgreSQL engine in connection-identity.test.ts.
    [string]$ExpectedCurrentUser = 'postgres',

    [string]$SiteUrl = 'https://overcomers-embassy-church.vercel.app',

    # Stop after the identity check, before asking for the confirmation phrase.
    [switch]$DryRun,

    # Testing only. Reads the password from standard input instead of prompting, so
    # the unattended regression suite can exercise the runner without a console.
    # Never use it for a real run: a value in a pipe can be read by other
    # processes on the machine, which is exactly why the normal path prompts.
    [switch]$PasswordFromStandardInput,

    # Testing only, for the same reason and with the same warning: reads the
    # confirmation phrase from standard input instead of prompting.
    [switch]$ConfirmationFromStandardInput
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$ConfirmationPhrase = 'MIGRATE OECI PRODUCTION'
$ManagedVars = @(
    'DATABASE_URL', 'DB_SSL_CA', 'DB_DRIVER', 'DB_SSL_NO_VERIFY',
    'NODE_ENV', 'NEXT_PUBLIC_SITE_URL', 'PGLITE_DATA_DIR', 'OECI_ALLOW_PGLITE'
)
$SslParams = @('sslmode', 'ssl', 'sslrootcert', 'sslcert', 'sslkey', 'sslnegotiation')

function Write-Step { param([string]$m) Write-Host "`n==> $m" -ForegroundColor Cyan }
function Write-Ok   { param([string]$m) Write-Host "    [ok]   $m" -ForegroundColor Green }
function Write-Fail { param([string]$m) Write-Host "    [fail] $m" -ForegroundColor Red }
function Write-Info { param([string]$m) Write-Host "    $m" }
function Write-Warn { param([string]$m) Write-Host "    [warn] $m" -ForegroundColor Yellow }

Write-Host 'OECI - production migration runner' -ForegroundColor White
if ($DryRun) { Write-Host '(dry run: stops before the confirmation phrase)' -ForegroundColor Yellow }

# ---------------------------------------------------------------- preconditions

Write-Step 'Checking preconditions'

if (-not (Test-Path -LiteralPath $CaPath -PathType Leaf)) {
    Write-Fail "certificate not found: $CaPath"
    Write-Info 'Download prod-ca-2021.crt from Supabase (Settings > Database), or pass -CaPath.'
    exit 2
}
Write-Ok "certificate found: $CaPath"

$repoRoot = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'package.json') -PathType Leaf)) {
    Write-Fail 'this script must live in the repository''s scripts/ directory'
    exit 2
}
Set-Location -LiteralPath $repoRoot
Write-Ok "repository root: $repoRoot"

if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'node_modules') -PathType Container)) {
    Write-Fail "node_modules is missing. Run 'npm.cmd install' first."
    exit 2
}
Write-Ok 'dependencies installed'

$nodeVersionRaw = (& node --version) 2>$null
if (-not $nodeVersionRaw) { Write-Fail 'node is not on PATH'; exit 2 }
$nodeMajor = [int](($nodeVersionRaw -replace '^v', '') -split '\.')[0]
if ($nodeMajor -lt 22) {
    Write-Fail "Node $nodeVersionRaw is too old; this project needs Node 22 or newer"
    exit 2
}
Write-Ok "node $nodeVersionRaw"

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch { Write-Warn 'could not raise the .NET TLS default; continuing' }

# --------------------------------------------------------------------- CA load

Write-Step 'Loading the certificate'
$caPem = [IO.File]::ReadAllText($CaPath)
if ($caPem -notmatch '-----BEGIN CERTIFICATE-----') {
    Write-Fail "$CaPath does not contain a PEM certificate"
    exit 2
}
$caPem = $caPem -replace "`r`n", "`n"
$caBlocks = ([regex]::Matches($caPem, '-----BEGIN CERTIFICATE-----')).Count
Write-Ok "parsed $caBlocks certificate block(s)"

# --------------------------------------------------------------- env snapshot

$saved = @{}
foreach ($name in $ManagedVars) {
    $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

$ptr = [IntPtr]::Zero
$secure = $null
$exitCode = 1

try {
    # ---------------------------------------------------------------- password
    Write-Step 'Database password'
    Write-Info "User: $DbUser"
    Write-Info 'Hidden input. Used in memory only, never printed, wiped on exit.'

    if ($PasswordFromStandardInput) {
        $stdinLine = [Console]::In.ReadLine()
        if ($null -eq $stdinLine) { $stdinLine = '' }
        $secure = ConvertTo-SecureString -String $stdinLine -AsPlainText -Force
        Remove-Variable -Name stdinLine -Scope 0 -ErrorAction SilentlyContinue
    }
    else {
        $secure = Read-Host -AsSecureString -Prompt 'Supabase database password'
    }
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)

    if ([string]::IsNullOrEmpty($plainPassword)) {
        Write-Fail 'no password entered; nothing was attempted'
        exit 2
    }
    Write-Ok 'password captured'

    # ----------------------------------------------------------- build the URL
    Write-Step 'Building the connection string'

    $encodedUser = [Uri]::EscapeDataString($DbUser)
    $encodedPass = [Uri]::EscapeDataString($plainPassword)
    $env:DATABASE_URL = "postgresql://${encodedUser}:${encodedPass}@${DbHost}:${DbPort}/${DbName}"

    Remove-Variable plainPassword -ErrorAction SilentlyContinue
    [GC]::Collect()

    # -------------------------------------------------- reject SSL URL params
    # Parsed with System.Uri, not trusted from the lines above: this is the check
    # that actually guarantees no ssl mode can override the CA.
    $parsedUrl = $null
    if (-not [Uri]::TryCreate($env:DATABASE_URL, [UriKind]::Absolute, [ref]$parsedUrl)) {
        Write-Fail 'the constructed connection string is not a valid URL'
        exit 2
    }

    $offending = @()
    $queryString = $parsedUrl.Query.TrimStart('?')
    if ($queryString) {
        foreach ($pair in $queryString.Split('&')) {
            if (-not $pair) { continue }
            $key = ($pair.Split('=')[0]).Trim().ToLowerInvariant()
            if ($SslParams -contains $key) { $offending += $key }
        }
    }
    if ($offending.Count -gt 0) {
        Write-Fail "SSL parameter(s) in the URL: $($offending -join ', ')"
        Write-Info 'The application controls TLS itself. Remove every sslmode/ssl parameter and'
        Write-Info 'supply the CA through DB_SSL_CA instead.'
        exit 2
    }
    Write-Ok 'no sslmode/ssl parameter in the URL (TLS comes from DB_SSL_CA)'

    # ------------------------------------------------------- remaining env vars
    $env:DB_SSL_CA            = $caPem
    $env:NODE_ENV             = 'production'
    $env:DB_DRIVER            = 'postgres'
    $env:NEXT_PUBLIC_SITE_URL = $SiteUrl
    Remove-Item Env:\DB_SSL_NO_VERIFY -ErrorAction SilentlyContinue
    Remove-Item Env:\PGLITE_DATA_DIR  -ErrorAction SilentlyContinue
    Remove-Item Env:\OECI_ALLOW_PGLITE -ErrorAction SilentlyContinue

    # ------------------------------------------------------------- driver check
    Write-Step 'Confirming the target is Postgres, not PGlite'

    if ($env:DB_DRIVER -ne 'postgres') {
        Write-Fail "DB_DRIVER is '$env:DB_DRIVER'; refusing to migrate a non-Postgres target"
        exit 2
    }
    Write-Ok 'DB_DRIVER=postgres'

    if (-not $env:DATABASE_URL) {
        Write-Fail 'DATABASE_URL is empty; the app would fall back to PGlite'
        exit 2
    }
    Write-Ok 'DATABASE_URL is set (not printed in full)'

    $pgliteDir = Join-Path $repoRoot 'data\pglite'
    if ($env:DATABASE_URL -match 'pglite' -or $env:DATABASE_URL -match 'file:') {
        Write-Fail 'DATABASE_URL looks like an embedded/PGlite target, not Supabase'
        exit 2
    }
    if (Test-Path -LiteralPath $pgliteDir) {
        Write-Warn "a local PGlite directory exists at $pgliteDir; it is NOT the target"
    }
    Write-Ok 'target is a remote Postgres server'

    Write-Info 'Exact user/host/port/database and the project ref are verified in step 2,'
    Write-Info 'by the tested logic in src/lib/db/connection-identity.ts.'

    # --------------------------------------------------------- read-only preflight
    Write-Step 'Step 1 of 3 - read-only preflight (npm.cmd run db:preflight)'
    Write-Info 'Only statements on a read-only allow-list are executed. Nothing is written.'

    & npm.cmd run db:preflight
    $preflightExit = $LASTEXITCODE
    if ($null -eq $preflightExit) { $preflightExit = 1 }

    if ($preflightExit -ne 0) {
        Write-Fail "preflight reported NOT READY (exit $preflightExit)"
        Write-Info 'Do not migrate until every failure above is resolved.'
        exit 2
    }
    Write-Ok 'preflight reported READY'

    # ------------------------------------------------------------- identity
    Write-Step 'Step 2 of 3 - verifying the target'

    Write-Host ''
    Write-Host '  Two different identities are checked, and they prove different things:' -ForegroundColor White
    Write-Host ''
    Write-Host '  A. Project routing identity  - user, host, port and database from the' -ForegroundColor White
    Write-Host '     connection string. THIS is what selects the Supabase project: the' -ForegroundColor White
    Write-Host '     shared pooler routes on the host and the project ref in the login user.' -ForegroundColor White
    Write-Host ''
    Write-Host '  B. PostgreSQL connection identity - current_database(), current_user and' -ForegroundColor White
    Write-Host '     the server version, reported by the server. Behind the shared pooler' -ForegroundColor White
    Write-Host '     current_user is the DATABASE ROLE (normally ''postgres''), not the login' -ForegroundColor White
    Write-Host '     name. It is NOT proof of the project and is not treated as such.' -ForegroundColor White
    Write-Host ''

    # The logic lives in TypeScript so it is unit-tested; see
    # src/lib/db/connection-identity.test.ts. This script does not re-implement it.
    & node --experimental-strip-types --no-warnings --import ./scripts/register.mjs `
        scripts/verify-connection-identity.ts `
        --user $DbUser `
        --host $DbHost `
        --port $DbPort `
        --database $DbName `
        --project-ref $ExpectedProjectRef `
        --current-user $ExpectedCurrentUser

    $identityExit = $LASTEXITCODE
    if ($null -eq $identityExit) { $identityExit = 1 }

    if ($identityExit -ne 0) {
        Write-Host ''
        Write-Fail "identity verification failed (exit $identityExit); nothing was written"
        exit 2
    }
    Write-Ok "routing verified: project $ExpectedProjectRef"
    Write-Ok "connection verified: database '$DbName' as role '$ExpectedCurrentUser'"

    if ($DryRun) {
        Write-Host "`nDry run: target confirmed, no migration was run." -ForegroundColor Yellow
        Write-Host 'Nothing was written to the database.'
        $exitCode = 0
    }
    else {
        # ---------------------------------------------------------- confirmation
        Write-Step 'Step 3 of 3 - explicit confirmation'

        Write-Host ''
        Write-Host '  This will APPLY MIGRATIONS and CHANGE THE SCHEMA of:' -ForegroundColor Yellow
        # $DbName is a parameter the identity check has already proven; the old
        # $dbIdentity variable was never assigned, so reading a property from it
        # threw here under Set-StrictMode and stopped every real run.
        Write-Host "    database : $DbName" -ForegroundColor White
        Write-Host "    project  : $ExpectedProjectRef (from the connection string, verified)" -ForegroundColor White
        Write-Host "    host     : ${DbHost}:${DbPort}" -ForegroundColor White
        Write-Host '    TLS      : certificate verification ON, DB_SSL_CA applied' -ForegroundColor Green
        Write-Host ''

        if ($ConfirmationFromStandardInput) {
            $typed = [Console]::In.ReadLine()
            if ($null -eq $typed) { $typed = '' }
        }
        else {
            $typed = Read-Host "Type exactly: $ConfirmationPhrase"
        }
        if ($typed -cne $ConfirmationPhrase) {
            Write-Host ''
            Write-Fail 'confirmation phrase did not match exactly; nothing was written'
            $exitCode = 3
        }
        else {
            Write-Ok 'confirmed'

            # -------------------------------------------------------------- migrate
            Write-Step 'Applying migrations (npm.cmd run db:migrate)'
            & npm.cmd run db:migrate
            $migrateExit = $LASTEXITCODE
            if ($null -eq $migrateExit) { $migrateExit = 1 }

            if ($migrateExit -ne 0) {
                Write-Fail "migration failed (exit $migrateExit)"
                Write-Info 'The runner applies each migration in its own transaction, so a failure'
                Write-Info 'leaves that migration unapplied and unrecorded. Fix the cause and re-run.'
                $exitCode = 1
            }
            else {
                Write-Ok 'migrations completed'

                # ------------------------------------------------- final verification
                Write-Step 'Verifying the result (read-only preflight again)'
                & npm.cmd run db:preflight
                $verifyExit = $LASTEXITCODE
                if ($null -eq $verifyExit) { $verifyExit = 1 }

                Write-Host ''
                if ($verifyExit -eq 0) {
                    Write-Host 'RESULT: MIGRATIONS APPLIED - schema is in place and the preflight is READY.' -ForegroundColor Green
                    Write-Host 'Next: create the owner account with npm.cmd run owner:create' -ForegroundColor Green
                    $exitCode = 0
                }
                else {
                    Write-Host "RESULT: migrations ran but the follow-up check reports problems (exit $verifyExit)." -ForegroundColor Yellow
                    Write-Host 'Read the output above before deploying.'
                    $exitCode = 1
                }
            }
        }
    }
}
catch {
    Write-Host "`nThe migration runner could not complete: $($_.Exception.Message)" -ForegroundColor Red
    $exitCode = 2
}
finally {
    # ----------------------------------------------------------------- cleanup
    # Every step is isolated, so one failing operation cannot stop the rest, and
    # cleanup never touches $exitCode: the migration result survives cleanup.

    $restoreProblems = @()

    foreach ($name in $ManagedVars) {
        try {
            $original = $null
            if ($saved.ContainsKey($name)) { $original = $saved[$name] }
            [Environment]::SetEnvironmentVariable($name, $original, 'Process')
            if ([Environment]::GetEnvironmentVariable($name, 'Process') -ne $original) {
                $restoreProblems += $name
            }
        }
        catch {
            $restoreProblems += $name
        }
    }

    foreach ($name in @('plainPassword', 'caPem', 'encodedPass', 'encodedUser')) {
        try { Remove-Variable -Name $name -Scope 0 -ErrorAction SilentlyContinue } catch { }
    }

    try {
        if ($ptr -ne [IntPtr]::Zero) {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
            $ptr = [IntPtr]::Zero
        }
    }
    catch { }

    try {
        if ($null -ne $secure) { $secure.Dispose(); $secure = $null }
        [GC]::Collect()
    }
    catch { }

    Write-Host ''
    if ($restoreProblems.Count -eq 0) {
        Write-Host "Environment restored: $($ManagedVars.Count) variables match their original values (originally unset stays unset)." -ForegroundColor DarkGray
    }
    else {
        Write-Host "Environment NOT fully restored: $($restoreProblems -join ', ') - values were not printed." -ForegroundColor Red
    }
    Write-Host 'Secrets cleared from memory.'
}

exit $exitCode
