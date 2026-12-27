param([int]$Variant, [string]$PgBin, [string]$Root)
$ErrorActionPreference = 'Continue'
$pgctl  = Join-Path $PgBin 'pg_ctl.exe'
$initdb = Join-Path $PgBin 'initdb.exe'
$data   = Join-Path $Root ('v' + $Variant)
$log    = Join-Path $Root ('server-' + $Variant + '.log')
$out    = Join-Path $Root ('probe-' + $Variant + '.txt')
$port   = 55500 + $Variant
New-Item -ItemType Directory -Path $Root -Force | Out-Null
function Note([string]$m) { Add-Content -LiteralPath $out -Value ((Get-Date).ToString('HH:mm:ss') + ' ' + $m) }
Note ('variant ' + $Variant + ' pgbin=' + $PgBin + ' initdb exists=' + (Test-Path -LiteralPath $initdb) + ' pg_ctl exists=' + (Test-Path -LiteralPath $pgctl))
$null = & $initdb -D $data -A trust -U postgres --encoding=UTF8 --locale=C > (Join-Path $Root ('initdb-' + $Variant + '.log')) 2>&1
Note ('initdb exit ' + [string]$LASTEXITCODE)
$opts = '-p ' + $port + ' -c listen_addresses=127.0.0.1 -c unix_socket_directories=' + $data
Note 'pg_ctl start begins'
$code = -999
switch ($Variant) {
  1 { $null = & $pgctl -D $data -l $log -o $opts -w start; $code = $LASTEXITCODE }
  2 { & $pgctl -D $data -l $log -o $opts -w start > (Join-Path $Root 'pgctl-2.out') 2>&1; $code = $LASTEXITCODE }
  { $_ -eq 4 -or $_ -eq 5 } {
      $stdin = ' <nul '
      if ($Variant -eq 5) { $stdin = ' ' }
      $cmdline = '"' + $pgctl + '" -D "' + $data + '" -l "' + $log + '" -o "' + $opts + '" -w start' + $stdin + '>"' + (Join-Path $Root ('pgctl-' + $Variant + '.out')) + '" 2>&1'
      $p = New-Object System.Diagnostics.Process
      $p.StartInfo.FileName = $env:ComSpec
      $p.StartInfo.Arguments = '/d /s /c "' + $cmdline + '"'
      $p.StartInfo.UseShellExecute = $false
      $null = $p.Start()
      $null = $p.WaitForExit(150000)
      $code = $p.ExitCode
    }
}
Note ('pg_ctl start returned exit ' + [string]$code)
if (Test-Path -LiteralPath $log) { Note ('server log tail: ' + ((Get-Content -LiteralPath $log -Tail 2) -join ' | ')) }
& $pgctl -D $data -m fast -w stop > (Join-Path $Root ('stop-' + $Variant + '.out')) 2>&1
Note ('stop exit ' + [string]$LASTEXITCODE)
