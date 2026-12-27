<#
.SYNOPSIS
Row-shape-safe comparison helpers for the Stage 0 rehearsal.

.DESCRIPTION
PowerShell enumerates arrays returned from functions. A query that produces one
row therefore reaches the caller as a bare string, not as a one-element array,
and $value[0] is then only the first character of the value. A 20,000 character
message whose check is "20000:<md5>" was compared as '2' against '20000' and
failed, even though the restore was perfect.

Every helper here takes the rows through @(...) at the call site and decides on
the complete value. Missing rows, duplicate rows and malformed values fail
closed with a diagnostic that names what was being checked.

Nothing in this file talks to PostgreSQL, 7-Zip or the network, so the whole
file is exercised by scripts/tests/backup-verify.tests.ps1 under Windows
PowerShell 5.1.
#>

function Get-SingleRow {
    <#
      Returns the single value of a query that must produce exactly one row.
      Callers pass @(Invoke-Psql ...), so a one-row result is still an array
      here; indexing is only done after the row count has been proven.
    #>
    [CmdletBinding()]
    param(
        [object[]]$Rows = @(),
        [Parameter(Mandatory)][string]$What
    )

    $items = @($Rows)
    if ($items.Count -eq 0) {
        throw ("{0} returned no rows. The expected row is missing, or the query is wrong." -f $What)
    }
    if ($items.Count -gt 1) {
        throw ("{0} returned {1} rows but exactly one was expected, so the comparison would be ambiguous." -f $What, $items.Count)
    }

    return [string]$items[0]
}

function Get-MultiRow {
    <#
      Returns every row of a query that must produce at least one row, as an
      array even when only one row came back.
    #>
    [CmdletBinding()]
    param(
        [object[]]$Rows = @(),
        [Parameter(Mandatory)][string]$What
    )

    $items = @($Rows)
    if ($items.Count -eq 0) {
        throw ("{0} returned no rows. The expected rows are missing, or the query is wrong." -f $What)
    }

    return , $items
}

function Assert-RoundTripEqual {
    <#
      Compares the complete source value with the complete restored value and
      returns the restored one. Both sides must be exactly one row.
    #>
    [CmdletBinding()]
    param(
        [object[]]$Source = @(),
        [object[]]$Restored = @(),
        [Parameter(Mandatory)][string]$What
    )

    $sourceValue = Get-SingleRow -Rows $Source -What ($What + ' in the source database')
    $restoredValue = Get-SingleRow -Rows $Restored -What ($What + ' in the restored database')

    if (-not [string]::Equals($sourceValue, $restoredValue, [System.StringComparison]::Ordinal)) {
        throw ("{0} did not survive the round trip (source '{1}', restored '{2}')." -f $What, $sourceValue, $restoredValue)
    }

    return $restoredValue
}

function Assert-LengthField {
    <#
      Checks a "<length>:<md5>" value: the length must be exactly $Expected and
      the digest must be a 32 character lowercase hex md5. The whole value is
      examined, never its first character.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Value,
        [Parameter(Mandatory)][int]$Expected,
        [Parameter(Mandatory)][string]$What
    )

    $parts = @($Value -split ':', 2)
    if ($parts.Count -ne 2) {
        throw ("{0} did not return 'length:md5' (got '{1}')." -f $What, $Value)
    }
    if ($parts[0] -ne ([string]$Expected)) {
        throw ("{0} is {1} characters, not {2}." -f $What, $parts[0], $Expected)
    }
    if ($parts[1] -cnotmatch '^[0-9a-f]{32}$') {
        throw ("{0} returned a malformed md5 ('{1}')." -f $What, $parts[1])
    }

    return $Value
}

function Assert-Md5 {
    <#
      Checks that the complete value is an md5 hex digest, so a truncated or
      unparsed result cannot pass as a hash.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Value,
        [Parameter(Mandatory)][string]$What
    )

    if ($Value -cnotmatch '^[0-9a-f]{32}$') {
        throw ("{0} is not an md5 hex digest ('{1}')." -f $What, $Value)
    }

    return $Value
}

function Assert-ExactValue {
    <#
      Compares the complete value with the expected one, for single words such
      as the anon privilege result 'false'.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$Value,
        [Parameter(Mandatory)][string]$Expected,
        [Parameter(Mandatory)][string]$What
    )

    # Ordinal, not -ne: PowerShell's comparison operators ignore case, and this
    # check exists to prove the complete value, character for character.
    if (-not [string]::Equals($Value, $Expected, [System.StringComparison]::Ordinal)) {
        throw ("{0} is '{1}', expected '{2}'." -f $What, $Value, $Expected)
    }

    return $Value
}

function Invoke-CapturedProcess {
    <#
      Runs a program, keeps its exit code and captures both streams, for the
      commands whose failure is expected: the deliberately wrong 7-Zip
      passphrase prints an alarming error that must be reported as the expected
      outcome instead of scrolling past as if the run had broken.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$FilePath,
        [string[]]$Arguments = @(),
        [int]$TimeoutSeconds = 120
    )

    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.FileName = $FilePath
    $start.Arguments = ($Arguments -join ' ')
    $start.UseShellExecute = $false
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.CreateNoWindow = $true

    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $start
    $null = $process.Start()

    $outTask = $process.StandardOutput.ReadToEndAsync()
    $errTask = $process.StandardError.ReadToEndAsync()

    if (-not $process.WaitForExit($TimeoutSeconds * 1000)) {
        try { $process.Kill() } catch { }
        throw ("{0} did not finish within {1} seconds." -f $FilePath, $TimeoutSeconds)
    }

    $stdout = $outTask.Result
    $stderr = $errTask.Result
    $combined = (@($stdout, $stderr) -join [Environment]::NewLine).Trim()

    return [pscustomobject]@{
        ExitCode = $process.ExitCode
        Output   = $combined
        StdOut   = ([string]$stdout).Trim()
        StdErr   = ([string]$stderr).Trim()
    }
}

function ConvertTo-ToolArgument {
    <#
      Quotes one argument for cmd.exe and the Windows C runtime. A value holding a
      cmd metacharacter or a double quote is refused, not escaped: nothing that
      reaches this helper may be interpreted by the shell. Values are never echoed
      into the error, because some of them are paths a user may not want shown.
    #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][AllowEmptyString()][string]$Value)

    if ($Value -match '[&|<>^%"]') {
        throw 'Refusing to pass an argument containing a shell metacharacter to a PostgreSQL or 7-Zip tool.'
    }
    if ($Value -eq '' -or $Value -match '[ \t]') { return ('"' + $Value + '"') }
    return $Value
}

function Invoke-ToolToLog {
    <#
      Runs one PostgreSQL or 7-Zip tool for a step that must never wait forever,
      and returns its exit code, whether it timed out, and its output.

      Why it exists. The tools' stdout and stderr go straight to a log file, not
      through a pipe back to PowerShell. A server started by pg_ctl inherits the
      handles it was given. When those handles are pipes, the parent can wait for
      the server to close them, and a running server never does, so the script
      appears to hang with no output. With file handles there is nothing for
      PowerShell to wait on except the tool itself, and that wait is bounded by
      -TimeoutSeconds. stdin comes from nul, so a prompt cannot wait for a keyboard.

      On timeout the process tree of the tool is killed. Whether a server it
      started is still running is for the caller's cleanup to establish, using
      the data directory and port, never assumed here.
    #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$FilePath,
        [string[]]$Arguments = @(),
        [Parameter(Mandatory)][string]$LogFile,
        [int]$TimeoutSeconds = 120
    )

    $logDir = Split-Path -Parent $LogFile
    if (-not (Test-Path -LiteralPath $logDir)) { $null = New-Item -ItemType Directory -Path $logDir -Force }
    if (Test-Path -LiteralPath $LogFile) { Remove-Item -LiteralPath $LogFile -Force }

    $parts = New-Object System.Collections.ArrayList
    [void]$parts.Add((ConvertTo-ToolArgument -Value $FilePath))
    foreach ($argument in $Arguments) { [void]$parts.Add((ConvertTo-ToolArgument -Value ([string]$argument))) }
    $command = (@($parts) -join ' ') + ' <nul >' + (ConvertTo-ToolArgument -Value $LogFile) + ' 2>&1'

    $comspec = $env:ComSpec
    if ([string]::IsNullOrEmpty($comspec)) { $comspec = Join-Path $env:SystemRoot 'System32\cmd.exe' }

    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.FileName = $comspec
    $start.Arguments = '/d /s /c "' + $command + '"'
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true

    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $start
    $null = $process.Start()

    $timedOut = $false
    $exitCode = -1
    if ($process.WaitForExit($TimeoutSeconds * 1000)) {
        $exitCode = $process.ExitCode
    }
    else {
        $timedOut = $true
        try { $null = & (Join-Path $env:SystemRoot 'System32\taskkill.exe') /PID $process.Id /T /F 2>$null } catch { }
        try { $process.Kill() } catch { }
        $null = $process.WaitForExit(10000)
    }

    $text = ''
    if (Test-Path -LiteralPath $LogFile) {
        $text = ([string](Get-Content -LiteralPath $LogFile -Raw -ErrorAction SilentlyContinue)).Trim()
    }
    return [pscustomobject]@{ ExitCode = $exitCode; TimedOut = $timedOut; Output = $text; LogFile = $LogFile }
}
