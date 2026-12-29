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
$LogDir      = Join-Path $WorkRoot 'tool-logs'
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
# The decrypted dump the restore step creates. Declared here, before anything is
# written, so the finally block can always hand the cleanup library a path to
# remove, whether the run succeeded, failed or was interrupted.
$plainDump      = ''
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

$restorePrepLibrary = Join-Path $PSScriptRoot 'backup-restore-prep.ps1'
if (-not (Test-Path -LiteralPath $restorePrepLibrary)) {
    throw "Missing restore preparation library: $restorePrepLibrary"
}
. $restorePrepLibrary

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

    # initdb has to create the data directory itself. If the directory already exists,
    # initdb cannot set it up from scratch and only tries to *fix* its permissions, which
    # fails outright on a volume whose ACLs this account may not rewrite - a GitHub
    # Windows runner's temp drive does exactly that, with "could not change permissions
    # of directory ...: Permission denied". Only the parent is created here. The CI job
    # stage0-windows-51 found this; the owner's C:\ run never would.
    $parent = Split-Path -Parent $Cluster.DataDir
    if (-not (Test-Path -LiteralPath $parent)) { $null = New-Item -ItemType Directory -Force -Path $parent }

    # Bounded, and with the output in a file rather than a pipe: pg_ctl leaves a server
    # running, and Windows PowerShell 5.1 waits for an inherited stdout handle to close.
    # The logs go inside $LogDir on purpose: that is the directory the cleanup library
    # removes after a passing run and keeps after a failed one. Anywhere else and the work
    # root could never be empty, so a successful rehearsal would report cleanup failure.
    $initLog = Join-Path $LogDir ($Cluster.Name + '-initdb.log')
    $ctlLog  = Join-Path $LogDir ($Cluster.Name + '-pgctl-start.log')

    $run = Invoke-ToolToLog -FilePath $InitDb -LogFile $initLog -TimeoutSeconds 180 -Arguments @('-D', $Cluster.DataDir, '-U', 'postgres', '-A', 'trust', '--encoding=UTF8', '--locale=C')
    if ($run.TimedOut) { throw ('initdb did not finish within 3 minutes for the ' + $Cluster.Name + ' cluster. Log: ' + $initLog) }
    if ($run.ExitCode -ne 0) { throw ('initdb failed for the ' + $Cluster.Name + ' cluster (exit ' + $run.ExitCode + '). Log: ' + $initLog + ' ' + $run.Output) }

    # Invoke-ToolToLog quotes every argument itself, so the option string is passed plain:
    # a quote typed here would be refused by the argument quoter on purpose.
    $options = '-p ' + $Cluster.Port + ' -c listen_addresses=' + $Loopback
    $run = Invoke-ToolToLog -FilePath $PgCtl -LogFile $ctlLog -TimeoutSeconds 120 -Arguments @('-D', $Cluster.DataDir, '-o', $options, '-l', $Cluster.LogFile, '-t', '60', '-w', 'start')
    if ($run.TimedOut) { throw ('pg_ctl did not return within 2 minutes starting the ' + $Cluster.Name + ' cluster on port ' + $Cluster.Port + '. Server log: ' + $Cluster.LogFile) }
    if ($run.ExitCode -ne 0) { throw ('pg_ctl could not start the ' + $Cluster.Name + ' cluster on port ' + $Cluster.Port + ' (exit ' + $run.ExitCode + '). Log: ' + $ctlLog + '. Server log: ' + $Cluster.LogFile) }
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

    # The restore step writes a decrypted dump under WorkRoot, so WorkRoot must not be
    # inside a source tree or a synced folder. Same guard the production backup applies.
    $walk = $WorkRoot
    while (-not [string]::IsNullOrEmpty($walk)) {
        if (Test-Path -LiteralPath (Join-Path $walk '.git')) {
            throw ("BACKUP REFUSED: the work folder $WorkRoot is inside a git repository (found .git at $walk). The restore step writes a decrypted dump there. Choose a -WorkRoot outside any repository.")
        }
        $parent = Split-Path -Parent $walk
        if ($parent -eq $walk) { break }
        $walk = $parent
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
    # -------------------------------------------- 3. dump and encrypt, one pipe
    Write-Host '3. Dumping and encrypting in a single pass (no plaintext file)...'
    $dumpArgs = @(
        '-Fc', '-Z0', '--no-owner', '--schema=public',
        '-h', $Loopback, '-p', $SourcePort, '-U', 'postgres', '-d', 'rehearsal'
    )
    $dumpQuoted = @($dumpArgs | ForEach-Object { ConvertTo-ToolArgument -Value ([string]$_) })

    # The shell, not .NET, joins pg_dump to 7-Zip. On Windows PowerShell 5.1 a pipe
    # created by .NET put three bytes in front of the PGDMP signature, so the archive
    # it produced could never be restored; the shell pipeline is the form that has been
    # verified. pg_dump's exit code cannot be read from a pipeline, so a failure writes a
    # flag file: 7-Zip reports success even on truncated input, and that must not pass.
    if (-not (Test-Path -LiteralPath $LogDir)) { $null = New-Item -ItemType Directory -Force -Path $LogDir }
    $dumpFlag = Join-Path $LogDir 'dump-failed.flag'
    $dumpLog  = Join-Path $LogDir 'dump-pg_dump.log'
    $zipLog   = Join-Path $LogDir 'dump-7zip.log'
    if (Test-Path -LiteralPath $dumpFlag) { Remove-Item -LiteralPath $dumpFlag -Force }

    $dumpLine = '(' + (ConvertTo-ToolArgument -Value $PgDump) + ' ' + ($dumpQuoted -join ' ') +
        ' 2>' + (ConvertTo-ToolArgument -Value $dumpLog) +
        ' || echo failed>' + (ConvertTo-ToolArgument -Value $dumpFlag) + ') | ' +
        (ConvertTo-ToolArgument -Value $SevenZip) + ' a -t7z -mhe=on -mx=9 -bd -y ' +
        (Format-ShellEnvArgument -Prefix '-p' -Name 'OECI_ARC_PASS') +
        ' -sioeci.dump ' + (ConvertTo-ToolArgument -Value $Archive) +
        ' 2>' + (ConvertTo-ToolArgument -Value $zipLog)

    $dumpEnv = @{
        OECI_ARC_PASS     = $archivePass
        PGCONNECT_TIMEOUT = '20'
        PGOPTIONS         = ''
        PGSERVICEFILE     = ''
    }
    $dumpRun = Invoke-ShellLineToLog -CommandLine $dumpLine -Environment $dumpEnv -LogFile $zipLog -TimeoutSeconds 1800

    $zipExit    = $dumpRun.ExitCode
    $dumpFailed = Test-Path -LiteralPath $dumpFlag
    $dumpExit   = 0
    if ($dumpFailed) { $dumpExit = 1 }

    if ($dumpRun.TimedOut -or $dumpExit -ne 0 -or $zipExit -ne 0 -or -not (Test-Path -LiteralPath $Archive)) {
        if (Test-Path -LiteralPath $Archive) {
            Move-Item -LiteralPath $Archive -Destination ($Archive + '.INCOMPLETE') -Force
            Write-Host '   Partial archive renamed with the .INCOMPLETE suffix.' -ForegroundColor Yellow
        }
        $reason = 'the dump did not finish within 30 minutes'
        if (-not $dumpRun.TimedOut) { $reason = 'pg_dump exit ' + $dumpExit + ', 7-Zip exit ' + $zipExit }
        $tails = ''
        foreach ($logFile in @($dumpLog, $zipLog)) {
            if (Test-Path -LiteralPath $logFile) {
                $lines = @(Get-Content -LiteralPath $logFile -Tail 4 -ErrorAction SilentlyContinue) -join ' | '
                if ($lines) { $tails += ' [' + [System.IO.Path]::GetFileName($logFile) + ': ' + $lines + ']' }
            }
        }
        throw ('The dump or the encryption failed (' + $reason + ').' + $tails + ' No valid archive exists for this run.')
    }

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
    # The archive is decrypted to a file in this run's work folder, checked for the
    # PostgreSQL custom-format signature, and restored from that file. Every stdin pipe
    # tried on Windows PowerShell 5.1 was rejected by pg_restore, while a file argument
    # restored correctly, so this is the pattern the owner's Stage 0 run must use. The
    # plaintext dump is created owner-only, is synthetic data only, and is deleted on
    # every path below - including the interrupted paths.
    if ($archivePass -notmatch '^[0-9A-F]{32}$') {
        throw 'The rehearsal passphrase is not the hex form the restore step expects.'
    }
    if (-not (Test-Path -LiteralPath $LogDir)) { $null = New-Item -ItemType Directory -Force -Path $LogDir }
    $sevenZipLog  = Join-Path $LogDir 'restore-7zip.log'
    $pgRestoreLog = Join-Path $LogDir 'restore-pg_restore.log'
    $plainDump    = Join-Path $WorkRoot 'restore-dump.custom'
    if (Test-Path -LiteralPath $plainDump) { Remove-Item -LiteralPath $plainDump -Force }
    Set-OwnerOnlyFile -Path $plainDump

    Write-Host '   decrypting: 7-Zip writes the dump into this run''s work folder (deleted after the restore)'
    $decryptLine = (ConvertTo-ToolArgument -Value $SevenZip) + ' x -so -y -bd -bso0 ' +
        (Format-ShellEnvArgument -Prefix '-p' -Name 'OECI_ARC_PASS') + ' ' +
        (ConvertTo-ToolArgument -Value $Archive) + ' ' + (Get-ShellNullInput) +
        ' >' + (ConvertTo-ToolArgument -Value $plainDump) +
        ' 2>' + (ConvertTo-ToolArgument -Value $sevenZipLog)
    $decrypt = Invoke-ShellLineToLog -CommandLine $decryptLine -Environment @{ OECI_ARC_PASS = $archivePass } -LogFile $sevenZipLog -TimeoutSeconds 1800
    $unzipExit = $decrypt.ExitCode

    $headerOk   = $false
    $headerText = ''
    $headerHex  = ''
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
            $headerHex = (($head[0..([Math]::Max($got, 1) - 1)] | ForEach-Object { $_.ToString('X2') }) -join ' ')
            $headerOk = ($got -eq 5 -and $headerText -eq 'PGDMP')
        }
        finally { $fs.Close() }
    }
    if (-not $headerOk) {
        if (Test-Path -LiteralPath $plainDump) { Remove-Item -LiteralPath $plainDump -Force -ErrorAction SilentlyContinue }
        $seen = 'no bytes'
        if ($headerText) { $seen = '"' + $headerText + '" (hex ' + $headerHex + ')' }
        throw ('The decrypted data is not a PostgreSQL custom-format dump (7-Zip exit ' + $decrypt.ExitCode +
            ', first bytes ' + $seen + '). Log: ' + $sevenZipLog + '. The archive is not restorable.')
    }

    # Inspect the archive before restoring. The schema SQL remains in memory; only
    # missing roles are created in this disposable cluster, never in the source.
    Write-Host '   inspecting: discovering archive principals with pg_restore --schema-only'
    $schemaSql = Invoke-PgRestoreSchemaInspection -PgRestorePath $PgRestore -DumpPath $plainDump -TimeoutSeconds 1800
    $referencedRoles = @(Get-RestoreRoleNames -SchemaSql $schemaSql)
    $prepareRoles = Build-RestoreRolePreparationSql -ReferencedRoles $referencedRoles
    $prepare = $prepareRoles + [Environment]::NewLine + 'DROP SCHEMA public CASCADE;'
    Invoke-Native -FilePath $Psql -Arguments @('-h', $Loopback, '-p', $RestorePort, '-U', 'postgres', '-d', 'drill', '-v', 'ON_ERROR_STOP=1', '-q', '-c', $prepare) -What 'preparing the restore database'
    Write-Host ('   prepared ' + $referencedRoles.Count + ' referenced role(s) in the isolated cluster')

    Write-Host ('   restoring: pg_restore reads the dump file into ' + $Loopback + ':' + $RestorePort)
    $restoreLine = (ConvertTo-ToolArgument -Value $PgRestore) + ' -h ' + $Loopback + ' -p ' + [string]$RestorePort +
        ' -U postgres -d drill --no-owner --exit-on-error ' + (ConvertTo-ToolArgument -Value $plainDump) +
        ' >' + (ConvertTo-ToolArgument -Value $pgRestoreLog) + ' 2>&1'
    $pipe = Invoke-ShellLineToLog -CommandLine $restoreLine -Environment @{} -LogFile $pgRestoreLog -TimeoutSeconds 1800
    $restoreExit = $pipe.ExitCode

    # Removed as soon as the restore has been attempted, whatever its outcome. The
    # cleanup library removes it again on the paths that never reach this line.
    if (Test-Path -LiteralPath $plainDump) { Remove-Item -LiteralPath $plainDump -Force -ErrorAction SilentlyContinue }

    if ($pipe.TimedOut -or $restoreExit -ne 0) {
        $reason = 'pg_restore exit ' + $restoreExit
        if ($pipe.TimedOut) { $reason = 'the restore did not finish within 30 minutes' }
        $restoreTail = ''
        if (Test-Path -LiteralPath $pgRestoreLog) {
            $lines = @(Get-Content -LiteralPath $pgRestoreLog -Tail 8 -ErrorAction SilentlyContinue) -join ' | '
            if ($lines) { $restoreTail = ' [' + $lines + ']' }
        }
        throw ('The restore failed (' + $reason + ').' + $restoreTail + ' Log: ' + $pgRestoreLog + '. The archive is not restorable.')
    }
    if ($pipe.Output.Length -gt 0) { Write-Host ('   pg_restore said: ' + $pipe.Output) }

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

    # Tool logs are evidence whenever the run did not pass, so a failed or interrupted
    # Stage 0 keeps them and a clean run removes them with the work root. The decrypted
    # dump is the opposite case: it is removed on every path, including a run that failed
    # before the restore reached its own delete.
    $keepLogs = -not $passed
    try {
        $cleanup = Invoke-ClusterCleanup -Clusters $clusters -PgCtlPath $PgCtl -WorkRoot $WorkRoot -Archive $Archive -ToolLogDir $LogDir -PlaintextDump $plainDump -KeepArchive:$KeepArchive -KeepWork:$KeepWork -KeepToolLogs:$keepLogs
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
