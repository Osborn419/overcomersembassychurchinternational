<#
.SYNOPSIS
    One operator command for the OECI production database backup.

.DESCRIPTION
    Runs the whole backup chain in a single, ordered, fail-closed sequence:

      1. preflight   - tools, certificate, TLS verify-full connection, project identity,
                       free space, and a destination that is not the repository;
      2. dump+encrypt - pg_dump's custom-format bytes are piped straight into
                       7-Zip (AES-256, encrypted headers). No plaintext dump
                       file ever exists on disk;
      3. checksum    - SHA-256 written beside the archive and re-computed;
      4. verify      - a deliberately wrong passphrase must be REJECTED, the real
                       passphrase must open the archive, and 7-Zip must pass its
                       integrity test;
      5. restore     - the archive is decrypted to a dump file in this run's work
                       folder (owner-only access), checked for the PGDMP signature,
                       restored into a disposable local cluster, and the dump file is
                       deleted on every path (see docs/OPERATIONS.md, Residual risks);
      6. compare     - table set, row counts, per-table row digests, RLS flags,
                       client-role privileges, policies, constraints, sequences and
                       the migration ledger, source against restore;
      7. report      - a JSON and a Markdown report with the evidence, and blank
                       fields for the operator's sign-off.

    This is the Windows PowerShell 5.1 procedure. It is written for the operator's
    machine: Windows 11, PowerShell 5.1, PostgreSQL 17 client and server binaries,
    and 7-Zip with AES support.

    TLS is never relaxed. The connection uses PGSSLMODE=verify-full with the
    Supabase root CA, on port 5432 (session mode). Port 6543 is refused: the
    transaction pooler cannot hold the snapshot pg_dump needs. When the direct
    endpoint is unreachable (IPv6-only resolution), use -Profile pooler, which is
    the shared session pooler on aws-0-<region>.pooler.supabase.com with the login
    user postgres.<project-ref>.

    Secrets: the database password and the archive passphrase are read with
    Read-Host -AsSecureString, are never echoed, are never written to a file, and
    are cleared from the process environment before the run ends. For unattended
    runs they may be supplied through OECI_DB_PASSWORD and
    OECI_ARCHIVE_PASSPHRASE, which is less safe because an environment variable is
    visible to the same user's other processes; the interactive prompt is the
    recommended path. 7-Zip requires the passphrase as a command-line argument;
    that is a known limitation of 7z.exe and is recorded in the report.

    The archive is kept. Nothing here deletes a previous archive. The disposable
    restore database is deleted only after it is proven stopped.

    Destination: -Destination, else OECI_BACKUP_DIR, else C:\OECI\backups. A
    destination on the system drive is NOT a resilient backup on its own; the run
    records independentStorage = false and says so, unless -AllowSystemDrive is
    passed (which only silences the prompt, never the report field). Copy the
    archive and its .sha256 to independent storage before treating it as a backup.

.PARAMETER Mode
    Backup  - dump, encrypt, checksum and verify the archive.
    Verify  - checksum, wrong-passphrase rejection, integrity test on -Archive
              (or the newest archive in the destination).
    Restore - restore -Archive into a disposable cluster and compare with the source.
    All     - everything, in order. The default.

.PARAMETER Profile
    auto (default: direct if it resolves, else the session pooler), direct, or pooler.

.PARAMETER Drill
    Runs the identical pipeline against a locally created synthetic cluster instead
    of Supabase. No certificate, no password, no network. This is the self-test: if
    the drill passes, the code path the production run uses is proven on this
    machine.

.PARAMETER IncludeRowCounts
    Adds the per-table row counts to the report. Without it the report carries only
    the aggregate row count and the match results, so a shared report does not
    disclose the size of member, giving or contact tables.

.EXAMPLE
    # The normal run: backup, verify, restore, compare, report.
    powershell -ExecutionPolicy Bypass -File .\scripts\backup-production.ps1 -Destination 'C:\OECI\backups' -AllowSystemDrive

.EXAMPLE
    # Prove the script itself on this machine, with no credentials and no network.
    powershell -ExecutionPolicy Bypass -File .\scripts\backup-production.ps1 -Drill

.EXAMPLE
    # Restore yesterday's archive and compare it with production.
    powershell -ExecutionPolicy Bypass -File .\scripts\backup-production.ps1 -Mode Restore -Archive 'C:\OECI\backups\oeci-public-20261225T220000Z.7z'

.NOTES
    Exit codes:
      0  every requested stage passed and the reports were written
      2  a precondition failed; nothing was written or dumped
      3  the dump or the encryption failed; no valid archive exists
      4  archive verification failed (checksum, encryption or integrity)
      5  restore or comparison failed; the archive is not proven restorable
      6  cleanup failed; a temporary cluster was kept and is named
      7  the run passed but the report could not be written
#>
[CmdletBinding()]
param(
    [ValidateSet('Backup', 'Verify', 'Restore', 'All')]
    [string]$Mode = 'All',

    [ValidateSet('auto', 'direct', 'pooler')]
    [string]$Profile = 'auto',

    [string]$ProjectRef = '',

    [string]$PoolerHost = '',

    [string]$DirectHost = '',

    [string]$Destination = '',

    [string]$CaPath = '',

    [string]$PgBin = '',

    [string]$SevenZip = '',

    [string]$Archive = '',

    [int]$RestorePort = 55440,

    [string]$WorkRoot = '',

    [string]$ReportPath = '',

    [switch]$Drill,

    [switch]$KeepRestoreCluster,

    [switch]$AllowSystemDrive,

    [switch]$IncludeRowCounts
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

# ------------------------------------------------------------------ exit codes
$script:ExitCode = 1
$script:Stage = 'preflight'

# Set-OwnerOnlyFile comes from backup-verify.ps1, dot-sourced below, so that the
# Stage 0 rehearsal and the production backup protect the decrypted dump the
# same way. It is only ever called after that dot-source has run.

function Stop-Run {
    param(
        [Parameter(Mandatory)][int]$Code,
        [Parameter(Mandatory)][string]$Message
    )
    $script:ExitCode = $Code
    throw $Message
}

function Write-Head {
    param([Parameter(Mandatory)][string]$Text)
    Write-Host ''
    Write-Host ('== ' + $Text) -ForegroundColor Cyan
}

function Write-Step {
    param([Parameter(Mandatory)][string]$Text)
    Write-Host ('   ' + $Text)
}

function Write-Pass {
    param([Parameter(Mandatory)][string]$Text)
    Write-Host ('   PASS ' + $Text) -ForegroundColor Green
}

function Write-Note {
    param([Parameter(Mandatory)][string]$Text)
    Write-Host ('   NOTE ' + $Text) -ForegroundColor Yellow
}

function Get-Prop {
    <# Reads a property that may be absent, so StrictMode 2.0 cannot turn a
       missing optional field into a crash in the report path. #>
    param(
        [Parameter(Mandatory)][object]$Object,
        [Parameter(Mandatory)][string]$Name,
        $Default = $null
    )
    if ($null -eq $Object) { return $Default }
    $property = $Object.PSObject.Properties[$Name]
    if ($null -eq $property) { return $Default }
    return $property.Value
}

function Write-ReportFile {
    <#
      Writes generated content as UTF-8 without a BOM, identically on Windows
      PowerShell 5.1 and PowerShell 7. Set-Content cannot be used with the UTF8
      encoding name: that writes a BOM on 5.1 and none on 7, so the same report
      would differ by interpreter.
    #>
    param(
        [Parameter(Mandatory)][string]$Path,
        [Parameter(Mandatory)][string]$Text
    )
    $encoding = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($Path, $Text, $encoding)
}

function Get-Sha256 {
    <# Get-FileHash exists in 5.1 but has no -LiteralPath there; this avoids the
       wildcard expansion entirely and behaves the same on PowerShell 7. #>
    param([Parameter(Mandatory)][string]$Path)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $stream = [System.IO.File]::OpenRead($Path)
    try {
        $bytes = $sha.ComputeHash($stream)
    }
    finally {
        $stream.Dispose()
        $sha.Dispose()
    }
    return ([System.BitConverter]::ToString($bytes) -replace '-', '')
}

function ConvertFrom-SecureStringPlain {
    param([Parameter(Mandatory)][Security.SecureString]$Secure)
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
    try {
        return [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    }
    finally {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

function Resolve-Tool {
    param(
        [Parameter(Mandatory)][string]$Path,
        [Parameter(Mandatory)][string]$What
    )
    if (-not (Test-Path -LiteralPath $Path)) {
        Stop-Run -Code 2 -Message ("$What not found at $Path. Pass its location, or install the component.")
    }
    return (Resolve-Path -LiteralPath $Path).ProviderPath
}

function Invoke-PsqlTarget {
    <#
      Runs one query against a target and returns its lines. psql is invoked with
      -X (ignore psqlrc), -q, -A -t (unaligned, tuples only) and
      ON_ERROR_STOP=1, so a SQL error is an exit code and never a silently empty
      result. The password travels in the process environment for the duration of
      the call only, and every variable it touched is restored afterwards.

      Row shape is NOT asserted here: a query that must produce exactly one row
      goes through Get-SingleRow from backup-verify.ps1, which fails closed on
      zero or several rows. -NoRowCheck marks a call site that compares whole
      result sets instead.
    #>
    param(
        [Parameter(Mandatory)][object]$Target,
        [Parameter(Mandatory)][string]$Query,
        [switch]$NoRowCheck
    )

    $saved = @{
        PGPASSWORD        = $env:PGPASSWORD
        PGSSLMODE         = $env:PGSSLMODE
        PGSSLROOTCERT     = $env:PGSSLROOTCERT
        PGCONNECT_TIMEOUT = $env:PGCONNECT_TIMEOUT
    }

    try {
        if ($Target.Remote) {
            $env:PGSSLMODE = 'verify-full'
            $env:PGSSLROOTCERT = $Target.CaPath
        }
        else {
            $env:PGSSLMODE = 'disable'
            Remove-Item Env:PGSSLROOTCERT -ErrorAction SilentlyContinue
        }
        if ([string]::IsNullOrEmpty($Target.Password)) {
            Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
        }
        else {
            $env:PGPASSWORD = $Target.Password
        }
        $env:PGCONNECT_TIMEOUT = '20'

        $previousPreference = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try {
            $output = @(& $Psql -h $Target.Host -p $Target.Port -U $Target.User -d $Target.Database -X -q -A -t -v ON_ERROR_STOP=1 -c $Query 2>&1)
            $code = $LASTEXITCODE
        }
        finally {
            $ErrorActionPreference = $previousPreference
        }
        if ($code -ne 0) {
            $first = @($output | Select-Object -First 3) -join ' '
            throw ('A query against ' + $Target.Label + ' failed (psql exit ' + $code + '): ' + $first)
        }
        return $output
    }
    finally {
        foreach ($name in @('PGPASSWORD', 'PGSSLMODE', 'PGSSLROOTCERT', 'PGCONNECT_TIMEOUT')) {
            $value = $saved[$name]
            if ([string]::IsNullOrEmpty($value)) {
                Remove-Item ('Env:' + $name) -ErrorAction SilentlyContinue
            }
            else {
                Set-Item ('Env:' + $name) $value
            }
        }
    }
}

function Invoke-Local {
    <#
      Runs a client tool against a loopback cluster without TLS and without the
      production password.

      This matters on the owner's machine: if PGSSLMODE is set to verify-full in
      their profile (as the production instructions suggest), a plain createdb or
      psql against 127.0.0.1 would try a TLS handshake with a server that has no
      certificate and fail. The environment is restored afterwards, whatever happens.
    #>
    param(
        [Parameter(Mandatory)][string]$FilePath,
        [string[]]$Arguments = @(),
        [Parameter(Mandatory)][string]$What
    )
    $saved = @{
        PGSSLMODE     = $env:PGSSLMODE
        PGSSLROOTCERT = $env:PGSSLROOTCERT
        PGPASSWORD    = $env:PGPASSWORD
    }
    try {
        $env:PGSSLMODE = 'disable'
        Remove-Item Env:PGSSLROOTCERT -ErrorAction SilentlyContinue
        Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
        $null = & $FilePath @Arguments
        $code = $LASTEXITCODE
    }
    finally {
        foreach ($name in @('PGSSLMODE', 'PGSSLROOTCERT', 'PGPASSWORD')) {
            $value = $saved[$name]
            if ([string]::IsNullOrEmpty($value)) { Remove-Item ('Env:' + $name) -ErrorAction SilentlyContinue }
            else { Set-Item ('Env:' + $name) $value }
        }
    }
    if ($code -ne 0) { Stop-Run -Code 5 -Message ($What + ' failed (exit ' + $code + ').') }
    return $code
}

$IsWindowsHost = $true
if ($null -ne (Get-Variable -Name IsWindows -ErrorAction SilentlyContinue)) {
    $IsWindowsHost = [bool]$IsWindows
}

# -------------------------------------------------------------- configuration
# libpq reads a set of variables from the user's profile. They are cleared here so a
# stray PGOPTIONS, service file or TLS setting cannot change what this run does; each
# call then sets exactly what it needs.
foreach ($name in @('PGOPTIONS', 'PGSERVICEFILE', 'PGSERVICE', 'PGREQUIRESSL', 'PGGSSENCMODE')) {
    Remove-Item ('Env:' + $name) -ErrorAction SilentlyContinue
}
if ([string]::IsNullOrEmpty($ProjectRef)) { $ProjectRef = $env:OECI_PROJECT_REF }
if ([string]::IsNullOrEmpty($ProjectRef)) { $ProjectRef = 'afgjvlxvcxezjbodyumo' }

if ([string]::IsNullOrEmpty($PoolerHost)) { $PoolerHost = $env:OECI_POOLER_HOST }
if ([string]::IsNullOrEmpty($PoolerHost)) { $PoolerHost = 'aws-0-eu-west-1.pooler.supabase.com' }

if ([string]::IsNullOrEmpty($PgBin)) { $PgBin = $env:OECI_PG_BIN }
if ([string]::IsNullOrEmpty($PgBin)) {
    if ($IsWindowsHost) { $PgBin = 'C:\Program Files\PostgreSQL\17\bin' }
    else { $PgBin = '/usr/lib/postgresql/16/bin' }
}

if ([string]::IsNullOrEmpty($SevenZip)) { $SevenZip = $env:OECI_SEVENZIP }
if ([string]::IsNullOrEmpty($SevenZip)) {
    if ($IsWindowsHost) { $SevenZip = 'C:\Program Files\7-Zip\7z.exe' }
    else { $SevenZip = '/usr/bin/7z' }
}

if ([string]::IsNullOrEmpty($CaPath)) { $CaPath = $env:OECI_CA_PATH }
if ([string]::IsNullOrEmpty($CaPath)) {
    if ($IsWindowsHost) { $CaPath = 'C:\oeci-backup\prod-ca-2021.crt' }
    else { $CaPath = '' }
}

if ([string]::IsNullOrEmpty($Destination)) { $Destination = $env:OECI_BACKUP_DIR }
if ([string]::IsNullOrEmpty($Destination)) {
    if ($IsWindowsHost) {
        if ([string]::IsNullOrEmpty($env:SystemDrive)) { $Destination = 'C:\OECI\backups' }
        else { $Destination = (Join-Path ($env:SystemDrive + '\') 'OECI\backups') }
    }
    else { $Destination = (Join-Path $HOME 'oeci-backups') }
}

if ([string]::IsNullOrEmpty($WorkRoot)) {
    $WorkRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('oeci-restore-' + [System.Guid]::NewGuid().ToString('N').Substring(0, 8))
}

$RestoreData = Join-Path $WorkRoot 'restore'
$RestoreLog = Join-Path $RestoreData 'postgres.log'
$RestoreDatabase = 'oeci_restore'
# Tool logs for this run only. The name is unique, so cleanup can remove exactly this
# folder and nothing else under a -WorkRoot the operator chose.
$ToolLogDir = Join-Path $WorkRoot ('tool-logs-' + [System.Guid]::NewGuid().ToString('N').Substring(0, 8))

# ------------------------------------------------------------- the libraries
# Comparing query results, where PowerShell's array unrolling has bitten before,
# and stopping/removing a cluster safely, both live in files with their own
# tests. They are used here rather than reimplemented.
foreach ($library in @('backup-verify.ps1', 'backup-cluster-cleanup.ps1', 'backup-restore-prep.ps1')) {
    $path = Join-Path $PSScriptRoot $library
    if (-not (Test-Path -LiteralPath $path)) {
        Write-Host ("Missing $library next to this script: $path")
        exit 2
    }
    . $path
}

# ------------------------------------------------------------------ preflight
Write-Host ''
Write-Host 'OECI production backup' -ForegroundColor White
Write-Host ('mode: ' + $Mode + '   profile: ' + $Profile + '   drill: ' + $Drill.IsPresent)
Write-Host ('powershell: ' + $PSVersionTable.PSVersion.ToString() + ' (' + $PSVersionTable.PSEdition + ')')

# Fixed before the work starts: the report path uses them even when the run
# stops in preflight, and StrictMode 2.0 turns an unset variable into a crash.
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
$clusters = @()

$result = [pscustomobject]@{
    tool             = 'scripts/backup-production.ps1'
    mode             = $Mode
    drill            = [bool]$Drill.IsPresent
    startedAtUtc     = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    finishedAtUtc    = $null
    project          = $null
    archive          = $null
    verification     = $null
    restore          = $null
    comparison       = $null
    cleanup          = $null
    destination      = $null
    tools            = $null
    previousArchive  = $null
    independentStorage = $false
    passphraseOnCommandLine = $true
    checks           = New-Object System.Collections.ArrayList
    failure          = $null
    operatorSignOff  = [pscustomobject]@{ name = ''; dateUtc = ''; note = '' }
}

function Add-Check {
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)][bool]$Ok,
        [string]$Detail = ''
    )
    [void]$result.checks.Add([pscustomobject]@{ name = $Name; ok = $Ok; detail = $Detail })
    if ($Ok) { Write-Pass ($Name + $(if ($Detail -ne '') { ' - ' + $Detail } else { '' })) }
    else { Write-Host ('   FAIL ' + $Name + ' - ' + $Detail) -ForegroundColor Red }
}

# Everything from here on is inside one try/catch/finally: a preflight refusal
# must end with its own exit code and a written report, not with an unhandled
# error and no evidence. The catch is where a stopped stage is recorded, and the
# finally is where the disposable cluster is always cleaned up.
try {

# Destination: created if missing, refused inside the repository, and never
# allowed to overwrite a previous archive.
if (-not (Test-Path -LiteralPath $Destination)) {
    try {
        $null = New-Item -ItemType Directory -Path $Destination -Force -ErrorAction Stop
    }
    catch {
        Stop-Run -Code 2 -Message ("Could not create the destination $Destination. Choose a writable directory with -Destination.")
    }
}
$Destination = (Resolve-Path -LiteralPath $Destination).ProviderPath

$repoMarker = $PSScriptRoot
$insideRepo = $false
$probeDir = $Destination
for ($i = 0; $i -lt 8; $i++) {
    if (Test-Path -LiteralPath (Join-Path $probeDir '.git')) { $insideRepo = $true }
    $parent = Split-Path -Parent $probeDir
    if ([string]::IsNullOrEmpty($parent) -or $parent -eq $probeDir) { break }
    $probeDir = $parent
}
if ($insideRepo) {
    # Stop here rather than through Stop-Run: the reason a run stops is normally
    # written into the destination as evidence, and this destination is exactly
    # the one that must not be written to.
    Write-Host ''
    Write-Host ("BACKUP REFUSED: the destination $Destination is inside a git repository. A backup must never be committed or synced with source code. Choose a directory outside it.") -ForegroundColor Red
    exit 2
}

# The restore step writes the decrypted dump under WorkRoot, so WorkRoot must not be inside a
# git repository either: a plaintext dump must never sit in a source tree.
$workInsideRepo = $false
$workProbe = $WorkRoot
for ($i = 0; $i -lt 8; $i++) {
    if (Test-Path -LiteralPath (Join-Path $workProbe '.git')) { $workInsideRepo = $true }
    $workParent = Split-Path -Parent $workProbe
    if ([string]::IsNullOrEmpty($workParent) -or $workParent -eq $workProbe) { break }
    $workProbe = $workParent
}
if ($workInsideRepo) {
    Write-Host ''
    Write-Host ("BACKUP REFUSED: the work folder $WorkRoot is inside a git repository. The restore step writes a decrypted dump there, so it must be outside any repository. Choose a -WorkRoot outside it.") -ForegroundColor Red
    exit 2
}

$onSystemDrive = $false
if ($IsWindowsHost) {
    $root = [System.IO.Path]::GetPathRoot($Destination)
    if ($root.TrimEnd('\') -ieq $env:SystemDrive.TrimEnd('\')) { $onSystemDrive = $true }
}
$result.destination = [pscustomobject]@{
    path              = $Destination
    systemDrive       = $onSystemDrive
    independentStorage = (-not $onSystemDrive)
}
$result.independentStorage = (-not $onSystemDrive)

# Previous archives are never touched. Their age is recorded because a backup nobody
# has replaced in a week is usually a job that stopped running.
$existingArchives = @(Get-ChildItem -LiteralPath $Destination -Filter '*.7z' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending)
if ($existingArchives.Count -gt 0) {
    $newest = $existingArchives[0]
    $ageDays = [Math]::Round(((Get-Date) - $newest.LastWriteTime).TotalDays, 1)
    $result.previousArchive = [pscustomobject]@{ name = $newest.Name; writtenAt = $newest.LastWriteTime.ToString('yyyy-MM-ddTHH:mm:ss'); ageDays = $ageDays; count = $existingArchives.Count }
    Write-Step ('previous archive: ' + $newest.Name + ' (' + $ageDays + ' day(s) old; ' + $existingArchives.Count + ' kept)')
    if ($ageDays -gt 7) { Write-Note 'The newest archive is more than a week old. Nothing is deleted here; just be aware of how much would be lost.' }
}

if ($onSystemDrive) {
    Write-Note 'The destination is on the system drive. The archive is real, but it is not an independent copy.'
    Write-Note 'Copy the .7z and its .sha256 to separate storage (external disk, or a cloud folder) before calling this a resilient backup.'
    if (-not $AllowSystemDrive -and -not $Drill.IsPresent) {
        Stop-Run -Code 2 -Message ('Refusing a system-drive destination without -AllowSystemDrive. Pass it to back up to ' + $Destination + ' anyway, or set -Destination to separate storage.')
    }
}

# --------------------------------------------------------------- the archive
if ([string]::IsNullOrEmpty($Archive)) {
    if ($Drill.IsPresent) { $Archive = Join-Path $Destination ('oeci-drill-' + $stamp + '.7z') }
    else { $Archive = Join-Path $Destination ('oeci-public-' + $stamp + '.7z') }
}
if ($Mode -eq 'Verify' -or $Mode -eq 'Restore') {
    if ([string]::IsNullOrEmpty($Archive) -or -not (Test-Path -LiteralPath $Archive)) {
        $candidates = @(Get-ChildItem -LiteralPath $Destination -Filter '*.7z' | Sort-Object LastWriteTime -Descending)
        if ($candidates.Count -eq 0) { Stop-Run -Code 2 -Message ('No archive was given and none exists in ' + $Destination + '.') }
        $Archive = $candidates[0].FullName
        Write-Step ('Using the newest archive: ' + $Archive)
    }
}
if (($Mode -eq 'Verify' -or $Mode -eq 'Restore') -and (Test-Path -LiteralPath $Archive)) {
    $existing = Get-Item -LiteralPath $Archive
    $result.archive = [pscustomobject]@{
        path = $Archive; bytes = $existing.Length; sha256 = ''; dumpExit = $null; zipExit = $null
        cipher = '7z AES-256 with encrypted headers'
    }
}
if ((Test-Path -LiteralPath $Archive) -and ($Mode -eq 'Backup' -or $Mode -eq 'All')) {
    Stop-Run -Code 2 -Message ('An archive already exists at ' + $Archive + '. Nothing is overwritten; rerun in a second, or choose another destination.')
}

if (-not $Drill.IsPresent) {
    # Certificate checks come first because they need nothing but the file: a
    # missing or wrong CA must stop the run before a single tool is resolved or a
    # password is asked for.
    if ([string]::IsNullOrEmpty($CaPath)) {
        Stop-Run -Code 2 -Message 'No Supabase CA certificate given. Pass -CaPath or set OECI_CA_PATH. TLS is never relaxed.'
    }
    if (-not (Test-Path -LiteralPath $CaPath)) {
        Stop-Run -Code 2 -Message ("The CA certificate is not at $CaPath. Download it from Project Settings, Database, SSL Configuration.")
    }
    $firstLine = (Get-Content -LiteralPath $CaPath -TotalCount 1)
    if ($firstLine -notmatch 'BEGIN CERTIFICATE') {
        Stop-Run -Code 2 -Message ("$CaPath is not a PEM certificate. Do not continue with an unverified connection.")
    }
}

$exeSuffix = ''
if ($IsWindowsHost) { $exeSuffix = '.exe' }
$Psql       = Resolve-Tool -Path (Join-Path $PgBin ('psql' + $exeSuffix)) -What 'psql'
$PgDump     = Resolve-Tool -Path (Join-Path $PgBin ('pg_dump' + $exeSuffix)) -What 'pg_dump'
$PgRestorePath = Resolve-Tool -Path (Join-Path $PgBin ('pg_restore' + $exeSuffix)) -What 'pg_restore'
$PgCtl      = Resolve-Tool -Path (Join-Path $PgBin ('pg_ctl' + $exeSuffix)) -What 'pg_ctl'
$InitDb     = Resolve-Tool -Path (Join-Path $PgBin ('initdb' + $exeSuffix)) -What 'initdb'
$CreateDb   = Resolve-Tool -Path (Join-Path $PgBin ('createdb' + $exeSuffix)) -What 'createdb'
$SevenZip   = Resolve-Tool -Path $SevenZip -What '7-Zip'

# The versions belong in the report: a restore that worked with one client and not
# another is a question the operator should be able to answer later.
function Get-ToolVersion {
    <#
      The first non-blank line of a tool's own version output. 7-Zip's 'i' output
      opens with a blank line, so taking the first line returned an empty version.
      The run is bounded, and an unreadable answer is reported as such.
    #>
    param(
        [Parameter(Mandatory)][string]$FilePath,
        [Parameter(Mandatory)][string[]]$Arguments,
        [Parameter(Mandatory)][string]$Pattern
    )
    try {
        $probe = Invoke-CapturedProcess -FilePath $FilePath -Arguments $Arguments -TimeoutSeconds 30
    }
    catch {
        return ('not reported (' + $_.Exception.Message + ')')
    }
    $lines = @(([string]$probe.Output) -split '\r?\n' | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne '' })
    $match = @($lines | Where-Object { $_ -match $Pattern })
    if ($match.Count -gt 0) { return [string]$match[0] }
    if ($lines.Count -gt 0) { return [string]$lines[0] }
    return 'not reported (no output)'
}

$pgDumpVersion = Get-ToolVersion -FilePath $PgDump -Arguments @('--version') -Pattern 'pg_dump'
$pgRestoreVersion = Get-ToolVersion -FilePath $PgRestorePath -Arguments @('--version') -Pattern 'pg_restore'
$psqlVersion = Get-ToolVersion -FilePath $Psql -Arguments @('--version') -Pattern 'psql'
$sevenZipVersion = Get-ToolVersion -FilePath $SevenZip -Arguments @('i') -Pattern '7-Zip'
$result.tools = [pscustomobject]@{
    pgDump = $pgDumpVersion; pgRestore = $pgRestoreVersion; psql = $psqlVersion; sevenZip = $sevenZipVersion
}
Write-Step ('pg_dump:  ' + $pgDumpVersion)
Write-Step ('7-Zip:    ' + $sevenZipVersion)

# ---------------------------------------------------------------- the targets
$source = $null
$sourceTarget = $null
$restoreTarget = $null
$clusters = @()

if ($Drill.IsPresent) {
    # Synthetic source cluster on loopback. No network, no certificate, no password.
    Write-Head '0. Drill: building a synthetic source cluster'
    $fixture = Join-Path $PSScriptRoot 'sql\backup-rehearsal-fixture.sql'
    if (-not (Test-Path -LiteralPath $fixture)) { $fixture = Join-Path $PSScriptRoot 'sql/backup-rehearsal-fixture.sql' }
    if (-not (Test-Path -LiteralPath $fixture)) { Stop-Run -Code 2 -Message 'The drill fixture scripts/sql/backup-rehearsal-fixture.sql is missing.' }

    $sourceData = Join-Path $WorkRoot 'source'
    $sourcePort = $RestorePort + 1
    $sourceCluster = [pscustomobject]@{ Name = 'source'; DataDir = $sourceData; Port = $sourcePort; LogFile = (Join-Path $sourceData 'postgres.log'); Started = $false }
    $clusters = @($sourceCluster)

    $toolLogs = $ToolLogDir

    # Every step runs through Invoke-ToolToLog: bounded, with its output in a file
    # under the run's own work directory. A step that does not finish says so and
    # names its log, instead of the script waiting in silence.
    Write-Step '[1/4] initdb: creating the synthetic source cluster (up to 3 minutes)'
    $run = Invoke-ToolToLog -FilePath $InitDb -LogFile (Join-Path $toolLogs 'initdb-source.log') -TimeoutSeconds 180 -Arguments @('-D', $sourceData, '-A', 'trust', '-U', 'postgres', '--encoding=UTF8', '--locale=C')
    if ($run.TimedOut) { Stop-Run -Code 2 -Message ('initdb did not finish within 180 seconds. Log: ' + $run.LogFile) }
    if ($run.ExitCode -ne 0) { Stop-Run -Code 2 -Message ('initdb failed for the drill source cluster (exit ' + $run.ExitCode + '). ' + $run.Output) }

    $sourceOptions = '-p ' + $sourcePort + ' -c listen_addresses=127.0.0.1 -c unix_socket_directories=' + $sourceData
    Write-Step ('[2/4] pg_ctl: starting the synthetic source on 127.0.0.1:' + $sourcePort + ' (up to 60 seconds for ready)')
    $run = Invoke-ToolToLog -FilePath $PgCtl -LogFile (Join-Path $toolLogs 'pgctl-start-source.log') -TimeoutSeconds 150 -Arguments @('-D', $sourceData, '-l', $sourceCluster.LogFile, '-o', $sourceOptions, '-t', '60', '-w', 'start')
    if ($run.TimedOut) { Stop-Run -Code 2 -Message ('pg_ctl did not return within 150 seconds starting the drill source cluster. Its server log: ' + $sourceCluster.LogFile + '. Cleanup will check and remove it.') }
    if ($run.ExitCode -ne 0) { Stop-Run -Code 2 -Message ('pg_ctl could not start the drill source cluster (exit ' + $run.ExitCode + '). Server log: ' + $sourceCluster.LogFile + '. ' + $run.Output) }
    $sourceCluster.Started = $true

    Write-Step '[3/4] createdb: creating the drill_source database'
    $run = Invoke-ToolToLog -FilePath $CreateDb -LogFile (Join-Path $toolLogs 'createdb-source.log') -TimeoutSeconds 60 -Arguments @('-h', '127.0.0.1', '-p', [string]$sourcePort, '-U', 'postgres', 'drill_source')
    if ($run.TimedOut) { Stop-Run -Code 2 -Message ('createdb did not finish within 60 seconds. Log: ' + $run.LogFile) }
    if ($run.ExitCode -ne 0) { Stop-Run -Code 2 -Message ('createdb failed for the drill source database (exit ' + $run.ExitCode + '). ' + $run.Output) }

    Write-Step '[4/4] psql: loading the synthetic fixture (up to 3 minutes)'
    $run = Invoke-ToolToLog -FilePath $Psql -LogFile (Join-Path $toolLogs 'psql-fixture.log') -TimeoutSeconds 180 -Arguments @('-h', '127.0.0.1', '-p', [string]$sourcePort, '-U', 'postgres', '-d', 'drill_source', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', $fixture)
    if ($run.TimedOut) { Stop-Run -Code 2 -Message ('The drill fixture did not load within 180 seconds. Log: ' + $run.LogFile) }
    if ($run.ExitCode -ne 0) { Stop-Run -Code 2 -Message ('The drill fixture SQL failed (exit ' + $run.ExitCode + '). ' + $run.Output) }

    $sourceTarget = [pscustomobject]@{
        Host = '127.0.0.1'; Port = $sourcePort; User = 'postgres'; Database = 'drill_source'
        Password = ''; CaPath = ''; Remote = $false; Label = 'the synthetic drill source'
    }
    $result.project = [pscustomobject]@{ ref = 'drill'; host = '127.0.0.1'; port = $sourcePort; database = 'drill_source'; profile = 'drill'; sslMode = 'not used (loopback drill)' }
    Write-Pass 'Synthetic source cluster ready on 127.0.0.1'
}
else {
    Write-Head '1. Preflight'

    $chosenProfile = $Profile
    if ($chosenProfile -eq 'auto') {
        $chosenProfile = 'pooler'
        if (-not [string]::IsNullOrEmpty($DirectHost)) {
            $chosenProfile = 'direct'
        }
        else {
            $directName = 'db.' + $ProjectRef + '.supabase.co'
            try {
                $resolved = [System.Net.Dns]::GetHostAddresses($directName)
                foreach ($address in $resolved) {
                    if ($address.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork) { $chosenProfile = 'direct' }
                }
            }
            catch {
                $chosenProfile = 'pooler'
            }
        }
    }

    if ($chosenProfile -eq 'direct') {
        if ([string]::IsNullOrEmpty($DirectHost)) { $DirectHost = 'db.' + $ProjectRef + '.supabase.co' }
        $DbHost = $DirectHost
        $DbUser = 'postgres'
    }
    else {
        if ([string]::IsNullOrEmpty($PoolerHost)) { $PoolerHost = 'aws-0-eu-west-1.pooler.supabase.com' }
        $DbHost = $PoolerHost
        $DbUser = 'postgres.' + $ProjectRef
    }

    $DbPort = 5432
    if ($DbPort -ne 5432) {
        Stop-Run -Code 2 -Message ('Port ' + $DbPort + ' is not a session connection. Use 5432; never 6543.')
    }

    Write-Step ('target: ' + $DbHost + ':' + $DbPort + '/' + 'postgres' + ' as ' + $DbUser + ' (' + $chosenProfile + ')')

    # ------------------------------------------------------------ secrets
    $dbPass = $env:OECI_DB_PASSWORD
    if ([string]::IsNullOrEmpty($dbPass)) {
        $secureDb = Read-Host 'Production database password' -AsSecureString
        $dbPass = ConvertFrom-SecureStringPlain -Secure $secureDb
        $secureDb.Dispose()
    }
    else {
        Write-Note 'Using OECI_DB_PASSWORD from the environment (visible to this user''s other processes).'
    }
    if ([string]::IsNullOrEmpty($dbPass)) { Stop-Run -Code 2 -Message 'No database password was supplied. Nothing was dumped.' }

    $arcPass = $env:OECI_ARCHIVE_PASSPHRASE
    if ([string]::IsNullOrEmpty($arcPass)) {
        $secureArc = Read-Host 'Archive passphrase (20+ characters; store it in the password manager)' -AsSecureString
        $arcPass = ConvertFrom-SecureStringPlain -Secure $secureArc
        $secureArc.Dispose()
        $secureAgain = Read-Host 'Archive passphrase again' -AsSecureString
        $arcAgain = ConvertFrom-SecureStringPlain -Secure $secureAgain
        $secureAgain.Dispose()
        if ($arcPass -cne $arcAgain) { Stop-Run -Code 2 -Message 'The two passphrases do not match. Nothing was written.' }
        $arcAgain = $null
    }
    if ([string]::IsNullOrEmpty($arcPass) -or $arcPass -eq 'System.Security.SecureString') {
        Stop-Run -Code 2 -Message 'The archive passphrase was not read correctly. Nothing was written.'
    }
    if ($arcPass.Length -lt 20) { Stop-Run -Code 2 -Message 'The archive passphrase must be at least 20 characters. Nothing was written.' }
    if ($arcPass -match '["%]') {
        Stop-Run -Code 2 -Message 'The passphrase must not contain " or % (they break 7-Zip and cmd quoting). Nothing was written.'
    }

    $sourceTarget = [pscustomobject]@{
        Host = $DbHost; Port = $DbPort; User = $DbUser; Database = 'postgres'
        Password = $dbPass; CaPath = $CaPath; Remote = $true; Label = 'production'
    }
    $result.project = [pscustomobject]@{
        ref = $ProjectRef; host = $DbHost; port = $DbPort; database = 'postgres'
        profile = $chosenProfile; sslMode = 'verify-full'
    }

    # The TLS probe proves transport and identity. PostgreSQL's server version is
    # deliberately queried separately: pg_stat_ssl.version is a TLS protocol version,
    # not a PostgreSQL version, and must never be parsed as one.
    $probeSql = "SELECT current_user, current_database(), coalesce((SELECT ssl::text FROM pg_stat_ssl WHERE pid = pg_backend_pid()), 'false'), (to_regclass('public.schema_migrations') IS NOT NULL)::text"
    $probeRow = Get-SingleRow -Rows @(Invoke-PsqlTarget -Target $sourceTarget -Query $probeSql) -What 'the TLS and identity probe'
    $fields = $probeRow -split '\|'
    if ($fields.Count -ne 4) { Stop-Run -Code 2 -Message ('The probe returned an unexpected row: ' + $probeRow) }
    if ($fields[2] -ne 'true') { Stop-Run -Code 2 -Message 'The connection is not using TLS on the server side. Refusing to continue.' }
    if ($fields[3] -ne 'true') { Stop-Run -Code 2 -Message 'public.schema_migrations is missing: this is not the OECI database. Refusing to continue.' }
    Add-Check -Name 'TLS connection established with verify-full' -Ok $true -Detail ('server reports ssl=' + $fields[2])

    $serverVersion = Get-SingleRow -Rows @(Invoke-PsqlTarget -Target $sourceTarget -Query "SELECT current_setting('server_version')") -What 'the PostgreSQL server version'
    try { $serverMajor = Get-PgServerMajor -Version $serverVersion }
    catch { Stop-Run -Code 2 -Message ($_.Exception.Message + ' Refusing to continue.') }
    $result.project | Add-Member -NotePropertyName serverVersion -NotePropertyValue $serverVersion -Force
    Add-Check -Name 'PostgreSQL server version probed separately' -Ok $true -Detail ($serverVersion + ' (major ' + $serverMajor + ')')

    # pg_dump may be older than the server, but it must not be older than the server's
    # major version: that is the point at which its output stops being reliable.

    $dumpMajor = 0
    if ($pgDumpVersion -match '\((?:PostgreSQL|Ubuntu)[^)]*\)\s*(\d+)') { $dumpMajor = [int]$Matches[1] }
    if ($dumpMajor -eq 0 -and $pgDumpVersion -match 'pg_dump \(PostgreSQL\) (\d+)') { $dumpMajor = [int]$Matches[1] }
    $majorOk = ($dumpMajor -eq 0) -or ($dumpMajor -ge $serverMajor)
    Add-Check -Name 'pg_dump is at least the server major version' -Ok $majorOk -Detail ('pg_dump ' + $dumpMajor + ', server ' + $serverMajor)
    if (-not $majorOk) { Write-Note 'An older pg_dump can refuse or mis-read a newer server. Install the matching client before relying on this archive.' }

    $ledger = @(Invoke-PsqlTarget -Target $sourceTarget -Query 'SELECT name FROM public.schema_migrations ORDER BY name' -NoRowCheck)
    if ($ledger.Count -eq 0) { Stop-Run -Code 2 -Message 'The migration ledger is empty. That is not the OECI production database.' }
    Add-Check -Name 'migration ledger readable' -Ok $true -Detail ((($ledger -join ', ')).Substring(0, [Math]::Min(120, (($ledger -join ', ').Length))))

    $sizeText = Get-SingleRow -Rows @(Invoke-PsqlTarget -Target $sourceTarget -Query 'SELECT pg_database_size(current_database())::text') -What 'the database size'
    $dbBytes = [int64]$sizeText
    $freeOk = $true
    try {
        $driveInfo = New-Object System.IO.DriveInfo ([System.IO.Path]::GetPathRoot($Destination))
        $freeBytes = $driveInfo.AvailableFreeSpace
        $freeOk = ($freeBytes -gt (3 * $dbBytes))
        Write-Step ('database ' + [Math]::Round($dbBytes / 1MB, 2) + ' MB, free on the destination ' + [Math]::Round($freeBytes / 1MB, 1) + ' MB')
        if ($null -ne $result.destination) {
            $result.destination | Add-Member -NotePropertyName freeBytes -NotePropertyValue $freeBytes -Force
        }
    }
    catch {
        Write-Note 'Free space could not be read from the destination drive; check it yourself before a large dump.'
    }
    Add-Check -Name 'destination has room for the archive' -Ok $freeOk -Detail $(if ($freeOk) { 'at least 3x the database size' } else { 'less than 3x the database size is free' })
    if (-not $freeOk) { Stop-Run -Code 2 -Message 'Not enough free space on the destination. Nothing was written.' }
}
# end of preflight

# The drill generates its own passphrase; the production path already read one
# (environment variable, or the two hidden prompts during preflight).
if ($Drill.IsPresent) {
    $bytes = New-Object byte[] 24
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    $arcPass = [System.BitConverter]::ToString($bytes).Replace('-', '') + 'Aa1'
    Write-Step 'The drill uses a generated passphrase for this run only.'
}

$dumpExit = -1
$zipExit = -1
$streamOk = $false
$plainDump = ''
$wrongRejected = $false
$integrityOk = $false

$unzipExit = -1
$restoreExit = -1

$restoreCluster = [pscustomobject]@{ Name = 'restore'; DataDir = $RestoreData; Port = $RestorePort; LogFile = $RestoreLog; Started = $false }
$clusters = @($clusters) + @($restoreCluster)

$failureMessage = $null
$comparison = $null

if ($Mode -eq 'Backup' -or $Mode -eq 'All') {
        # ------------------------------------------------ dump and encrypt, one pipe
        Write-Head '2. Dumping and encrypting in a single pass'
        Write-Step 'pg_dump writes into 7-Zip through one shell pipeline; no plaintext dump file exists.'

        $dumpPlain = @(
            '-Fc', '-Z0', '--no-owner', '--schema=public', '--lock-wait-timeout=30000',
            '-h', $sourceTarget.Host, '-p', ($sourceTarget.Port.ToString()),
            '-U', $sourceTarget.User, '-d', $sourceTarget.Database
        )
        $dumpQuoted = @($dumpPlain | ForEach-Object { ConvertTo-ToolArgument -Value ([string]$_) })

        # pg_dump's stdout is piped into 7-Zip by the shell, not by a .NET-created pipe:
        # the .NET pipe put three bytes before the PGDMP signature on Windows, and the
        # shell pipe is the form that has been verified. If pg_dump fails, a flag file is
        # written and the archive is failed, because 7-Zip alone would report success.
        if (-not (Test-Path -LiteralPath $ToolLogDir)) { $null = New-Item -ItemType Directory -Path $ToolLogDir -Force }
        $dumpFlag = Join-Path $ToolLogDir 'dump-failed.flag'
        $dumpLog = Join-Path $ToolLogDir 'dump-pg_dump.log'
        $zipLog = Join-Path $ToolLogDir 'dump-7zip.log'
        if (Test-Path -LiteralPath $dumpFlag) { Remove-Item -LiteralPath $dumpFlag -Force }
        $dumpEnv = @{
            OECI_ARC_PASS = $arcPass
            PGPASSWORD = [string]$sourceTarget.Password
            PGCONNECT_TIMEOUT = '20'
            PGOPTIONS = ''
            PGSERVICEFILE = ''
            PGSSLMODE = $(if ($sourceTarget.Remote) { 'verify-full' } else { 'disable' })
        }
        if ($sourceTarget.Remote) { $dumpEnv['PGSSLROOTCERT'] = [string]$sourceTarget.CaPath }
        $dumpLine = '(' + (ConvertTo-ToolArgument -Value $PgDump) + ' ' + ($dumpQuoted -join ' ') + ' 2>' + (ConvertTo-ToolArgument -Value $dumpLog) + ' || echo failed>' + (ConvertTo-ToolArgument -Value $dumpFlag) + ') | ' + (ConvertTo-ToolArgument -Value $SevenZip) + ' a -t7z -mhe=on -mx=9 -bd -y ' + (Format-ShellEnvArgument -Prefix '-p' -Name 'OECI_ARC_PASS') + ' -sioeci.dump ' + (ConvertTo-ToolArgument -Value $Archive) + ' 2>' + (ConvertTo-ToolArgument -Value $zipLog)

        $streamError = $null
        $zipRun = $null
        try {
            $zipRun = Invoke-ShellLineToLog -CommandLine $dumpLine -Environment $dumpEnv -LogFile $zipLog -TimeoutSeconds 7200
            $streamOk = -not $zipRun.TimedOut
        }
        catch {
            $streamError = $_.Exception.Message
            $streamOk = $false
        }

        $dumpFailed = Test-Path -LiteralPath $dumpFlag
        $zipExit = -1
        $dumpExit = -1
        if ($null -ne $zipRun) { $zipExit = $zipRun.ExitCode }
        if ($streamOk -and -not $dumpFailed) { $dumpExit = 0 } else { $dumpExit = 1 }
        if ($dumpFailed) { $streamOk = $true }

        $result.archive = [pscustomobject]@{
            path = $Archive; bytes = 0; sha256 = ''; dumpExit = $dumpExit; zipExit = $zipExit; cipher = '7z AES-256 with encrypted headers'
        }

        if (-not $streamOk -or $dumpExit -ne 0 -or $zipExit -ne 0) {
            if (Test-Path -LiteralPath $Archive) {
                $bad = $Archive + '.INCOMPLETE'
                Move-Item -LiteralPath $Archive -Destination $bad -Force
                Write-Host ('   Partial output renamed to ' + $bad) -ForegroundColor Red
            }
            $reason = 'stream copy failed: ' + $streamError
            if ($streamOk) { $reason = 'pg_dump exit ' + $dumpExit + ', 7-Zip exit ' + $zipExit }
            $dumpTail = ''
            foreach ($logFile in @($dumpLog, $zipLog)) {
                if (Test-Path -LiteralPath $logFile) {
                    $lines = @(Get-Content -LiteralPath $logFile -Tail 4 -ErrorAction SilentlyContinue) -join ' | '
                    if ($lines) { $dumpTail += ' [' + [System.IO.Path]::GetFileName($logFile) + ': ' + $lines + ']' }
                }
            }
            Stop-Run -Code 3 -Message ('The backup failed (' + $reason + ').' + $dumpTail + ' No valid archive exists for this run.')
        }
        if (-not (Test-Path -LiteralPath $Archive)) { Stop-Run -Code 3 -Message ('7-Zip reported success but no archive exists at ' + $Archive + '.') }

        $length = (Get-Item -LiteralPath $Archive).Length
        if ($length -lt 1024) { Stop-Run -Code 3 -Message ('The archive is only ' + $length + ' bytes. Treat it as failed.') }
        Add-Check -Name 'dump and encrypt completed' -Ok $true -Detail ($length.ToString() + ' bytes, pg_dump 0, 7-Zip 0')

        # ------------------------------------------------------------- checksum
        Write-Head '3. Checksum'
        $hash = Get-Sha256 -Path $Archive
        $line = $hash + '  ' + [System.IO.Path]::GetFileName($Archive)
        $shaPath = $Archive + '.sha256'
        if ($IsWindowsHost) { Set-Content -LiteralPath $shaPath -Value $line -Encoding ASCII }
        else { Set-Content -LiteralPath $shaPath -Value $line }
        $recomputed = Get-Sha256 -Path $Archive
        Add-Check -Name 'SHA-256 written and re-verified' -Ok ($hash -eq $recomputed) -Detail $hash
        if ($hash -ne $recomputed) { Stop-Run -Code 4 -Message 'The archive changed while it was being hashed. Do not keep it.' }

        $result.archive.bytes = $length
        $result.archive.sha256 = $hash
    }

    if ($Mode -eq 'Verify' -or $Mode -eq 'All') {
        Write-Head '4. Verifying that the archive is encrypted and intact'

        if (-not (Test-Path -LiteralPath $Archive)) { Stop-Run -Code 4 -Message ('No archive at ' + $Archive + ' to verify.') }

        $shaPath = $Archive + '.sha256'
        if (Test-Path -LiteralPath $shaPath) {
            $expected = ((Get-Content -LiteralPath $shaPath -Raw) -split '\s+')[0]
            $actual = Get-Sha256 -Path $Archive
            $checksumOk = ($expected -eq $actual)
            Add-Check -Name 'checksum matches the recorded SHA-256' -Ok $checksumOk -Detail $actual
            if ($null -ne $result.archive) { $result.archive.sha256 = $actual }
            if (-not $checksumOk) { Stop-Run -Code 4 -Message 'SHA-256 mismatch: the file changed after it was written. Do not keep it, and do not delete older archives.' }
        }
        else {
            Write-Note 'No .sha256 file beside this archive; the checksum comparison was skipped.'
            Add-Check -Name 'checksum matches the recorded SHA-256' -Ok $false -Detail 'no .sha256 file'
        }

        if ([string]::IsNullOrEmpty($arcPass)) {
            $secureArc = Read-Host 'Archive passphrase' -AsSecureString
            $arcPass = ConvertFrom-SecureStringPlain -Secure $secureArc
            $secureArc.Dispose()
        }

        $wrong = Invoke-CapturedProcess -FilePath $SevenZip -Arguments @('t', '-bd', '-pTHIS-IS-NOT-THE-PASSPHRASE', ('"' + $Archive + '"')) -TimeoutSeconds 600
        $wrongRejected = ($wrong.ExitCode -ne 0)
        Add-Check -Name 'a wrong passphrase is rejected' -Ok $wrongRejected -Detail ('7-Zip exit ' + $wrong.ExitCode)
        if (-not $wrongRejected) { Stop-Run -Code 4 -Message 'The archive opened with a wrong passphrase: it is not encrypted. Delete it and investigate before anything else.' }

        $listing = & $SevenZip l -bd ('-p' + $arcPass) $Archive
        $listCode = $LASTEXITCODE
        if ($listCode -ne 0) { Stop-Run -Code 4 -Message ('7-Zip could not open the archive with the real passphrase (exit ' + $listCode + ').') }
        $hasMember = [bool]($listing | Select-String 'oeci\.dump')
        Add-Check -Name 'the real passphrase opens the archive' -Ok $hasMember -Detail 'member oeci.dump present'
        if (-not $hasMember) { Stop-Run -Code 4 -Message 'The archive does not contain oeci.dump.' }

        & $SevenZip t -bd ('-p' + $arcPass) $Archive | Out-Null
        $integrityOk = ($LASTEXITCODE -eq 0)
        Add-Check -Name '7-Zip integrity test' -Ok $integrityOk -Detail ('exit ' + $LASTEXITCODE)
        if (-not $integrityOk) { Stop-Run -Code 4 -Message '7-Zip integrity test failed.' }
    }

    if ($Mode -eq 'Restore' -or $Mode -eq 'All') {
        Write-Head '5. Restoring into a disposable cluster'

        if ([string]::IsNullOrEmpty($arcPass)) {
            $secureArc = Read-Host 'Archive passphrase' -AsSecureString
            $arcPass = ConvertFrom-SecureStringPlain -Secure $secureArc
            $secureArc.Dispose()
        }

        if (-not (Test-Path -LiteralPath $WorkRoot)) {
            $null = New-Item -ItemType Directory -Path $WorkRoot -Force
        }

        $toolLogs = $ToolLogDir
        Write-Step '[1/3] initdb: creating the disposable restore cluster (up to 3 minutes)'
        $run = Invoke-ToolToLog -FilePath $InitDb -LogFile (Join-Path $toolLogs 'initdb-restore.log') -TimeoutSeconds 180 -Arguments @('-D', $RestoreData, '-A', 'trust', '-U', 'postgres', '--encoding=UTF8', '--locale=C')
        if ($run.TimedOut) { Stop-Run -Code 5 -Message ('initdb did not finish within 180 seconds for the restore cluster. Log: ' + $run.LogFile) }
        if ($run.ExitCode -ne 0) { Stop-Run -Code 5 -Message ('initdb failed for the disposable restore cluster (exit ' + $run.ExitCode + '). ' + $run.Output) }

        $restoreOptions = '-p ' + $RestorePort + ' -c listen_addresses=127.0.0.1 -c unix_socket_directories=' + $RestoreData
        Write-Step ('[2/3] pg_ctl: starting the restore cluster on 127.0.0.1:' + $RestorePort + ' (up to 60 seconds for ready)')
        $run = Invoke-ToolToLog -FilePath $PgCtl -LogFile (Join-Path $toolLogs 'pgctl-start-restore.log') -TimeoutSeconds 150 -Arguments @('-D', $RestoreData, '-l', $RestoreLog, '-o', $restoreOptions, '-t', '60', '-w', 'start')
        if ($run.TimedOut) { Stop-Run -Code 5 -Message ('pg_ctl did not return within 150 seconds starting the restore cluster on port ' + $RestorePort + '. Its server log: ' + $RestoreLog + '. Cleanup will check and remove it.') }
        if ($run.ExitCode -ne 0) { Stop-Run -Code 5 -Message ('pg_ctl could not start the restore cluster on port ' + $RestorePort + ' (exit ' + $run.ExitCode + '). Another server may be using it; pass -RestorePort. Server log: ' + $RestoreLog) }
        $restoreCluster.Started = $true

        Write-Step '[3/3] createdb: creating the restore database'
        $run = Invoke-ToolToLog -FilePath $CreateDb -LogFile (Join-Path $toolLogs 'createdb-restore.log') -TimeoutSeconds 60 -Arguments @('-h', '127.0.0.1', '-p', [string]$RestorePort, '-U', 'postgres', [string]$RestoreDatabase)
        if ($run.TimedOut) { Stop-Run -Code 5 -Message ('createdb did not finish within 60 seconds for the restore database. Log: ' + $run.LogFile) }
        if ($run.ExitCode -ne 0) { Stop-Run -Code 5 -Message ('createdb failed for the restore database (exit ' + $run.ExitCode + '). ' + $run.Output) }

        $restoreTarget = [pscustomobject]@{
            Host = '127.0.0.1'; Port = $RestorePort; User = 'postgres'; Database = $RestoreDatabase
            Password = ''; CaPath = ''; Remote = $false; Label = 'the disposable restore database'
        }

        # The archive is decrypted to a file inside this run's work folder, checked for the
        # PostgreSQL custom-format signature, then restored from that file. Every stdin pipe
        # tried on Windows PowerShell 5.1 was rejected by pg_restore, while a file argument
        # restored correctly. The plaintext dump exists only on this disposable runner and is
        # deleted on every path below, before the result is reported.
        if ($arcPass.Contains('"')) {
            Stop-Run -Code 5 -Message 'The archive passphrase contains a double quote, which the restore command line cannot pass to 7-Zip. It is not a proven backup.'
        }
        if (-not (Test-Path -LiteralPath $ToolLogDir)) { $null = New-Item -ItemType Directory -Path $ToolLogDir -Force }
        $sevenZipLog = Join-Path $ToolLogDir 'restore-7zip.log'
        $pgRestoreLog = Join-Path $ToolLogDir 'restore-pg_restore.log'
        $plainDump = Join-Path $WorkRoot 'restore-dump.custom'
        if (Test-Path -LiteralPath $plainDump) { Remove-Item -LiteralPath $plainDump -Force }
        Set-OwnerOnlyFile -Path $plainDump

        Write-Step 'decrypting: 7-Zip writes the dump into this run''s work folder (deleted after the restore)'
        $line = (ConvertTo-ToolArgument -Value $SevenZip) + ' x -so -y -bd -bso0 ' + (Format-ShellEnvArgument -Prefix '-p' -Name 'OECI_ARC_PASS') + ' ' + (ConvertTo-ToolArgument -Value $Archive) + ' ' + (Get-ShellNullInput) + ' >' + (ConvertTo-ToolArgument -Value $plainDump) + ' 2>' + (ConvertTo-ToolArgument -Value $sevenZipLog)
        $decrypt = Invoke-ShellLineToLog -CommandLine $line -Environment @{ OECI_ARC_PASS = $arcPass } -LogFile $sevenZipLog -TimeoutSeconds 3600
        $unzipExit = $decrypt.ExitCode

        $headerOk = $false
        $headerText = ''
        $headerHex = ''
        if ($decrypt.ExitCode -eq 0 -and -not $decrypt.TimedOut -and (Test-Path -LiteralPath $plainDump)) {
            $fs = [System.IO.File]::OpenRead($plainDump)
            try {
                $head = New-Object byte[] 5
                $got = 0
                while ($got -lt 5) {
                    $n = $fs.Read($head, $got, 5 - $got)
                    if ($n -le 0) { break }
                    $got += $n
                }
                $headerText = [System.Text.Encoding]::ASCII.GetString($head, 0, $got)
                $headerHex = (($head[0..([Math]::Max($got,1)-1)] | ForEach-Object { $_.ToString('X2') }) -join ' ')
                $headerOk = ($got -eq 5 -and $headerText -eq 'PGDMP')
            }
            finally { $fs.Close() }
        }
        if (-not $headerOk) {
            if (Test-Path -LiteralPath $plainDump) { Remove-Item -LiteralPath $plainDump -Force -ErrorAction SilentlyContinue }
            $seen = if ($headerText) { '"' + $headerText + '" (hex ' + $headerHex + ')' } else { 'no bytes' }
            Stop-Run -Code 5 -Message ('The decrypted data is not a PostgreSQL custom-format dump (7-Zip exit ' + $decrypt.ExitCode + ', first bytes ' + $seen + '). Log: ' + $sevenZipLog + '. It is not a proven backup.')
        }

        # Discover every principal referenced by the archive before executing any
        # restore statement. Schema-only output stays in memory; only this disposable
        # cluster is changed, and existing roles are left untouched.
        Write-Step 'inspecting: reading archive principals with pg_restore --schema-only'
        try {
            $schemaSql = Invoke-PgRestoreSchemaInspection -PgRestorePath $PgRestorePath -DumpPath $plainDump -TimeoutSeconds 3600
            $referencedRoles = @(Get-RestoreRoleNames -SchemaSql $schemaSql)
            $prepareRoles = Build-RestoreRolePreparationSql -ReferencedRoles $referencedRoles
            $prepare = $prepareRoles + [Environment]::NewLine + @'
-- A new database already has a public schema, and the dump carries its own
-- CREATE SCHEMA public. Drop it here so the restore recreates it exactly as the
-- source had it, instead of failing on an object that already exists.
DROP SCHEMA IF EXISTS public CASCADE;
'@
            Invoke-PsqlTarget -Target $restoreTarget -Query $prepare -NoRowCheck | Out-Null
        }
        catch {
            if (Test-Path -LiteralPath $plainDump) { Remove-Item -LiteralPath $plainDump -Force -ErrorAction SilentlyContinue }
            Stop-Run -Code 5 -Message ('The archive principals could not be prepared safely: ' + $_.Exception.Message + ' It is not a proven backup.')
        }
        Add-Check -Name 'archive principals prepared only in disposable cluster' -Ok $true -Detail ($referencedRoles.Count.ToString() + ' referenced role(s) inspected')

        Write-Step ('restoring: pg_restore reads the dump file into 127.0.0.1:' + $RestorePort + ' (up to 2 hours)')
        $restoreLine = (ConvertTo-ToolArgument -Value $PgRestorePath) + ' -h 127.0.0.1 -p ' + [string]$RestorePort + ' -U postgres -d ' + (ConvertTo-ToolArgument -Value $RestoreDatabase) + ' --no-owner --exit-on-error ' + (ConvertTo-ToolArgument -Value $plainDump) + ' >' + (ConvertTo-ToolArgument -Value $pgRestoreLog) + ' 2>&1'
        $pipe = Invoke-ShellLineToLog -CommandLine $restoreLine -Environment @{} -LogFile $pgRestoreLog -TimeoutSeconds 7200
        $restoreExit = $pipe.ExitCode
        if (Test-Path -LiteralPath $plainDump) { Remove-Item -LiteralPath $plainDump -Force -ErrorAction SilentlyContinue }
        if ($pipe.Output.Length -gt 0) { Write-Note ('pg_restore said: ' + $pipe.Output) }
        if ($pipe.TimedOut -or $restoreExit -ne 0) {
            $reason = 'pg_restore exit ' + $restoreExit
            if ($pipe.TimedOut) { $reason = 'the restore did not finish within 2 hours' }
            Stop-Run -Code 5 -Message ('The archive did not restore (' + $reason + '). Log: ' + $pgRestoreLog + '. It is not a proven backup.')
        }
        Add-Check -Name 'archive restored into a disposable database' -Ok $true -Detail ('port ' + $RestorePort + ', pg_restore 0')

        Write-Head '6. Comparing the source with the restored copy'

        $probes = @(
            [pscustomobject]@{
                Name = 'table set, RLS flags and client-role privileges'
                Sql = @'
SELECT c.relname
     || '|' || c.relrowsecurity::text
     || '|anon-select=' || has_table_privilege('anon', c.oid, 'SELECT')::text
     || '|authenticated-select=' || has_table_privilege('authenticated', c.oid, 'SELECT')::text
     || '|anon-insert=' || has_table_privilege('anon', c.oid, 'INSERT')::text
     || '|authenticated-insert=' || has_table_privilege('authenticated', c.oid, 'INSERT')::text
     || '|service-select=' || has_table_privilege('service_role', c.oid, 'SELECT')::text
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r'
 ORDER BY c.relname
'@
            },
            [pscustomobject]@{
                Name = 'row level security policies'
                Sql = @'
SELECT p.polname
     || '|' || p.polcmd::text
     || '|roles=' || coalesce((SELECT string_agg(r.rolname, ',' ORDER BY r.rolname)
                                 FROM unnest(p.polroles) AS ro(oid)
                                 JOIN pg_roles r ON r.oid = ro.oid), '')
  FROM pg_policy p
  JOIN pg_class c ON c.oid = p.polrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public'
 ORDER BY p.polname
'@
            },
            [pscustomobject]@{
                Name = 'constraints'
                Sql = @'
SELECT c.relname || '|' || con.conname || '|' || con.contype::text || '|' || con.convalidated::text
  FROM pg_constraint con
  JOIN pg_class c ON c.oid = con.conrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public'
 ORDER BY 1
'@
            },
            [pscustomobject]@{
                Name = 'sequence positions'
                Sql = @'
SELECT sequencename || '|' || coalesce(last_value::text, 'none')
  FROM pg_sequences
 WHERE schemaname = 'public'
 ORDER BY 1
'@
            }
        )

        $comparison = [pscustomobject]@{
            tables = 0; rows = 0; rowCountsMatch = $false; digestsMatch = $false
            differences = New-Object System.Collections.ArrayList
        }

        foreach ($probe in $probes) {
            $left = @(Invoke-PsqlTarget -Target $sourceTarget -Query $probe.Sql -NoRowCheck)
            $right = @(Invoke-PsqlTarget -Target $restoreTarget -Query $probe.Sql -NoRowCheck)
            $diff = @(Compare-Object -ReferenceObject $left -DifferenceObject $right)
            $ok = ($diff.Count -eq 0)
            Add-Check -Name ('identical: ' + $probe.Name) -Ok $ok -Detail ($left.Count.ToString() + ' entries')
            if (-not $ok) {
                foreach ($entry in ($diff | Select-Object -First 10)) {
                    [void]$comparison.differences.Add(('' + $probe.Name + ': ' + $entry.SideIndicator + ' ' + $entry.InputObject))
                }
            }
            if ($probe.Name -like 'table set*') { $comparison.tables = $left.Count }
        }

        # Row counts and per-table digests, generated on each side.
        $rowsGen = @'
SELECT string_agg(format('SELECT %L::text AS t, count(*)::bigint AS n FROM public.%I x', c.relname, c.relname), ' UNION ALL ' ORDER BY c.relname) || ' ORDER BY 1'
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r'
'@
        $digestGen = @'
SELECT string_agg(format('SELECT %L::text AS t, coalesce(md5(string_agg(x::text, %L ORDER BY x::text)), %L) AS d FROM public.%I x', c.relname, '', 'empty', c.relname), ' UNION ALL ' ORDER BY c.relname) || ' ORDER BY 1'
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r'
'@

        $sourceCountSql = Get-SingleRow -Rows @(Invoke-PsqlTarget -Target $sourceTarget -Query $rowsGen) -What 'the row count query generator'
        $restoreCountSql = Get-SingleRow -Rows @(Invoke-PsqlTarget -Target $restoreTarget -Query $rowsGen) -What 'the row count query generator on the restore'

        $sourceCounts = Get-MultiRow -Rows @(Invoke-PsqlTarget -Target $sourceTarget -Query $sourceCountSql) -What 'the per-table row counts'
        $restoreCounts = Get-MultiRow -Rows @(Invoke-PsqlTarget -Target $restoreTarget -Query $restoreCountSql) -What 'the per-table row counts on the restore'

        $countDiff = @(Compare-Object -ReferenceObject @($sourceCounts) -DifferenceObject @($restoreCounts))
        $comparison.rowCountsMatch = ($countDiff.Count -eq 0)
        $totalRows = 0
        foreach ($line in @($sourceCounts)) {
            $parts = $line -split '\|'
            if ($parts.Count -ge 2) { $totalRows = $totalRows + [int64]$parts[1] }
        }
        $comparison.rows = $totalRows
        Add-Check -Name 'identical: per-table row counts' -Ok $comparison.rowCountsMatch -Detail ($totalRows.ToString() + ' rows across ' + @($sourceCounts).Count + ' tables')
        if (-not $comparison.rowCountsMatch) {
            foreach ($entry in ($countDiff | Select-Object -First 10)) {
                [void]$comparison.differences.Add('row count: ' + $entry.SideIndicator + ' ' + $entry.InputObject)
            }
        }

        $sourceDigestSql = Get-SingleRow -Rows @(Invoke-PsqlTarget -Target $sourceTarget -Query $digestGen) -What 'the digest query generator'
        $restoreDigestSql = Get-SingleRow -Rows @(Invoke-PsqlTarget -Target $restoreTarget -Query $digestGen) -What 'the digest query generator on the restore'
        $sourceDigests = @(Invoke-PsqlTarget -Target $sourceTarget -Query $sourceDigestSql -NoRowCheck)
        $restoreDigests = @(Invoke-PsqlTarget -Target $restoreTarget -Query $restoreDigestSql -NoRowCheck)
        $digestDiff = @(Compare-Object -ReferenceObject $sourceDigests -DifferenceObject $restoreDigests)
        $comparison.digestsMatch = ($digestDiff.Count -eq 0)
        Add-Check -Name 'identical: per-table row content digests' -Ok $comparison.digestsMatch -Detail ($sourceDigests.Count.ToString() + ' tables hashed on both sides')
        if (-not $comparison.digestsMatch) {
            # Only the table names are reported: a digest difference is enough,
            # and the digest itself is derived from row content.
            foreach ($entry in ($digestDiff | Select-Object -First 10)) {
                [void]$comparison.differences.Add('content digest differs for ' + (($entry.InputObject -split '\|')[0]))
            }
        }

        # The migration ledger, when the source has one.
        $ledgerPresent = Get-SingleRow -Rows @(Invoke-PsqlTarget -Target $sourceTarget -Query "SELECT (to_regclass('public.schema_migrations') IS NOT NULL)::text") -What 'the ledger probe'
        if ($ledgerPresent -eq 'true') {
            $ledgerLeft = @(Invoke-PsqlTarget -Target $sourceTarget -Query 'SELECT name FROM public.schema_migrations ORDER BY name' -NoRowCheck)
            $ledgerRight = @(Invoke-PsqlTarget -Target $restoreTarget -Query 'SELECT name FROM public.schema_migrations ORDER BY name' -NoRowCheck)
            $ledgerDiff = @(Compare-Object -ReferenceObject $ledgerLeft -DifferenceObject $ledgerRight)
            Add-Check -Name 'identical: migration history' -Ok ($ledgerDiff.Count -eq 0) -Detail ($ledgerLeft.Count.ToString() + ' migrations')
            $comparison | Add-Member -NotePropertyName ledgerMatch -NotePropertyValue ($ledgerDiff.Count -eq 0)
            $comparison | Add-Member -NotePropertyName ledgerCount -NotePropertyValue $ledgerLeft.Count
        }
        else {
            Add-Check -Name 'identical: migration history' -Ok $true -Detail 'the source has no ledger (drill fixture)'
        }

        if ($IncludeRowCounts.IsPresent) {
            $comparison | Add-Member -NotePropertyName rowCounts -NotePropertyValue @($sourceCounts)
        }
        $result.comparison = $comparison
        $result.restore = [pscustomobject]@{ clusterKept = [bool]$KeepRestoreCluster.IsPresent }
    }
}
catch {
    $failureMessage = $_.Exception.Message
    # The server's own log is where the reason lives when pg_ctl says only
    # "could not start server". Print it before cleanup removes the directory.
    foreach ($candidate in @($RestoreLog, (Join-Path $WorkRoot 'source/postgres.log'), (Join-Path $WorkRoot 'source\postgres.log'))) {
        if (Test-Path -LiteralPath $candidate) {
            Write-Note ('server log: ' + $candidate)
            foreach ($line in @(Get-Content -LiteralPath $candidate -Tail 15 -ErrorAction SilentlyContinue)) {
                Write-Host ('       ' + $line)
            }
        }
    }
}
finally {
    # Cleanup runs whatever happened. It never deletes the archive.
    Write-Head '7. Cleaning up the disposable cluster'
    $cleanup = [pscustomobject]@{ Ok = $true; Preserved = @() }
    $pgCtlResolved = Get-Variable -Name PgCtl -ValueOnly -ErrorAction SilentlyContinue
    if ($null -eq $pgCtlResolved -or @($clusters).Count -eq 0) {
        Write-Step 'no cluster was started, so there is nothing to clean up'
    }
    else {
        try {
            # The tool logs are evidence of a failed run, so they are kept unless the run succeeded.
            $keepLogs = ($null -ne $failureMessage) -or (@($result.checks | Where-Object { -not $_.ok }).Count -gt 0)
            $cleanup = Invoke-ClusterCleanup -Clusters $clusters -PgCtlPath $PgCtl -WorkRoot $WorkRoot -ToolLogDir $ToolLogDir -KeepWork:$KeepRestoreCluster.IsPresent -KeepToolLogs:$keepLogs -PlaintextDump $plainDump
        }
        catch {
            Write-Note ('Cleanup itself failed: ' + $_.Exception.Message)
            $cleanup = [pscustomobject]@{ Ok = $false; Preserved = @($WorkRoot) }
        }
    }
    $result.cleanup = [pscustomobject]@{ ok = [bool]$cleanup.Ok; preserved = @($cleanup.Preserved) }
    $cleanupDetail = 'nothing was started'
    if (@($cleanup.Preserved).Count -gt 0) { $cleanupDetail = 'kept: ' + (@($cleanup.Preserved) -join ', ') }
    elseif ($null -ne $pgCtlResolved -and @($clusters).Count -gt 0) { $cleanupDetail = 'every disposable cluster stopped and deleted' }
    Add-Check -Name 'temporary clusters stopped and removed' -Ok ([bool]$cleanup.Ok) -Detail $cleanupDetail

    $arcPass = $null
    $sourceTarget = $null
    $restoreTarget = $null
}

if ($Drill.IsPresent -and $null -eq $failureMessage) {
    # A drill archive is a test artefact; keep it only when the destination was
    # not the temporary work root.
    Write-Note ('Drill archive: ' + $Archive)
}

# ------------------------------------------------------------------- reports
$result.finishedAtUtc = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
$failedChecks = @($result.checks | Where-Object { -not $_.ok })
$cleanupOk = $false
if ($null -ne $result.cleanup) { $cleanupOk = [bool]$result.cleanup.ok }
$reportOk = ($null -eq $failureMessage) -and ($failedChecks.Count -eq 0) -and $cleanupOk
$result | Add-Member -NotePropertyName ok -NotePropertyValue $reportOk

$reportFailures = New-Object System.Collections.ArrayList
if ([string]::IsNullOrEmpty($ReportPath)) {
    $base = [System.IO.Path]::Combine($Destination, 'backup-report-' + $stamp)
    $jsonPath = $base + '.json'
    $mdPath = $base + '.md'
}
else {
    $jsonPath = $ReportPath
    if ($jsonPath -notmatch '\.json$') { $jsonPath = $jsonPath + '.json' }
    $mdPath = [System.IO.Path]::ChangeExtension($jsonPath, '.md')
}

$verdict = 'FAILED'
if ($reportOk) { $verdict = 'PASSED' }
$reportLines = New-Object System.Collections.ArrayList
[void]$reportLines.Add('# OECI backup verification report')
[void]$reportLines.Add('')
[void]$reportLines.Add('- Generated: ' + $result.startedAtUtc + ' to ' + $result.finishedAtUtc + ' (UTC)')
[void]$reportLines.Add('- Result: **' + $verdict + '**')
[void]$reportLines.Add('- Mode: ' + $Mode + $(if ($Drill.IsPresent) { ' (drill: synthetic source)' } else { '' }))
if ($null -ne $result.project) {
    [void]$reportLines.Add('- Target: ' + $result.project.host + ':' + $result.project.port + '/' + $result.project.database + ' (' + $result.project.profile + ', ' + $result.project.sslMode + ')')
}
if ($null -ne $result.archive) {
    [void]$reportLines.Add('- Archive: ' + [System.IO.Path]::GetFileName($result.archive.path) + ' (' + $result.archive.bytes + ' bytes)')
    [void]$reportLines.Add('- SHA-256: ' + $result.archive.sha256)
}
[void]$reportLines.Add('- Independent storage: ' + $(if ($result.independentStorage) { 'yes' } else { '**no - the archive is on one disk. Copy it to separate storage before treating it as a resilient backup.**' }))
if ($null -ne $result.destination -and $null -ne (Get-Prop -Object $result.destination -Name 'freeBytes')) {
    [void]$reportLines.Add('- Free space at the destination: ' + [Math]::Round($result.destination.freeBytes / 1MB, 1) + ' MB')
}
if ($null -ne $result.previousArchive) {
    [void]$reportLines.Add('- Previous archive kept: ' + $result.previousArchive.name + ' (' + $result.previousArchive.ageDays + ' day(s) old, ' + $result.previousArchive.count + ' in this folder)')
}
if ($null -ne $result.tools) {
    [void]$reportLines.Add('- Client tools: ' + $result.tools.pgDump + '; ' + $result.tools.sevenZip)
}
if ($null -ne $result.project -and $null -ne (Get-Prop -Object $result.project -Name 'serverVersion')) {
    [void]$reportLines.Add('- Server: ' + $result.project.serverVersion)
}
[void]$reportLines.Add('')
[void]$reportLines.Add('## Checks')
[void]$reportLines.Add('')
[void]$reportLines.Add('| Check | Result | Detail |')
[void]$reportLines.Add('|---|---|---|')
foreach ($check in $result.checks) {
    $mark = 'PASS'
    if (-not $check.ok) { $mark = 'FAIL' }
    [void]$reportLines.Add('| ' + $check.name + ' | ' + $mark + ' | ' + $check.detail + ' |')
}
[void]$reportLines.Add('')
if ($null -ne $result.comparison) {
    [void]$reportLines.Add('## Comparison')
    [void]$reportLines.Add('')
    [void]$reportLines.Add('- Tables compared: ' + $result.comparison.tables)
    [void]$reportLines.Add('- Rows compared: ' + $result.comparison.rows)
    [void]$reportLines.Add('- Row counts identical: ' + $result.comparison.rowCountsMatch)
    [void]$reportLines.Add('- Row content digests identical: ' + $result.comparison.digestsMatch)
    $ledgerCount = Get-Prop -Object $result.comparison -Name 'ledgerCount'
    if ($null -ne $ledgerCount) {
        [void]$reportLines.Add('- Migration ledger entries: ' + $ledgerCount)
    }
    if ($result.comparison.differences.Count -gt 0) {
        [void]$reportLines.Add('')
        [void]$reportLines.Add('Differences:')
        foreach ($d in $result.comparison.differences) { [void]$reportLines.Add('- ' + $d) }
    }
    [void]$reportLines.Add('')
}
if ($null -ne $failureMessage) {
    [void]$reportLines.Add('## Failure')
    [void]$reportLines.Add('')
    [void]$reportLines.Add($failureMessage)
    [void]$reportLines.Add('')
}
[void]$reportLines.Add('## Operator sign-off')
[void]$reportLines.Add('')
[void]$reportLines.Add('This report is not a verified backup until the operator has:')
[void]$reportLines.Add('')
[void]$reportLines.Add('1. copied the archive and its .sha256 to independent storage;')
[void]$reportLines.Add('2. checked the destination above would survive the loss of this computer;')
[void]$reportLines.Add('3. recorded the passphrase in the password manager, not on this machine;')
[void]$reportLines.Add('4. signed below.')
[void]$reportLines.Add('')
[void]$reportLines.Add('- Name: ' + $result.operatorSignOff.name)
[void]$reportLines.Add('- Date (UTC): ' + $result.operatorSignOff.dateUtc)
[void]$reportLines.Add('- Note: ' + $result.operatorSignOff.note)
[void]$reportLines.Add('')
[void]$reportLines.Add('Passphrase handling: 7-Zip takes the passphrase as a command-line argument, so it is visible to this user''s processes while 7-Zip runs. The database password is passed through the process environment only.')

try {
    $json = $result | ConvertTo-Json -Depth 6
    Write-ReportFile -Path $jsonPath -Text $json
}
catch {
    [void]$reportFailures.Add('the JSON report: ' + $_.Exception.Message)
}
try {
    $md = $reportLines -join [Environment]::NewLine
    Write-ReportFile -Path $mdPath -Text $md
}
catch {
    [void]$reportFailures.Add('the Markdown report: ' + $_.Exception.Message)
}

Write-Host ''
if ($reportFailures.Count -gt 0) {
    Write-Host ('The run finished but the report was not written: ' + ($reportFailures -join '; ') + '. Nothing about the backup itself is affected.') -ForegroundColor Red
}
else {
    Write-Host ('Reports written:' + [Environment]::NewLine + '  ' + $jsonPath + [Environment]::NewLine + '  ' + $mdPath)
}

if ($reportOk) {
    Write-Host ''
    Write-Host 'BACKUP PASSED: dumped, encrypted, checksummed, opened, restored and compared.' -ForegroundColor Green
    Write-Host 'An archive on one disk is not yet a resilient backup. Copy it to independent storage.' -ForegroundColor Yellow
    exit 0
}

Write-Host ''
if ($null -ne $failureMessage) {
    Write-Host ('BACKUP FAILED: ' + $failureMessage) -ForegroundColor Red
}
else {
    Write-Host 'BACKUP FAILED: one or more checks did not pass. Read the table above.' -ForegroundColor Red
}
if ($null -ne $result.cleanup -and -not $result.cleanup.ok) {
    Write-Host ('Cleanup did not finish. Kept: ' + (@($result.cleanup.preserved) -join ', ') + '. Read the cleanup warnings above; any kept cluster must be stopped and deleted by hand.') -ForegroundColor Red
    exit 6
}
if ($reportFailures.Count -gt 0) { exit 7 }
if ($script:ExitCode -eq 1) { exit 5 }
exit $script:ExitCode
