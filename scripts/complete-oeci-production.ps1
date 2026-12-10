<#
.SYNOPSIS
    One entry point for OECI production setup: TLS verification, then migrations,
    then (separately confirmed) the owner account.

.DESCRIPTION
    Combines scripts/verify-supabase-tls.ps1 and scripts/migrate-supabase.ps1 into
    a single guided run. DEFAULT MODE IS READ-ONLY: with no switches it verifies
    the certificate, the connection and the target project, then stops.

    Phases, each gated on the previous one succeeding:

      1. Load and parse the Supabase CA certificate.
      2. Prompt for the database password (hidden; never echoed, never on a
         command line, wiped on exit).
      3. Build the session-pooler connection string and reject any SSL parameter.
      4. Verify the PROJECT ROUTING identity from the connection string: exact
         user, host, port, database, and the project ref embedded in the pooler
         login user.
      5. Report the POSTGRESQL CONNECTION identity from the server:
         current_database(), current_user, server version. Behind the shared
         pooler current_user is the database ROLE ('postgres'), not the login
         name, and it is NOT proof of the project. The two are reported
         separately and never conflated.
      6. Run the read-only preflight.
      7. Print a dry-run summary and stop. Nothing has been written.
      8. Only with -Migrate: require the exact phrase `MIGRATE OECI PRODUCTION`,
         apply migrations once, then confirm all migrations are recorded.
      9. Only with -CreateOwner: a SECOND, separate confirmation phrase, then run
         owner:create interactively. Never automatic.

    Environment variables are captured before anything changes and restored in
    `finally`, including after an error or Ctrl+C.

    Exit codes:
      0  the requested phases completed
      1  a phase ran but failed (read the output)
      2  a precondition failed; nothing was written
      3  a confirmation phrase did not match; nothing was written

.EXAMPLE
    # Default: read-only. Verifies TLS, connection and target, then stops.
    powershell -ExecutionPolicy Bypass -File .\scripts\complete-oeci-production.ps1

.EXAMPLE
    # Read-only, explicit (same as the default).
    .\scripts\complete-oeci-production.ps1 -DryRun

.EXAMPLE
    # Apply migrations after the confirmation phrase. Still read-only until then.
    .\scripts\complete-oeci-production.ps1 -Migrate

.NOTES
    This script has NOT been executed on Windows. It was written and structurally
    checked on Linux, where PowerShell is unavailable. The logic it delegates to
    (src/lib/db/connection-identity.ts) is covered by unit tests that DO run.
#>

[CmdletBinding()]
param(
    [string]$CaPath = 'C:\Users\DELL\Downloads\prod-ca-2021.crt',

    # Session pooler: port 5432 is session mode. 6543 (transaction mode) does not
    # support the prepared statements this driver uses.
    [string]$DbHost = 'aws-0-eu-west-1.pooler.supabase.com',
    [int]$DbPort = 5432,
    [string]$DbName = 'postgres',
    [string]$DbUser = 'postgres.afgjvlxvcxezjbodyumo',

    [string]$ExpectedProjectRef = 'afgjvlxvcxezjbodyumo',

    # The database role the server should report. NOT the login user: the shared
    # pooler logs in as postgres.<ref> but the session runs as plain 'postgres'.
    [string]$ExpectedCurrentUser = 'postgres',

    [string]$SiteUrl = 'https://overcomers-embassy-church.vercel.app',

    # Read-only unless asked. -DryRun is accepted explicitly for clarity.
    [switch]$DryRun,
    [switch]$Migrate,
    [switch]$CreateOwner
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$MigrationPhrase   = 'MIGRATE OECI PRODUCTION'
$OwnerPhrase       = 'CREATE OECI OWNER'
$ManagedVars = @(
    'DATABASE_URL', 'DB_SSL_CA', 'DB_DRIVER', 'DB_SSL_NO_VERIFY', 'NODE_ENV',
    'NEXT_PUBLIC_SITE_URL', 'PGLITE_DATA_DIR', 'OECI_ALLOW_PGLITE'
)
$SslParams = @('sslmode', 'ssl', 'sslrootcert', 'sslcert', 'sslkey', 'sslnegotiation')

function Write-Phase { param([string]$n, [string]$m) Write-Host "`n[$n] $m" -ForegroundColor Cyan }
function Write-Ok    { param([string]$m) Write-Host "    [ok]   $m" -ForegroundColor Green }
function Write-Fail  { param([string]$m) Write-Host "    [fail] $m" -ForegroundColor Red }
function Write-Info  { param([string]$m) Write-Host "    $m" }
function Write-Warn  { param([string]$m) Write-Host "    [warn] $m" -ForegroundColor Yellow }

Write-Host ''
Write-Host '  OECI - production setup' -ForegroundColor White
Write-Host '  =======================' -ForegroundColor White

# ------------------------------------------------------------------ dry run
# An unconditional stop. -DryRun wins over every other switch, because a safety
# switch that another switch can override is not a safety switch. Neutralising
# the flags here - before the mode banner is printed - means no later branch can
# reach a write phase, and the operator sees READ-ONLY rather than a misleading
# MIGRATE/CREATE OWNER banner.
if ($DryRun) {
    if ($Migrate -or $CreateOwner) {
        Write-Warn 'DryRun overrides -Migrate and -CreateOwner: no write phase will run.'
    }
    $Migrate = $false
    $CreateOwner = $false
}

$modes = @()
if ($Migrate) { $modes += 'MIGRATE' }
if ($CreateOwner) { $modes += 'CREATE OWNER' }
if ($modes.Count -eq 0) { $modes += 'READ-ONLY' }
Write-Host "  Mode: $($modes -join ' + ')" -ForegroundColor $(if ($modes -contains 'READ-ONLY') { 'Green' } else { 'Yellow' })
if ($CreateOwner -and -not $Migrate) {
    Write-Host '  Note: -CreateOwner should follow -Migrate; the schema must exist first.' -ForegroundColor Yellow
}

# ------------------------------------------------------------ 1. certificate

Write-Phase '1/8' 'Certificate'

if (-not (Test-Path -LiteralPath $CaPath -PathType Leaf)) {
    Write-Fail "certificate not found: $CaPath"
    Write-Info 'Download prod-ca-2021.crt from Supabase (Settings > Database), or pass -CaPath.'
    exit 2
}
$caPem = ([IO.File]::ReadAllText($CaPath)) -replace "`r`n", "`n"
if ($caPem -notmatch '-----BEGIN CERTIFICATE-----') {
    Write-Fail "$CaPath does not contain a PEM certificate"
    exit 2
}
$caBlocks = ([regex]::Matches($caPem, '-----BEGIN CERTIFICATE-----')).Count
Write-Ok "loaded $caBlocks certificate block(s) from $CaPath"

# --------------------------------------------------------------- repository

$repoRoot = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'package.json') -PathType Leaf)) {
    Write-Fail 'this script must live in the repository''s scripts/ directory'
    exit 2
}
Set-Location -LiteralPath $repoRoot

if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'node_modules') -PathType Container)) {
    Write-Fail "node_modules is missing. Run 'npm.cmd install' first."
    exit 2
}
$nodeVersionRaw = (& node --version) 2>$null
if (-not $nodeVersionRaw) { Write-Fail 'node is not on PATH'; exit 2 }
$nodeMajor = [int](($nodeVersionRaw -replace '^v', '') -split '\.')[0]
if ($nodeMajor -lt 22) { Write-Fail "Node $nodeVersionRaw is too old; this project needs Node 22+"; exit 2 }
Write-Ok "node $nodeVersionRaw"

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch { Write-Warn 'could not raise the .NET TLS default; continuing' }

# -------------------------------------------------------- environment snapshot

$saved = @{}
foreach ($name in $ManagedVars) { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }

$ptr = [IntPtr]::Zero
$secure = $null
$exitCode = 0

try {
    # --------------------------------------------------------- 2. password
    Write-Phase '2/8' 'Database password'
    Write-Info "User: $DbUser"
    Write-Info 'Hidden input. Used in memory only, never printed, wiped on exit.'

    $secure = Read-Host -AsSecureString -Prompt 'Supabase database password'
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)

    if ([string]::IsNullOrEmpty($plainPassword)) {
        Write-Fail 'no password entered; nothing was attempted'
        exit 2
    }
    Write-Ok 'password captured'

    # ------------------------------------------------- 3. connection string
    Write-Phase '3/8' 'Connection string'

    $encodedUser = [Uri]::EscapeDataString($DbUser)
    $encodedPass = [Uri]::EscapeDataString($plainPassword)
    $env:DATABASE_URL = "postgresql://${encodedUser}:${encodedPass}@${DbHost}:${DbPort}/${DbName}"

    Remove-Variable plainPassword -ErrorAction SilentlyContinue
    [GC]::Collect()

    # Re-parsed rather than trusted: this check is what guarantees no sslmode
    # can override the CA (pg merges URL params OVER the explicit config).
    $parsedUrl = $null
    if (-not [Uri]::TryCreate($env:DATABASE_URL, [UriKind]::Absolute, [ref]$parsedUrl)) {
        Write-Fail 'the constructed connection string is not a valid URL'
        exit 2
    }
    $offending = @()
    $qs = $parsedUrl.Query.TrimStart('?')
    if ($qs) {
        foreach ($pair in $qs.Split('&')) {
            if (-not $pair) { continue }
            $key = ($pair.Split('=')[0]).Trim().ToLowerInvariant()
            if ($SslParams -contains $key) { $offending += $key }
        }
    }
    if ($offending.Count -gt 0) {
        Write-Fail "SSL parameter(s) in the URL: $($offending -join ', ')"
        Write-Info 'The application owns TLS. Remove all sslmode/ssl parameters; use DB_SSL_CA.'
        exit 2
    }
    Write-Ok 'no sslmode/ssl parameter present'

    $displayUser = if ($parsedUrl.UserInfo) {
        $u = $parsedUrl.UserInfo.Split(':')[0]
        if (-not $u) { '(no user)' } else { "${u}:***" }
    } else { '(no user)' }
    Write-Info "target: $($parsedUrl.Scheme)://$displayUser@$($parsedUrl.Host)/$DbName"

    # --------------------------------------------------------- remaining env
    $env:DB_SSL_CA            = $caPem
    $env:NODE_ENV             = 'production'
    $env:DB_DRIVER            = 'postgres'
    $env:NEXT_PUBLIC_SITE_URL = $SiteUrl
    Remove-Item Env:\DB_SSL_NO_VERIFY  -ErrorAction SilentlyContinue
    Remove-Item Env:\PGLITE_DATA_DIR   -ErrorAction SilentlyContinue
    Remove-Item Env:\OECI_ALLOW_PGLITE -ErrorAction SilentlyContinue
    Write-Ok 'DB_SSL_CA set; verification cannot be bypassed'

    if ($env:DB_DRIVER -ne 'postgres') { Write-Fail 'DB_DRIVER must be postgres'; exit 2 }
    if ($env:DATABASE_URL -match 'pglite|file:') {
        Write-Fail 'DATABASE_URL looks like an embedded/PGlite target'
        exit 2
    }
    Write-Ok 'target is a remote Postgres server, not PGlite'

    # --------------------------------------- 4+5. routing and connection id
    Write-Phase '4/8' 'Project routing identity (from the connection string)'
    Write-Phase '5/8' 'PostgreSQL connection identity (reported by the server)'

    & node --experimental-strip-types --no-warnings --import ./scripts/register.mjs `
        scripts/verify-connection-identity.ts `
        --user $DbUser --host $DbHost --port $DbPort --database $DbName `
        --project-ref $ExpectedProjectRef --current-user $ExpectedCurrentUser
    $identityExit = $LASTEXITCODE
    if ($null -eq $identityExit) { $identityExit = 1 }
    if ($identityExit -ne 0) {
        Write-Fail "identity verification failed (exit $identityExit); nothing was written"
        exit 2
    }

    # --------------------------------------------------------- 6. preflight
    Write-Phase '6/8' 'Read-only preflight'
    Write-Info 'Only statements on a read-only allow-list are executed.'
    & npm.cmd run db:preflight
    $preflightExit = $LASTEXITCODE
    if ($null -eq $preflightExit) { $preflightExit = 1 }
    if ($preflightExit -ne 0) {
        Write-Fail "preflight reported NOT READY (exit $preflightExit); nothing was written"
        exit 2
    }
    Write-Ok 'preflight reported READY'

    # ------------------------------------------------------- 7. dry-run summary
    Write-Phase '7/8' 'Summary'
    Write-Host ''
    Write-Host '    Certificate        : accepted, passed to the driver as DB_SSL_CA' -ForegroundColor Green
    Write-Host "    Project (routing)  : $ExpectedProjectRef via ${DbHost}:${DbPort}" -ForegroundColor Green
    Write-Host "    Database           : $DbName" -ForegroundColor Green
    Write-Host "    PostgreSQL role    : $ExpectedCurrentUser (a database role - not project proof)" -ForegroundColor Green
    Write-Host '    TLS                : verification ON, no ssl parameters in the URL' -ForegroundColor Green
    Write-Host ''
    Write-Host '    Nothing has been written to the database.' -ForegroundColor Green

    # Belt and braces: the flags were already neutralised above, but this return
    # does not depend on that having happened. Every write phase lives below it.
    if ($DryRun -or (-not $Migrate -and -not $CreateOwner)) {
        Write-Host ''
        if ($DryRun) {
            Write-Host '    Dry run: stopped before every write phase.' -ForegroundColor Cyan
            Write-Phase '8/8' 'Skipped (dry run)'
            Write-Info 'Re-run without -DryRun to apply migrations after confirming.'
        }
        else {
            Write-Host '    Read-only run complete. To apply migrations, re-run with -Migrate.' -ForegroundColor Cyan
            Write-Phase '8/8' 'Skipped (read-only)'
            Write-Info 'Re-run with -Migrate to apply migrations after confirming.'
        }
        return
    }

    # ------------------------------------------------------- 8. confirmation
    Write-Phase '8/8' 'Confirmation'

    if ($Migrate) {
        Write-Host ''
        Write-Host '  This will APPLY MIGRATIONS and CHANGE THE SCHEMA of:' -ForegroundColor Yellow
        Write-Host "    database : $DbName" -ForegroundColor White
        Write-Host "    project  : $ExpectedProjectRef (from the connection string, verified)" -ForegroundColor White
        Write-Host "    host     : ${DbHost}:${DbPort}" -ForegroundColor White
        Write-Host ''
        $typed = Read-Host "Type exactly: $MigrationPhrase"
        if ($typed -cne $MigrationPhrase) {
            Write-Fail 'migration phrase did not match exactly; nothing was written'
            exit 3
        }
        Write-Ok 'migration confirmed'

        Write-Phase '8/8' 'Applying migrations (npm.cmd run db:migrate)'
        & npm.cmd run db:migrate
        $migrateExit = $LASTEXITCODE
        if ($null -eq $migrateExit) { $migrateExit = 1 }
        if ($migrateExit -ne 0) {
            Write-Fail "migration failed (exit $migrateExit)"
            Write-Info 'Each migration runs in its own transaction, so a failure leaves that'
            Write-Info 'migration unapplied and unrecorded. Fix the cause and re-run.'
            exit 1
        }
        Write-Ok 'migrations completed'

        # Verify every migration is recorded, rather than trusting the exit code.
        Write-Phase '8/8' 'Verifying the migration record'
        $verifyProbe = @'
import { migrationStatus } from "./src/lib/db/migrate";
const status = await migrationStatus();
const applied = status.filter((s) => s.applied);
for (const s of status) console.log(`    ${s.applied ? "applied" : "PENDING"}  ${s.name}`);
const { getDriver } = await import("./src/lib/db");
await (await getDriver()).close();
console.log(JSON.stringify({ applied: applied.length, total: status.length }));
process.exit(applied.length === status.length ? 0 : 2);
'@
        $probePath = Join-Path $repoRoot '.oeci-migration-status.tmp.ts'
        # ASCII, not UTF8: in Windows PowerShell 5.1 `-Encoding UTF8` writes a BOM,
        # while PowerShell 7 writes none. The probe is pure ASCII, so ASCII makes
        # the file byte-identical on both, and Node never meets a BOM.
        Set-Content -LiteralPath $probePath -Value $verifyProbe -Encoding ASCII
        try {
            & node --experimental-strip-types --no-warnings --import ./scripts/register.mjs $probePath
            $verifyExit = $LASTEXITCODE
        }
        finally {
            Remove-Item -LiteralPath $probePath -Force -ErrorAction SilentlyContinue
        }
        if ($null -eq $verifyExit) { $verifyExit = 1 }
        if ($verifyExit -ne 0) {
            Write-Fail 'not every migration is recorded; do not deploy yet'
            exit 1
        }
        Write-Ok 'every migration is recorded'

        & npm.cmd run db:preflight
        if ($LASTEXITCODE -ne 0) { Write-Warn 'the follow-up preflight reports warnings; read them' }
    }

    # ------------------------------------------------------- owner account
    if ($CreateOwner) {
        Write-Phase '8/8' 'Owner account'

        # Creating the owner writes to `profiles`, which only exist once the
        # migrations have run. Checked before the confirmation phrase, so the
        # operator is never invited to approve something that cannot work.
        #
        # `migrationStatus()` fails safe: if the driver cannot connect it
        # reports every migration as unapplied, so an unreachable database
        # refuses owner creation rather than permitting it.
        $schemaProbe = @'
import { migrationStatus } from "./src/lib/db/migrate";
const status = await migrationStatus();
const missing = status.filter((s) => !s.applied).map((s) => s.name);
for (const name of missing) console.log("    missing: " + name);
const { getDriver } = await import("./src/lib/db");
await (await getDriver()).close();
process.exit(missing.length === 0 ? 0 : 2);
'@
        $schemaProbePath = Join-Path $repoRoot '.oeci-schema-check.tmp.ts'
        Set-Content -LiteralPath $schemaProbePath -Value $schemaProbe -Encoding ASCII
        try {
            & node --experimental-strip-types --no-warnings --import ./scripts/register.mjs $schemaProbePath
            $schemaExit = $LASTEXITCODE
        }
        finally {
            Remove-Item -LiteralPath $schemaProbePath -Force -ErrorAction SilentlyContinue
        }
        if ($null -eq $schemaExit) { $schemaExit = 1 }
        if ($schemaExit -ne 0) {
            Write-Fail 'the database schema has not been migrated; no owner account was created'
            Write-Info 'Apply the migrations first by re-running this script with -Migrate.'
            exit 2
        }
        Write-Ok 'schema is migrated; an owner account can be created'

        Write-Host ''
        Write-Host '  A SEPARATE confirmation is required to create the protected owner.' -ForegroundColor Yellow
        Write-Host '  The owner is the Head Pastor account. It cannot be created automatically.' -ForegroundColor Yellow
        Write-Host '  You will then be prompted interactively for name, email and password.' -ForegroundColor Yellow
        Write-Host ''
        $typedOwner = Read-Host "Type exactly: $OwnerPhrase"
        if ($typedOwner -cne $OwnerPhrase) {
            Write-Fail 'owner phrase did not match; no account was created'
            exit 3
        }
        Write-Ok 'owner creation confirmed'
        Write-Info 'After creation, sign in and complete: MFA enrolment -> recovery codes -> owner setup.'
        & npm.cmd run owner:create
        if ($LASTEXITCODE -ne 0) {
            Write-Fail "owner:create failed (exit $LASTEXITCODE)"
            exit 1
        }
        Write-Ok 'owner account created - complete MFA and recovery codes in the UI next'
    }

    Write-Host ''
    Write-Host '  Production setup phases complete.' -ForegroundColor Green
}
catch {
    Write-Host "`nThe run could not complete: $($_.Exception.Message)" -ForegroundColor Red
    $exitCode = 2
}
finally {
    foreach ($name in $ManagedVars) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
    Remove-Item Env:\DATABASE_URL, Env:\DB_SSL_CA, Env:\DB_SSL_NO_VERIFY -ErrorAction SilentlyContinue
    Remove-Variable caPem, encodedPass, encodedUser -ErrorAction SilentlyContinue

    if ($ptr -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
        $ptr = [IntPtr]::Zero
    }
    if ($null -ne $secure) { $secure.Dispose(); $secure = $null }
    [GC]::Collect()

    Write-Host "`nEnvironment restored: $($ManagedVars.Count) variables returned to their previous values." -ForegroundColor DarkGray
    Write-Host 'Secrets cleared from memory.' -ForegroundColor DarkGray
}

exit $exitCode
