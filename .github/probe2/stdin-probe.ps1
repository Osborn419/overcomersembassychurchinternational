param([string]$PgBin, [string]$Root)
$ErrorActionPreference = 'Continue'
. (Join-Path $env:GITHUB_WORKSPACE 'scripts\backup-verify.ps1')
$port = 55600
$data = Join-Path $Root 'src'
$logs = Join-Path $Root 'logs'
New-Item -ItemType Directory -Path $logs -Force | Out-Null
$psql = Join-Path $PgBin 'psql.exe'; $pgctl = Join-Path $PgBin 'pg_ctl.exe'; $initdb = Join-Path $PgBin 'initdb.exe'
$createdb = Join-Path $PgBin 'createdb.exe'; $pgdump = Join-Path $PgBin 'pg_dump.exe'; $pgrestore = Join-Path $PgBin 'pg_restore.exe'
$script:all = New-Object System.Collections.ArrayList
function Say([string]$m) { [void]$script:all.Add($m) }

$r = Invoke-ToolToLog -FilePath $initdb -LogFile (Join-Path $logs 'initdb.log') -TimeoutSeconds 180 -Arguments @('-D', $data, '-A', 'trust', '-U', 'postgres', '--encoding=UTF8', '--locale=C')
Say ('initdb exit ' + $r.ExitCode)
$opts = '-p ' + $port + ' -c listen_addresses=127.0.0.1 -c unix_socket_directories=' + $data
$cmdline = '"' + $pgctl + '" -D "' + $data + '" -l "' + (Join-Path $logs 'server.log') + '" -o "' + $opts + '" -t 60 -w start'
$p = New-Object System.Diagnostics.Process
$p.StartInfo.FileName = $env:ComSpec
$p.StartInfo.Arguments = '/d /s /c "' + $cmdline + ' <nul >"' + (Join-Path $logs 'pgctl.out') + '" 2>&1"'
$p.StartInfo.UseShellExecute = $false
$null = $p.Start(); $null = $p.WaitForExit(150000)
Say ('pg_ctl start exit ' + $p.ExitCode)

foreach ($db in @('src', 'dst_file', 'dst_net', 'dst_cmd', 'dst_typepipe', 'dst_7zpipe')) {
    $r = Invoke-ToolToLog -FilePath $createdb -LogFile (Join-Path $logs ('createdb-' + $db + '.log')) -TimeoutSeconds 60 -Arguments @('-h', '127.0.0.1', '-p', [string]$port, '-U', 'postgres', $db)
    Say ('createdb ' + $db + ' exit ' + $r.ExitCode)
}
$r = Invoke-ToolToLog -FilePath $psql -LogFile (Join-Path $logs 'psql-fill.log') -TimeoutSeconds 120 -Arguments @('-h', '127.0.0.1', '-p', [string]$port, '-U', 'postgres', '-d', 'src', '-X', '-q', '-c', 'create table t as select g as n from generate_series(1,500) g')
Say ('fill exit ' + $r.ExitCode + ' ' + $r.Output)

$dump = Join-Path $Root 'probe.dump'
$r = Invoke-ToolToLog -FilePath $pgdump -LogFile (Join-Path $logs 'pgdump.log') -TimeoutSeconds 180 -Arguments @('-h', '127.0.0.1', '-p', [string]$port, '-U', 'postgres', '-d', 'src', '-Fc', '-f', $dump)
Say ('pg_dump exit ' + $r.ExitCode + ' ' + $r.Output)
$bytes = [System.IO.File]::ReadAllBytes($dump)
$head = @(); for ($i = 0; $i -lt [Math]::Min(16, $bytes.Length); $i++) { $head += ('{0:X2}' -f $bytes[$i]) }
Say ('dump size ' + $bytes.Length + ' head ' + ($head -join ' '))

# A: pg_restore reads a named file.
$r = Invoke-ToolToLog -FilePath $pgrestore -LogFile (Join-Path $logs 'restore-file.log') -TimeoutSeconds 180 -Arguments @('-h', '127.0.0.1', '-p', [string]$port, '-U', 'postgres', '-d', 'dst_file', '--no-owner', '--exit-on-error', $dump)
Say ('A file-argument: exit ' + $r.ExitCode + ' ' + $r.Output)

# B: .NET pipe, the same way the production restore feeds pg_restore.
$pr = New-Object System.Diagnostics.Process
$pr.StartInfo.FileName = $pgrestore
$pr.StartInfo.Arguments = '-h 127.0.0.1 -p ' + $port + ' -U postgres -d dst_net --no-owner --exit-on-error'
$pr.StartInfo.UseShellExecute = $false
$pr.StartInfo.RedirectStandardInput = $true
$pr.StartInfo.RedirectStandardError = $true
$pr.StartInfo.CreateNoWindow = $true
$null = $pr.Start()
$errTask = $pr.StandardError.ReadToEndAsync()
$pr.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
$pr.StandardInput.BaseStream.Close()
$null = $pr.WaitForExit(120000)
$err = $errTask.Result
Say ('B dotnet-pipe: exit ' + $pr.ExitCode + ' ' + (($err -replace "`r?`n", ' | ')))

# C: cmd pipeline through a .cmd file.
$pipe = Join-Path $Root 'pipe.cmd'
Set-Content -LiteralPath $pipe -Encoding ASCII -Value @('@echo off', ('"' + $pgrestore + '" -h 127.0.0.1 -p ' + $port + ' -U postgres -d dst_cmd --no-owner --exit-on-error < "' + $dump + '"'))
$r = Invoke-ToolToLog -FilePath $pipe -LogFile (Join-Path $logs 'restore-cmd.log') -TimeoutSeconds 180
Say ('C cmd-redirect: exit ' + $r.ExitCode + ' ' + $r.Output)

# E: a pipe created by cmd: type file | pg_restore
$pipeE = Join-Path $Root 'typepipe.cmd'
Set-Content -LiteralPath $pipeE -Encoding ASCII -Value @('@echo off', ('type "' + $dump + '" | "' + $pgrestore + '" -h 127.0.0.1 -p ' + $port + ' -U postgres -d dst_typepipe --no-owner --exit-on-error'))
$r = Invoke-ToolToLog -FilePath $pipeE -LogFile (Join-Path $logs 'restore-typepipe.log') -TimeoutSeconds 180
Say ('E cmd-type-pipe: exit ' + $r.ExitCode + ' ' + $r.Output)

# D: the production shape, 7-Zip encrypted archive piped by cmd into pg_restore.
$sevenZip = 'C:\Program Files\7-Zip\7z.exe'
$arc = Join-Path $Root 'probe.7z'
$mk = Join-Path $Root 'mkarc.cmd'
Set-Content -LiteralPath $mk -Encoding ASCII -Value @('@echo off', ('"' + $sevenZip + '" a -t7z -mhe=on -mx=1 -bd -y -pPROBEPASS -si"oeci.dump" "' + $arc + '" < "' + $dump + '"'))
$r = Invoke-ToolToLog -FilePath $mk -LogFile (Join-Path $logs 'mkarc.log') -TimeoutSeconds 180
Say ('archive exit ' + $r.ExitCode)
$pipeD = Join-Path $Root '7zpipe.cmd'
Set-Content -LiteralPath $pipeD -Encoding ASCII -Value @('@echo off', ('"' + $sevenZip + '" x -so -y -bd -bso0 -pPROBEPASS "' + $arc + '" | "' + $pgrestore + '" -h 127.0.0.1 -p ' + $port + ' -U postgres -d dst_7zpipe --no-owner --exit-on-error'))
$r = Invoke-ToolToLog -FilePath $pipeD -LogFile (Join-Path $logs 'restore-7zpipe.log') -TimeoutSeconds 180
Say ('D 7z-cmd-pipe: exit ' + $r.ExitCode + ' ' + $r.Output)

$r = Invoke-ToolToLog -FilePath $pgctl -LogFile (Join-Path $logs 'stop.log') -TimeoutSeconds 120 -Arguments @('-D', $data, '-m', 'fast', '-w', 'stop')
Say ('stop exit ' + $r.ExitCode)
$joined = ($script:all -join ' || ')
if ($joined.Length -gt 4000) { $joined = $joined.Substring(0, 4000) }
Write-Output ('::notice title=stdin-probe-all::' + $joined)
