<#
.SYNOPSIS
Regression tests for Invoke-ToolToLog and ConvertTo-ToolArgument in
scripts/backup-verify.ps1.

.DESCRIPTION
Runs under Windows PowerShell 5.1 with no PostgreSQL, no 7-Zip, no network and
no credentials. The tests exercise the exact defect that stalled the owner's
drill: a child process that keeps the caller's output handles open after the
caller's own tool has returned. A PowerShell native call waited for that child
to close the handles, so it never returned while a server ran. The runner must
return on the tool's own exit, bounded by its timeout, never on handle closure.

Every assertion is recorded; the script exits 1 if any failed.
#>
$ErrorActionPreference = 'Stop'

$scriptsDir = Split-Path -Parent $PSScriptRoot
$library    = Join-Path $scriptsDir 'backup-verify.ps1'
if (-not (Test-Path -LiteralPath $library)) { throw "Missing $library" }
. $library

$failures = New-Object System.Collections.ArrayList
$checks   = 0

function Assert-True {
    param([bool]$Condition, [string]$Message)
    $script:checks = $script:checks + 1
    if (-not $Condition) {
        [void]$script:failures.Add($Message)
        Write-Host "FAIL  $Message"
        Write-Output ("::error title=tool-runner::$Message")
    }
    else { Write-Host "ok    $Message" }
}

$root = Join-Path ([System.IO.Path]::GetTempPath()) ('oeci-runner-' + [System.Guid]::NewGuid().ToString('N'))
$spaced = Join-Path $root 'log dir with spaces'
$null = New-Item -ItemType Directory -Force -Path $spaced
$cmd = Join-Path $env:SystemRoot 'System32\cmd.exe'
$ping = Join-Path $env:SystemRoot 'System32\PING.EXE'

try {
    # 1. Quoting: a path with spaces is quoted, a plain token is left alone.
    $quoted = ConvertTo-ToolArgument -Value 'C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe'
    Assert-True ($quoted.StartsWith('"') -and $quoted.EndsWith('"')) 'a path with spaces is quoted for the command line'
    Assert-True ((ConvertTo-ToolArgument -Value '--encoding=UTF8') -eq '--encoding=UTF8') 'a plain argument is passed unchanged'

    # 2. A shell metacharacter is refused, not passed to cmd.exe.
    $refused = $false
    try { $null = ConvertTo-ToolArgument -Value 'a&b' } catch { $refused = $true }
    Assert-True $refused 'an argument with & is refused before any process starts'

    Write-Host ('-- ' + '3')
    # 3. The exit code of the tool is returned.
    $run = Invoke-ToolToLog -FilePath $cmd -Arguments @('/c', 'exit', '3') -LogFile (Join-Path $spaced 'exit3.log') -TimeoutSeconds 60
    Assert-True ($run.ExitCode -eq 3 -and -not $run.TimedOut) 'the exit code of the tool is returned (3), not timed out'
    # The tool printed nothing, so its log is empty. That must read back as an empty
    # string, not as a null whose method call throws.
    Assert-True ($run.Output -eq '') 'an empty log is reported as empty output, without error'

    Write-Host ('-- ' + '4')
    # 4. Output lands in the log file, even when the log directory has spaces.
    $run = Invoke-ToolToLog -FilePath $cmd -Arguments @('/c', 'echo', 'hello-from-tool') -LogFile (Join-Path $spaced 'echo.log') -TimeoutSeconds 60
    Assert-True ($run.ExitCode -eq 0 -and $run.Output -match 'hello-from-tool') 'output is captured in the log file, in a directory with spaces'

    Write-Host ('-- ' + '5')
    # 5. A tool that does not finish is stopped at its timeout and reported as such.
    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    $run = Invoke-ToolToLog -FilePath $ping -Arguments @('-n', '60', '127.0.0.1') -LogFile (Join-Path $spaced 'ping.log') -TimeoutSeconds 3
    $watch.Stop()
    Assert-True ($run.TimedOut -and $watch.Elapsed.TotalSeconds -lt 30) 'a tool that runs past its timeout is stopped and reported as timed out'

    Write-Host ('-- ' + '6')
    # 6. The regression itself: a detached child keeps the handles open for 60 seconds
    #    after the tool has returned. The runner must return on the tool's exit, not
    #    wait for the handles to close, so this must not time out.
    $watch = [System.Diagnostics.Stopwatch]::StartNew()
    $run = Invoke-ToolToLog -FilePath $cmd -Arguments @('/c', 'start', '/b', $ping, '-n', '60', '127.0.0.1') -LogFile (Join-Path $spaced 'detached.log') -TimeoutSeconds 20
    $watch.Stop()
    Assert-True (-not $run.TimedOut -and $run.ExitCode -eq 0 -and $watch.Elapsed.TotalSeconds -lt 19) 'a detached child holding the handles does not keep the caller waiting'
}
catch {
    $detail = $_.Exception.Message
    $where = ''
    if ($_.InvocationInfo) { $where = ' at line ' + $_.InvocationInfo.ScriptLineNumber + ': ' + $_.InvocationInfo.Line.Trim() }
    if ($_.ScriptStackTrace) { $where = $where + ' || ' + (($_.ScriptStackTrace -split "`n") -join ' / ') }
    [void]$failures.Add('Unexpected error: ' + $detail + $where)
    Write-Host ('FAIL  unexpected error: ' + $detail + $where)
    Write-Output ('::error title=tool-runner-fatal::' + $detail + $where)
}
finally {
    # Stop any ping left by test 6, then remove only this test's own directory.
    & (Join-Path $env:SystemRoot 'System32\taskkill.exe') /IM PING.EXE /F > $null 2>&1
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host ('Assertions: ' + $checks + ', failures: ' + $failures.Count)
if ($failures.Count -gt 0) {
    foreach ($failure in $failures) { Write-Host ('FAILED  ' + $failure) }
    exit 1
}
Write-Host 'All tool-runner regression tests passed.'
exit 0
