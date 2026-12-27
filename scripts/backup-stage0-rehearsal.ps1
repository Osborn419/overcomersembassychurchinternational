<#
.SYNOPSIS
Stage 0 rehearsal for the church backup procedure. Synthetic data only.

.DESCRIPTION
Proves, on the owner's own Windows machine, that the backup chain works:
a local dump, encrypted with 7-Zip, restored into a second local cluster, and
compared row for row.

Everything here is local. It never contacts Supabase, never reads a production
credential, never requires a CA certificate or a project reference, and never
touches the application database. The only network address it uses is 127.0.0.1.

Two separate PostgreSQL clusters are used, so the restore cannot damage the
source:

    source : port 55432, database 'rehearsal', built by the SQL fixture
    restore: port 55433, database 'drill',    loaded from the encrypted archive

The production procedure in docs/OPERATIONS.md is not called from here and is
not affected by it. Windows 11 and the real production backup remain unverified
until the owner runs this and then a real drill.

.PARAMETER PgBin
Directory holding initdb.exe, pg_ctl.exe, createdb.exe, psql.exe, pg_dump.exe
and pg_restore.exe. Defaults to the PostgreSQL 17 install path.

.PARAMETER SevenZip
Path to 7z.exe. It must be the real 7-Zip; the archive it produces is verified.

.PARAMETER WorkRoot
Parent directory for the two throwaway clusters. Removed at the end unless
-KeepWork is given.

.EXAMPLE
powershell.exe -ExecutionPolicy Bypass -File .\scripts\backup-stage0-rehearsal.ps1
#>
[CmdletBinding()]
param(
    [string]$PgBin    = 'C:\Program Files\PostgreSQL\17\bin',
    [string]$SevenZip = 'C:\Program Files\7-Zip\7z.exe',
    [string]$WorkRoot = 'C:\oeci-stage0',
    [switch]$KeepWork,
    [switch]$KeepArchive
)

$ErrorActionPreference = 'Stop'

# Fixed, because they are part of the contract this rehearsal proves.
$Loopback    = '127.0.0.1'
$SourcePort  = 55432
$RestorePort = 55433

$InitDb   = Join-Path $PgBin 'initdb.exe'
$PgCtl    = Join-Path $PgBin 'pg_ctl.exe'
$CreateDb = Join-Path $PgBin 'createdb.exe'
$Psql     = Join-Path $PgBin 'psql.exe'
$PgDump   = Join-Path $PgBin 'pg_dump.exe'
$PgRestore = Join-Path $PgBin 'pg_restore.exe'

$SourceData  = Join-Path $WorkRoot 'source'
$RestoreData = Join-Path $WorkRoot 'restore'
$Archive     = Join-Path $WorkRoot 'stage0-rehearsal.7z'
$Fixture     = Join-Path $PSScriptRoot 'sql\backup-rehearsal-fixture.sql'

# Registered BEFORE anything is created, so cleanup covers a partial initdb and a
# partial startup as well as a normal run.
$sourceCluster = [pscustomobject]@{
    Name    = 'source'
    DataDir = $SourceData
    Port    = $SourcePort
    LogFile = (Join-Path $SourceData 'postgres.log')
    Started = $false
}
$restoreCluster = [pscustomobject]@{
    Name    = 'restore'
    DataDir = $RestoreData
    Port    = $RestorePort
    LogFile = (Join-Path $RestoreData 'postgres.log')
    Started = $false
}
$clusters       = @($sourceCluster, $restoreCluster)
$passed         = $false
$failureMessage = $null
# Replaced by the real result in the finally block; pessimistic until then, so a
# crash before cleanup can never be reported as success.
$cleanup        = [pscustomobject]@{ Ok = $false; Preserved = @() }

# Stopping, verifying and removing the clusters lives in its own file so the
# cleanup rules can be tested on their own.
$cleanupLibrary = Join-Path $PSScriptRoot 'backup-cluster-cleanup.ps1'
if (-not (Test-Path -LiteralPath $cleanupLibrary)) {
    throw "Missing cleanup library: $cleanupLibrary"
}
. $cleanupLibrary

# Comparing query results, which is where PowerShell array unrolling bites,
# lives in its own tested file too.
$verifyLibrary = Join-Path $PSScriptRoot 'backup-verify.ps1'
if (-not (Test-Path -LiteralPath $verifyLibrary)) {
    throw "Missing verification library: $verifyLibrary"
}
. $verifyLibrary

function Invoke-Native {
    param(
        [Parameter(Mandatory)][string]$FilePath,
        [string[]]$Arguments = @(),
        [Parameter(Mandatory)][string]$What
    )
    Write-Verbose "$What -> $FilePath $($Arguments -join ' ')"
    & $FilePath @Arguments
    $code = $LASTEXITCODE
    if ($code -ne 0) {
        throw "$What failed with exit code $code."
    }
}

function Invoke-Psql {
    param(
        [Parameter(Mandatory)][int]$Port,
        [Parameter(Mandatory)][string]$Database,
        [Parameter(Mandatory)][string]$Query
    )
    $rows = & $Psql -h $Loopback -p $Port -U postgres -d $Database -At -c $Query
    $code = $LASTEXITCODE
    if ($code -ne 0) {
        throw "psql failed on database '$Database' (exit code $code)."
    }
    if ($null -eq $rows) { return @() }
    return @($rows)
}

function Start-ScratchCluster {
    param([Parameter(Mandatory)]$Cluster)
    if (Test-Path -LiteralPath $Cluster.DataDir) {
        throw "The cluster directory already exists: $($Cluster.DataDir). Remove it, or run without -KeepWork after a previous run."
    }
    $null = New-Item -ItemType Directory -Force -Path $Cluster.DataDir
    Invoke-Native -FilePath $InitDb -Arguments @('-D', $Cluster.DataDir, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=C') -What ('initdb for the ' + $Cluster.Name + ' cluster')
    $options = '-p ' + $Cluster.Port + ' -c listen_addresses=' + $Loopback
    Invoke-Native -FilePath $PgCtl -Arguments @('-D', $Cluster.DataDir, '-o', $options, '-l', $Cluster.LogFile, '-w', 'start') -What ('starting the ' + $Cluster.Name + ' cluster on port ' + $Cluster.Port)
    $Cluster.Started = $true
}

function New-RehearsalPassphrase {
    $bytes = New-Object byte[] 24
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ([System.BitConverter]::ToString($bytes)).Replace('-', '').Substring(0, 32)
}

Write-Host 'STAGE 0 - synthetic backup rehearsal (no Supabase, no production data)'
Write-Host "  source cluster : $Loopback port $SourcePort (database rehearsal)"
Write-Host "  restore cluster: $Loopback port $RestorePort (database drill)"
Write-Host ''

try {
    # ---------------------------------------------------------------- preflight
    foreach ($tool in @($InitDb, $PgCtl, $CreateDb, $Psql, $PgDump, $PgRestore)) {
        if (-not (Test-Path -LiteralPath $tool)) { throw "Missing PostgreSQL program: $tool. Install the PostgreSQL 17 server component." }
    }
    if (-not (Test-Path -LiteralPath $SevenZip)) { throw "7-Zip not found at $SevenZip." }
    if (-not (Test-Path -LiteralPath $Fixture)) { throw "Fixture not found at $Fixture." }

    foreach ($port in @($SourcePort, $RestorePort)) {
        $inUse = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue
        if ($inUse) { throw "Port $port is already in use. Stop that server first; this rehearsal needs both ports free." }
    }
    if (Test-Path -LiteralPath $WorkRoot) {
        $leftover = Get-ChildItem -LiteralPath $WorkRoot -Force
        if ($leftover) { throw "$WorkRoot already contains files. Move them aside or pass a different -WorkRoot." }
    }

    $archivePass = New-RehearsalPassphrase
    $null = New-Item -ItemType Directory -Force -Path $WorkRoot

    # ------------------------------------------------- 1. source cluster + data
    Write-Host '1. Creating the source cluster and loading synthetic data...'
    Start-ScratchCluster -Cluster $sourceCluster

    Invoke-Native -FilePath $CreateDb -Arguments @('-h', $Loopback, '-p', $SourcePort, '-U', 'postgres', '-T', 'template0', 'rehearsal') -What 'createdb rehearsal'
    Invoke-Native -FilePath $Psql -Arguments @('-h', $Loopback, '-p', $SourcePort, '-U', 'postgres', '-d', 'rehearsal', '-v', 'ON_ERROR_STOP=1', '-q', '-f', $Fixture) -What 'loading the fixture'

    # ---------------------------------------------- 2. restore cluster, prepared
    Write-Host '2. Creating the isolated restore cluster...'
    Start-ScratchCluster -Cluster $restoreCluster

    Invoke-Native -FilePath $CreateDb -Arguments @('-h', $Loopback, '-p', $RestorePort, '-U', 'postgres', '-T', 'template0', 'drill') -What 'createdb drill'
    $prepare = @'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END
$$;
DROP SCHEMA public CASCADE;
'@
    Invoke-Native -FilePath $Psql -Arguments @('-h', $Loopback, '-p', $RestorePort, '-U', 'postgres', '-d', 'drill', '-v', 'ON_ERROR_STOP=1', '-q', '-c', $prepare) -What 'preparing the restore database'

    # -------------------------------------------- 3. dump and encrypt, one pipe
    Write-Host '3. Dumping and encrypting in a single pass (no plaintext file)...'
    $dumpArgs = @(
        '-Fc', '-Z0', '--no-owner', '--schema=public',
        '-h', $Loopback, '-p', $SourcePort, '-U', 'postgres', '-d', 'rehearsal'
    )

    $pDump = New-Object System.Diagnostics.Process
    $pDump.StartInfo.FileName               = $PgDump
    $pDump.StartInfo.Arguments              = ($dumpArgs -join ' ')
    $pDump.StartInfo.UseShellExecute        = $false
    $pDump.StartInfo.RedirectStandardOutput = $true
    $pDump.StartInfo.CreateNoWindow         = $true

    $pZip = New-Object System.Diagnostics.Process
    $pZip.StartInfo.FileName              = $SevenZip
    $pZip.StartInfo.Arguments             = 'a -t7z -mhe=on -mx=9 -bd -y -p"' + $archivePass + '" -si"oeci.dump" "' + $Archive + '"'
    $pZip.StartInfo.UseShellExecute       = $false
    $pZip.StartInfo.RedirectStandardInput = $true
    $pZip.StartInfo.CreateNoWindow        = $true

    $streamOk = $false
    try {
        $null = $pDump.Start()
        $null = $pZip.Start()
        $pDump.StandardOutput.BaseStream.CopyTo($pZip.StandardInput.BaseStream, 81920)
        $streamOk = $true
    }
    finally {
        if ($pZip -and $pZip.StartInfo.RedirectStandardInput) {
            try { $pZip.StandardInput.BaseStream.Close() } catch { }
        }
        foreach ($proc in @($pDump, $pZip)) {
            if (-not $proc) { continue }
            try {
                if (-not $proc.HasExited -and -not $proc.WaitForExit(60000)) { $proc.Kill() }
                $null = $proc.WaitForExit(10000)
            }
            catch { }
        }
    }

    $dumpExit = if ($pDump -and $pDump.HasExited) { $pDump.ExitCode } else { -1 }
    $zipExit  = if ($pZip  -and $pZip.HasExited)  { $pZip.ExitCode }  else { -1 }
    if (-not $streamOk -or $dumpExit -ne 0 -or $zipExit -ne 0) {
        throw "The dump or the encryption failed (pg_dump $dumpExit, 7-Zip $zipExit). Incomplete output: $Archive"
    }
    if (-not (Test-Path -LiteralPath $Archive)) { throw "No archive was produced at $Archive." }

    # ---------------------------------------------------- 4. verify the archive
    Write-Host '4. Verifying the encrypted archive...'
    Get-FileHash -Algorithm SHA256 -Path $Archive |
        ForEach-Object { "$($_.Hash)  $([IO.Path]::GetFileName($Archive))" } |
        Set-Content -Encoding ASCII "$Archive.sha256"

    $expected = ((Get-Content -LiteralPath "$Archive.sha256" -Raw) -split '\s+')[0]
    $actual   = (Get-FileHash -Algorithm SHA256 -Path $Archive).Hash
    if ($actual -ne $expected) { throw 'The archive SHA-256 does not match the value just written.' }

    # A wrong passphrase is supposed to fail, so its output is captured and
    # reported as the expected outcome instead of scrolling past like a fault.
    $wrong = Invoke-CapturedProcess -FilePath $SevenZip -Arguments @('t', '-bd', '-pTHIS-IS-NOT-THE-PASSPHRASE', ('"' + $Archive + '"')) -TimeoutSeconds 300
    if ($wrong.ExitCode -eq 0) { throw 'The archive opened with a wrong passphrase: it is not encrypted.' }
    Write-Host ('   Wrong passphrase rejected (expected), 7-Zip exit code ' + $wrong.ExitCode + '.')

    $listing = & $SevenZip l -bd ('-p' + $archivePass) $Archive
    $listCode = $LASTEXITCODE
    if ($listCode -ne 0) { throw "7-Zip could not list the archive with the real passphrase (exit code $listCode)." }
    if (-not ($listing | Select-String 'oeci\.dump')) { throw 'The archive does not contain oeci.dump.' }

    & $SevenZip t -bd ('-p' + $archivePass) $Archive | Out-Null
    $testCode = $LASTEXITCODE
    if ($testCode -ne 0) { throw "7-Zip integrity test failed (exit code $testCode)." }

    # ------------------------------------------------------- 5. restore, isolated
    Write-Host '5. Restoring into the isolated cluster...'
    # Decryption and restore are also two native processes joined by .NET
    # streams, not by a shell pipeline: binary-safe, and both exit codes are
    # readable on their own.
    $pUnzip = New-Object System.Diagnostics.Process
    $pUnzip.StartInfo.FileName               = $SevenZip
    $pUnzip.StartInfo.Arguments              = 'x -so -y -bd -bso0 -p"' + $archivePass + '" "' + $Archive + '"'
    $pUnzip.StartInfo.UseShellExecute        = $false
    $pUnzip.StartInfo.RedirectStandardOutput = $true
    $pUnzip.StartInfo.CreateNoWindow         = $true

    $pRestore = New-Object System.Diagnostics.Process
    $pRestore.StartInfo.FileName              = $PgRestore
    $pRestore.StartInfo.Arguments             = '-h ' + $Loopback + ' -p ' + $RestorePort + ' -U postgres -d drill --no-owner --exit-on-error'
    $pRestore.StartInfo.UseShellExecute       = $false
    $pRestore.StartInfo.RedirectStandardInput = $true
    $pRestore.StartInfo.CreateNoWindow        = $true

    $restoreStreamOk = $false
    try {
        $null = $pUnzip.Start()
        $null = $pRestore.Start()
        $pUnzip.StandardOutput.BaseStream.CopyTo($pRestore.StandardInput.BaseStream, 81920)
        $restoreStreamOk = $true
    }
    finally {
        if ($pRestore -and $pRestore.StartInfo.RedirectStandardInput) {
            try { $pRestore.StandardInput.BaseStream.Close() } catch { }
        }
        foreach ($proc in @($pUnzip, $pRestore)) {
            if (-not $proc) { continue }
            try {
                if (-not $proc.HasExited -and -not $proc.WaitForExit(60000)) { $proc.Kill() }
                $null = $proc.WaitForExit(10000)
            }
            catch { }
        }
    }

    $unzipExit   = if ($pUnzip   -and $pUnzip.HasExited)   { $pUnzip.ExitCode }   else { -1 }
    $restoreExit = if ($pRestore -and $pRestore.HasExited) { $pRestore.ExitCode } else { -1 }
    if (-not $restoreStreamOk -or $unzipExit -ne 0 -or $restoreExit -ne 0) {
        throw "The restore failed (7-Zip $unzipExit, pg_restore $restoreExit). The archive is not restorable."
    }

    # ------------------------------------------------- 6. compare the two locals
    Write-Host '6. Comparing the source and the restored database...'
    $gen = @'
SELECT string_agg(format('SELECT %L::text AS table_name, count(*)::bigint AS rows FROM public.%I',
                         c.relname, c.relname), ' UNION ALL ' ORDER BY c.relname) || ' ORDER BY 1'
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r'
'@

    # Every query result goes through @(...): PowerShell unrolls an array that
    # one function returns to another, so a single-row result arrives as a bare
    # string and $value[0] would be its first character. The row count is
    # checked before anything is indexed, and missing or duplicate rows fail.
    $sourceCountSql = Get-SingleRow -Rows @(Invoke-Psql -Port $SourcePort -Database rehearsal -Query $gen) -What 'the count query generator on the source database'
    $restoreCountSql = Get-SingleRow -Rows @(Invoke-Psql -Port $RestorePort -Database drill -Query $gen) -What 'the count query generator on the restored database'

    $sourceLines = Get-MultiRow -Rows @(Invoke-Psql -Port $SourcePort -Database rehearsal -Query $sourceCountSql) -What 'the per-table row counts on the source database'
    $restoreLines = Get-MultiRow -Rows @(Invoke-Psql -Port $RestorePort -Database drill -Query $restoreCountSql) -What 'the per-table row counts on the restored database'

    $sourceNames  = @($sourceLines  | ForEach-Object { ($_ -split '\|')[0] })
    $restoreNames = @($restoreLines | ForEach-Object { ($_ -split '\|')[0] })

    if (Compare-Object -ReferenceObject $sourceNames -DifferenceObject $restoreNames) {
        throw 'The restored table set does not match the source.'
    }
    if (Compare-Object -ReferenceObject $sourceLines -DifferenceObject $restoreLines) {
        throw 'Row counts differ between the source and the restored database.'
    }

    # ------------------------------------------------- 7. spot checks on content
    Write-Host '7. Checking content, RLS state and grants...'

    # The complete "length:md5" value of the 20,000-character message, compared
    # in full and then checked against the expected length.
    $wideSourceRows = @(Invoke-Psql -Port $SourcePort -Database rehearsal -Query "SELECT length(message)::text || ':' || md5(message) FROM contact_messages WHERE reference = 'CCCCCCCCCCCCCCCCCCCC'")
    $wideRestoredRows = @(Invoke-Psql -Port $RestorePort -Database drill -Query "SELECT length(message)::text || ':' || md5(message) FROM contact_messages WHERE reference = 'CCCCCCCCCCCCCCCCCCCC'")
    $wide = Assert-RoundTripEqual -Source $wideSourceRows -Restored $wideRestoredRows -What 'the 20,000-character message'
    $null = Assert-LengthField -Value $wide -Expected 20000 -What 'the restored 20,000-character message'

    # The complete md5 of the non-ASCII message, not its first character.
    $uniSourceRows = @(Invoke-Psql -Port $SourcePort -Database rehearsal -Query "SELECT md5(message) FROM contact_messages WHERE reference = 'AAAAAAAAAAAAAAAAAAAA'")
    $uniRestoredRows = @(Invoke-Psql -Port $RestorePort -Database drill -Query "SELECT md5(message) FROM contact_messages WHERE reference = 'AAAAAAAAAAAAAAAAAAAA'")
    $uni = Assert-RoundTripEqual -Source $uniSourceRows -Restored $uniRestoredRows -What 'the non-ASCII message hash'
    $null = Assert-Md5 -Value $uni -What 'the restored non-ASCII message hash'

    $rls = Get-MultiRow -Rows @(Invoke-Psql -Port $RestorePort -Database drill -Query "SELECT relname || '=' || relrowsecurity::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity ORDER BY relname") -What 'the row level security list on the restored database'
    if (-not ($rls -contains 'contact_messages=true')) { throw 'RLS is not enabled on contact_messages after the restore.' }
    if (-not ($rls -contains 'prayer_requests=true')) { throw 'RLS is not enabled on prayer_requests after the restore.' }

    # The complete 'false' privilege result, not its first character.
    $anon = Get-SingleRow -Rows @(Invoke-Psql -Port $RestorePort -Database drill -Query "SELECT has_table_privilege('anon', 'public.contact_messages', 'SELECT')::text") -What 'the anon SELECT privilege on contact_messages in the restored database'
    $null = Assert-ExactValue -Value $anon -Expected 'false' -What 'the anon SELECT privilege on contact_messages in the restored database'

    $rows = @($restoreLines)
    Write-Host ''
    $rows | ForEach-Object { Write-Host "  $_" }
    $passed = $true
}
catch {
    # Recorded, not printed: cleanup runs first, and the reason is reported last
    # so it cannot be lost among cleanup warnings.
    $failureMessage = $_.Exception.Message
}
finally {
    Write-Host ''
    Write-Host 'Cleaning up the two throwaway clusters (each is stopped and verified before deletion)...'

    try {
        $cleanup = Invoke-ClusterCleanup -Clusters $clusters -PgCtlPath $PgCtl -WorkRoot $WorkRoot -Archive $Archive -KeepArchive:$KeepArchive -KeepWork:$KeepWork
    }
    catch {
        Write-Warning ('Cleanup itself failed: ' + $_.Exception.Message)
        $cleanup = [pscustomobject]@{ Ok = $false; Preserved = @($WorkRoot) }
    }

    if ($KeepArchive -and (Test-Path -LiteralPath $Archive)) {
        Write-Host "Archive kept for inspection: $Archive"
    }

    Remove-Variable archivePass -ErrorAction SilentlyContinue
}

$outcome = Get-Stage0Outcome -Passed $passed -CleanupOk $cleanup.Ok -FailureMessage $failureMessage -Preserved $cleanup.Preserved

Write-Host ''
foreach ($line in $outcome.Lines) {
    if ($outcome.ExitCode -eq 0) { Write-Host $line -ForegroundColor Green }
    else { Write-Host $line -ForegroundColor Red }
}
exit $outcome.ExitCode
