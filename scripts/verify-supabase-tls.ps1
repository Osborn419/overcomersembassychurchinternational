<#
.SYNOPSIS
    Verify that OECI can reach Supabase over verified TLS, using the Supabase CA.

.DESCRIPTION
    A read-only pre-flight for the production database connection. It proves the
    single remaining unverified link in the OECI deployment: that Supabase's
    session pooler presents a certificate chaining to prod-ca-2021.crt, and that
    the application's TLS configuration accepts it with verification ON.

    What it does:
      1. Reads the Supabase CA certificate from disk (default: the Downloads copy).
      2. Prompts for the database password with a hidden secure prompt, so the
         password is never echoed, never placed on a command line, and never
         written to shell history.
      3. Builds the session-pooler connection string in memory.
      4. Runs `npm run db:preflight`, which issues only READ-ONLY statements.
      5. Restores every environment variable it touched, and wipes the secrets.

    What it deliberately does NOT do:
      • No writes of any kind. `db:preflight` is configured to refuse anything
        outside its read-only statement allow-list. It never runs migrations.
      • No sslmode/ssl parameter in the connection string. TLS is controlled by
        the application (src/lib/env.ts), and any such parameter in the URL would
        either be rejected outright or silently override the CA. DB_SSL_CA is the
        supported way to trust a private CA.
      • No verification bypass. DB_SSL_NO_VERIFY is explicitly cleared here, and
        the application ignores it anyway once deployment evidence is present.

    Exit codes:
      0  preflight reported READY and the CA was accepted
      1  preflight reported NOT READY (read the output for which check failed)
      2  a precondition failed (missing certificate, unreadable repo, etc.)

.EXAMPLE
    # From the repository root:
    powershell -ExecutionPolicy Bypass -File .\scripts\verify-supabase-tls.ps1

.EXAMPLE
    # Different certificate location:
    .\scripts\verify-supabase-tls.ps1 -CaPath 'D:\certs\prod-ca-2021.crt'
#>

[CmdletBinding()]
param(
    # Supabase's CA certificate. Defaults to the copy already downloaded.
    [string]$CaPath = 'C:\Users\DELL\Downloads\prod-ca-2021.crt',

    # Session pooler endpoint. Session mode uses port 5432; the transaction
    # pooler on 6543 does not support the prepared statements this driver uses.
    [string]$DbHost = 'aws-0-eu-west-1.pooler.supabase.com',
    [int]$DbPort = 5432,
    [string]$DbName = 'postgres',
    [string]$DbUser = 'postgres.afgjvlxvcxezjbodyumo',

    # Canonical production origin, as configured in Vercel.
    [string]$SiteUrl = 'https://overcomers-embassy-church.vercel.app'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Every variable this script sets. Captured up-front, restored in `finally`.
$ManagedVars = @(
    'DB_SSL_CA',
    'DATABASE_URL',
    'DB_DRIVER',
    'DB_SSL_NO_VERIFY',
    'NODE_ENV',
    'NEXT_PUBLIC_SITE_URL'
)

function Write-Step { param([string]$Message) Write-Host "`n==> $Message" -ForegroundColor Cyan }
function Write-Ok   { param([string]$Message) Write-Host "    [ok]   $Message" -ForegroundColor Green }
function Write-Info { param([string]$Message) Write-Host "    $Message" }
function Write-Warn { param([string]$Message) Write-Host "    [warn] $Message" -ForegroundColor Yellow }

# ---------------------------------------------------------------- preconditions

Write-Host "OECI — Supabase TLS verification (read only)" -ForegroundColor White

Write-Step 'Checking preconditions'

if (-not (Test-Path -LiteralPath $CaPath -PathType Leaf)) {
    Write-Host "`nCannot find the certificate at:`n  $CaPath" -ForegroundColor Red
    Write-Host "Download prod-ca-2021.crt from the Supabase dashboard (Settings > Database),"
    Write-Host "or pass its location with -CaPath 'C:\path\to\prod-ca-2021.crt'."
    exit 2
}
Write-Ok "certificate found: $CaPath"

# Locate the repository root relative to this script (scripts/.. ).
$repoRoot = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'package.json') -PathType Leaf)) {
    Write-Host "`nThis script must live in the repository's scripts/ directory." -ForegroundColor Red
    exit 2
}
Set-Location -LiteralPath $repoRoot
Write-Ok "repository root: $repoRoot"

if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'node_modules') -PathType Container)) {
    Write-Host "`nnode_modules is missing. Run 'npm.cmd install' first." -ForegroundColor Red
    exit 2
}
Write-Ok 'dependencies installed'

# `db:preflight` runs Node with --experimental-strip-types, which needs Node >= 22.6.
$nodeVersionRaw = (& node --version) 2>$null
if (-not $nodeVersionRaw) {
    Write-Host "`nnode is not on PATH. Install Node 22 or newer, then re-run." -ForegroundColor Red
    exit 2
}
$nodeMajor = [int](($nodeVersionRaw -replace '^v', '') -split '\.')[0]
if ($nodeMajor -lt 22) {
    Write-Host "`nNode $nodeVersionRaw is too old: db:preflight needs Node 22 or newer." -ForegroundColor Red
    Write-Host 'Install Node 22 LTS, then re-run.'
    exit 2
}
Write-Ok "node $nodeVersionRaw"

# Windows PowerShell 5.1 ships without the TLS 1.2 default that npm and Node need.
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
} catch {
    Write-Warn 'could not raise the .NET TLS default; continuing'
}

# --------------------------------------------------------------------- the CA

Write-Step 'Loading the certificate'

$caPem = [IO.File]::ReadAllText($CaPath)
if ($caPem -notmatch '-----BEGIN CERTIFICATE-----') {
    Write-Host "`n$CaPath does not contain a PEM certificate." -ForegroundColor Red
    Write-Host 'Expected the file Supabase provides, beginning with -----BEGIN CERTIFICATE-----.'
    exit 2
}
# Normalise CRLF to LF so the multi-block PEM survives the trip through the
# environment into Node unchanged.
$caPem = $caPem -replace "`r`n", "`n"
$caBlocks = ([regex]::Matches($caPem, '-----BEGIN CERTIFICATE-----')).Count
Write-Ok "parsed $caBlocks certificate block(s) from the file"

# ------------------------------------------------------------ environment

Write-Step 'Saving the current environment'

$saved = @{}
foreach ($name in $ManagedVars) {
    $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}
$ptr = [IntPtr]::Zero
$secure = $null
$exitCode = 1

try {
    # ------------------------------------------------------------- password
    Write-Step 'Database password'
    Write-Info "Enter the password for '$DbUser'."
    Write-Info 'It is hidden as you type, used in memory only, never printed, and wiped afterwards.'

    $secure = Read-Host -AsSecureString -Prompt 'Supabase database password'
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)

    if ([string]::IsNullOrEmpty($plainPassword)) {
        Write-Host "`nNo password entered; nothing was attempted." -ForegroundColor Red
        exit 2
    }
    Write-Ok 'password captured (not displayed, not logged)'

    # ------------------------------------------------------- configuration
    Write-Step 'Configuring the environment for this process only'

    # Percent-encode the credentials so characters such as @ : / ? # % & cannot
    # corrupt the URL. Node's pg client percent-decodes them again.
    $encodedUser = [Uri]::EscapeDataString($DbUser)
    $encodedPass = [Uri]::EscapeDataString($plainPassword)

    # Note the absence of any sslmode/ssl/sslrootcert query parameter: TLS comes
    # from DB_SSL_CA alone, which is what the application validates.
    $env:DATABASE_URL = "postgresql://${encodedUser}:${encodedPass}@${DbHost}:${DbPort}/${DbName}"

    $env:DB_SSL_CA            = $caPem
    $env:NODE_ENV             = 'production'
    $env:DB_DRIVER            = 'postgres'
    $env:NEXT_PUBLIC_SITE_URL = $SiteUrl

    # Verification must never be bypassed. Clear it in case it was set ambiently.
    Remove-Item Env:\DB_SSL_NO_VERIFY -ErrorAction SilentlyContinue

    # Drop the plaintext password from managed memory before handing over.
    Remove-Variable plainPassword -ErrorAction SilentlyContinue
    [GC]::Collect()
    [GC]::WaitForPendingFinalizers()

    Write-Ok "DATABASE_URL set for ${DbHost}:${DbPort}/${DbName} (credentials not printed)"
    Write-Ok 'DB_SSL_CA set'
    Write-Ok 'NODE_ENV=production, DB_DRIVER=postgres'
    Write-Ok "NEXT_PUBLIC_SITE_URL=$SiteUrl"
    Write-Ok 'DB_SSL_NO_VERIFY cleared (verification cannot be bypassed)'

    # ------------------------------------------------------------ preflight
    Write-Step 'Running the read-only preflight (npm.cmd run db:preflight)'
    Write-Info 'Every statement it issues is on a read-only allow-list. Nothing is written.'

    & npm.cmd run db:preflight
    $exitCode = $LASTEXITCODE

    if ($null -eq $exitCode) { $exitCode = 1 }

    Write-Host ''
    if ($exitCode -eq 0) {
        Write-Host 'RESULT: READY — Supabase accepted the connection over verified TLS.' -ForegroundColor Green
        Write-Host '        prod-ca-2021.crt was used to verify the server certificate.' -ForegroundColor Green
    } else {
        Write-Host "RESULT: NOT READY (exit code $exitCode)." -ForegroundColor Red
        Write-Host '        Read section 2 "Transport security" in the output above:'
        Write-Host '          · "TLS is enabled with certificate verification ON" + a non-zero'
        Write-Host '            certificate count means the CA was accepted.'
        Write-Host '          · SELF_SIGNED_CERT_IN_CHAIN / unable to verify the first'
        Write-Host '            certificate means DB_SSL_CA did not reach Node.'
        Write-Host '          · "Refusing to start" means the URL carried an ssl parameter.'
    }
}
catch {
    Write-Host "`nThe verification could not complete: $($_.Exception.Message)" -ForegroundColor Red
    $exitCode = 2
}
finally {
    # ------------------------------------------------------------- restore
    # Runs on success, failure, Ctrl+C, or throw. Environment variables never
    # leak past this script, and the secret values are cleared from memory.
    foreach ($name in $ManagedVars) {
        [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process')
    }
    Remove-Item Env:\DATABASE_URL, Env:\DB_SSL_CA, Env:\DB_SSL_NO_VERIFY -ErrorAction SilentlyContinue
    Remove-Variable caPem, encodedPass, encodedUser -ErrorAction SilentlyContinue

    if ($ptr -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
        $ptr = [IntPtr]::Zero
    }
    if ($null -ne $secure) {
        $secure.Dispose()
        $secure = $null
    }
    [GC]::Collect()

    Write-Host "`nEnvironment restored: all $($ManagedVars.Count) variables returned to their previous values;"
    Write-Host 'secrets cleared from memory. Nothing was written to the database.'
}

exit $exitCode
