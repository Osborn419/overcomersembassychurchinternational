<#
.SYNOPSIS
Local-only restore preparation for the OECI backup scripts.

.DESCRIPTION
Inspect pg_restore --schema-only output in memory, discover concrete role
references, and generate idempotent DDL for only missing roles in the disposable
restore cluster. No inspected SQL is executed and no second plaintext dump is
written. Existing roles are never altered.
#>

function Assert-RestoreRoleName {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][AllowEmptyString()][string]$Name,
        [bool]$Quoted = $false
    )
    if ($Name.Length -eq 0) { throw 'A restore role reference was empty.' }
    if ($Name.IndexOf([char]0) -ge 0) { throw 'A restore role reference contained a NUL character.' }
    if ([System.Text.Encoding]::UTF8.GetByteCount($Name) -gt 63) {
        throw 'A restore role reference exceeds PostgreSQL''s 63-byte identifier limit.'
    }
    if (-not $Quoted -and $Name -cnotmatch '^[a-z_][a-z0-9_$]*$') {
        throw 'A restore role reference was not a valid unquoted PostgreSQL identifier.'
    }
}

function ConvertTo-PgSqlLiteral {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Value)
    Assert-RestoreRoleName -Name $Value -Quoted $true
    return "'" + $Value.Replace("'", "''") + "'"
}

function ConvertTo-PgIdentifier {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Value)
    Assert-RestoreRoleName -Name $Value -Quoted $true
    return '"' + $Value.Replace('"', '""') + '"'
}

function Add-RestoreRole {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.ArrayList]$Roles,
        [Parameter(Mandatory)][string]$Name
    )
    Assert-RestoreRoleName -Name $Name -Quoted $true
    foreach ($existing in $Roles) {
        if ([string]::Equals([string]$existing, $Name, [System.StringComparison]::Ordinal)) { return }
    }
    [void]$Roles.Add($Name)
}

function Test-RestoreSpecialRole {
    param([object]$Token)
    if ($Token.Kind -ne 'Word' -or $Token.Quoted) { return $false }
    return @('PUBLIC', 'CURRENT_USER', 'SESSION_USER', 'CURRENT_ROLE') -contains $Token.Upper
}

function Test-RestoreIdentifierToken {
    param([object]$Token)
    return ($Token.Kind -eq 'Word' -or $Token.Kind -eq 'Identifier')
}

function Get-RestoreSqlTokens {
    <#
      Lex enough SQL to find role clauses without executing anything. Strings,
      comments and dollar-quoted bodies are skipped; quoted identifiers remain
      tokens so their exact names can be recovered. Offsets are not needed.
    #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$Sql)

    $tokens = New-Object System.Collections.ArrayList
    $source = $Sql.ToCharArray()
    $length = $source.Length
    $i = 0
    while ($i -lt $length) {
        $c = $source[$i]
        if ([char]::IsWhiteSpace($c)) { $i++; continue }

        if ($c -eq [char]45 -and $i + 1 -lt $length -and $source[$i + 1] -eq [char]45) {
            $i += 2
            while ($i -lt $length -and $source[$i] -ne [char]10 -and $source[$i] -ne [char]13) { $i++ }
            continue
        }
        if ($c -eq [char]47 -and $i + 1 -lt $length -and $source[$i + 1] -eq [char]42) {
            $i += 2
            $depth = 1
            while ($i -lt $length -and $depth -gt 0) {
                if ($source[$i] -eq [char]47 -and $i + 1 -lt $length -and $source[$i + 1] -eq [char]42) {
                    $i += 2; $depth++; continue
                }
                if ($source[$i] -eq [char]42 -and $i + 1 -lt $length -and $source[$i + 1] -eq [char]47) {
                    $i += 2; $depth--; continue
                }
                $i++
            }
            if ($depth -ne 0) { throw 'The restore SQL contained an unterminated block comment.' }
            continue
        }

        if ($c -eq [char]39) {
            # E'...' recognizes backslash escapes. Ordinary PostgreSQL strings
            # use doubled quotes and treat a backslash as an ordinary character.
            $backslashEscapes = $false
            if ($i -gt 0 -and ($source[$i - 1] -eq [char]69 -or $source[$i - 1] -eq [char]101)) {
                if ($i -eq 1 -or -not (Test-RestoreIdentifierCharacter -Character $source[$i - 2])) { $backslashEscapes = $true }
            }
            $i++
            $closed = $false
            while ($i -lt $length) {
                if ($source[$i] -eq [char]39) {
                    if ($i + 1 -lt $length -and $source[$i + 1] -eq [char]39) { $i += 2; continue }
                    $i++; $closed = $true; break
                }
                if ($backslashEscapes -and $source[$i] -eq [char]92 -and $i + 1 -lt $length) { $i += 2; continue }
                $i++
            }
            if (-not $closed) { throw 'The restore SQL contained an unterminated string literal.' }
            continue
        }

        if ($c -eq [char]34) {
            $i++
            $builder = New-Object System.Text.StringBuilder
            $closed = $false
            while ($i -lt $length) {
                if ($source[$i] -eq [char]34) {
                    if ($i + 1 -lt $length -and $source[$i + 1] -eq [char]34) {
                        [void]$builder.Append([char]34); $i += 2; continue
                    }
                    $i++; $closed = $true; break
                }
                [void]$builder.Append($source[$i]); $i++
            }
            if (-not $closed) { throw 'The restore SQL contained an unterminated quoted identifier.' }
            $name = $builder.ToString()
            Assert-RestoreRoleName -Name $name -Quoted $true
            [void]$tokens.Add([pscustomobject]@{ Kind = 'Identifier'; Value = $name; Upper = ''; Quoted = $true })
            continue
        }

        if ($c -eq [char]36) {
            $tagMatch = [regex]::Match($Sql.Substring($i), '^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$')
            if ($tagMatch.Success) {
                $tag = $tagMatch.Value
                $end = $Sql.IndexOf($tag, $i + $tag.Length, [System.StringComparison]::Ordinal)
                if ($end -lt 0) { throw 'The restore SQL contained an unterminated dollar-quoted string.' }
                $i = $end + $tag.Length
                continue
            }
        }

        if (Test-RestoreIdentifierCharacter -Character $c) {
            $start = $i
            $i++
            while ($i -lt $length -and (Test-RestoreIdentifierCharacter -Character $source[$i] -or $source[$i] -eq [char]36 -or [char]::IsDigit($source[$i]))) { $i++ }
            $word = $Sql.Substring($start, $i - $start)
            [void]$tokens.Add([pscustomobject]@{ Kind = 'Word'; Value = $word.ToLowerInvariant(); Upper = $word.ToUpperInvariant(); Quoted = $false })
            continue
        }
        if ([char]::IsDigit($c)) {
            $start = $i
            $i++
            while ($i -lt $length -and ([char]::IsLetterOrDigit($source[$i]) -or $source[$i] -eq [char]46 -or $source[$i] -eq [char]95)) { $i++ }
            [void]$tokens.Add([pscustomobject]@{ Kind = 'Number'; Value = $Sql.Substring($start, $i - $start); Upper = ''; Quoted = $false })
            continue
        }

        [void]$tokens.Add([pscustomobject]@{ Kind = 'Symbol'; Value = [string]$c; Upper = [string]$c; Quoted = $false })
        $i++
    }
    return ,$tokens
}

function Test-RestoreIdentifierCharacter {
    param([char]$Character)
    return ([char]::IsLetter($Character) -or $Character -eq [char]95 -or [int]$Character -ge 128)
}

function Add-RestoreSingleRole {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.ArrayList]$Tokens,
        [Parameter(Mandatory)][int]$Start,
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.ArrayList]$Roles,
        [string[]]$Boundary = @()
    )
    if ($Start -ge $Tokens.Count) { throw 'The restore SQL ended where a role identifier was expected.' }
    $token = $Tokens[$Start]
    if (-not (Test-RestoreIdentifierToken -Token $token)) { throw 'The restore SQL contained an invalid role identifier.' }
    if (-not (Test-RestoreSpecialRole -Token $token)) { Add-RestoreRole -Roles $Roles -Name $token.Value }
    if ($Start + 1 -lt $Tokens.Count) {
        $next = $Tokens[$Start + 1]
        if ($next.Kind -ne 'Word' -or $next.Quoted -or $Boundary -notcontains $next.Upper) {
            throw 'The restore SQL contained an unexpected token after a role identifier.'
        }
    }
}

function Add-RestoreRoleList {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.ArrayList]$Tokens,
        [Parameter(Mandatory)][int]$Start,
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.ArrayList]$Roles,
        [string[]]$Boundary = @()
    )
    $i = $Start
    $sawRole = $false
    $afterComma = $false
    while ($true) {
        if ($i -ge $Tokens.Count) {
            if (-not $sawRole -or $afterComma) { throw 'The restore SQL contained an empty or incomplete role list.' }
            return
        }
        $token = $Tokens[$i]
        if (-not (Test-RestoreIdentifierToken -Token $token)) { throw 'The restore SQL contained an invalid role-list token.' }
        if ($token.Kind -eq 'Word' -and $Boundary -contains $token.Upper) {
            if (-not $sawRole -or $afterComma) { throw 'The restore SQL contained an empty or incomplete role list.' }
            return
        }
        if ($afterComma -and $token.Kind -eq 'Symbol') { throw 'The restore SQL contained an invalid token after a role-list comma.' }
        if (-not (Test-RestoreSpecialRole -Token $token)) { Add-RestoreRole -Roles $Roles -Name $token.Value }
        $sawRole = $true
        $afterComma = $false
        $i++
        if ($i -ge $Tokens.Count) { return }
        if ($Tokens[$i].Kind -eq 'Symbol' -and $Tokens[$i].Value -eq ',') {
            $i++
            $afterComma = $true
            if ($i -ge $Tokens.Count) { throw 'The restore SQL contained an incomplete role list: trailing comma.' }
            continue
        }
        $next = $Tokens[$i]
        if ($next.Kind -eq 'Word' -and -not $next.Quoted -and $Boundary -contains $next.Upper) { return }
        throw 'The restore SQL contained an unexpected token after a role in a role list.'
    }
}

function Add-RestoreStatementRoles {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.ArrayList]$Tokens,
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.ArrayList]$Roles
    )
    if ($Tokens.Count -eq 0) { return }
    $first = $Tokens[0].Upper
    $isDefault = ($first -eq 'ALTER' -and $Tokens.Count -ge 3 -and $Tokens[1].Upper -eq 'DEFAULT' -and $Tokens[2].Upper -eq 'PRIVILEGES')
    $isGrant = ($first -eq 'GRANT')
    $isRevoke = ($first -eq 'REVOKE')
    $isPolicy = (($first -eq 'CREATE' -or $first -eq 'ALTER') -and $Tokens.Count -ge 2 -and $Tokens[1].Upper -eq 'POLICY')
    $isUserMapping = (($first -eq 'CREATE' -or $first -eq 'ALTER') -and $Tokens.Count -ge 3 -and $Tokens[1].Upper -eq 'USER' -and $Tokens[2].Upper -eq 'MAPPING')

    $depth = 0
    for ($i = 0; $i -lt $Tokens.Count; $i++) {
        $token = $Tokens[$i]
        if ($token.Kind -eq 'Symbol' -and $token.Value -eq '(') { $depth++; continue }
        if ($token.Kind -eq 'Symbol' -and $token.Value -eq ')') {
            $depth--
            if ($depth -lt 0) { throw 'The restore SQL contained an unmatched closing parenthesis.' }
            continue
        }
        if ($depth -ne 0 -or $token.Kind -ne 'Word' -or $token.Quoted) { continue }

        if ($isDefault -and $token.Upper -eq 'FOR' -and $i + 2 -lt $Tokens.Count -and $Tokens[$i + 1].Upper -eq 'ROLE') {
            Add-RestoreSingleRole -Tokens $Tokens -Start ($i + 2) -Roles $Roles -Boundary @('IN', 'GRANT', 'REVOKE')
        }
        if ($isUserMapping -and $token.Upper -eq 'FOR') {
            Add-RestoreSingleRole -Tokens $Tokens -Start ($i + 1) -Roles $Roles -Boundary @('SERVER')
        }
        if ($token.Upper -eq 'AUTHORIZATION') {
            Add-RestoreSingleRole -Tokens $Tokens -Start ($i + 1) -Roles $Roles
        }
        if ($token.Upper -eq 'OWNER' -and $i + 2 -lt $Tokens.Count -and $Tokens[$i + 1].Kind -eq 'Symbol' -and $Tokens[$i + 1].Value -eq '=') {
            Add-RestoreSingleRole -Tokens $Tokens -Start ($i + 2) -Roles $Roles
        }
        if ($token.Upper -eq 'TO' -and ($isGrant -or $isDefault -or $isPolicy -or ($i -gt 0 -and $Tokens[$i - 1].Upper -eq 'OWNER'))) {
            $boundary = @('WITH', 'CASCADE', 'RESTRICT')
            if ($isPolicy) { $boundary = @('USING', 'WITH') }
            if ($i -gt 0 -and $Tokens[$i - 1].Upper -eq 'OWNER') { $boundary = @() }
            Add-RestoreRoleList -Tokens $Tokens -Start ($i + 1) -Roles $Roles -Boundary $boundary
        }
        if ($token.Upper -eq 'FROM' -and ($isRevoke -or $isDefault)) {
            Add-RestoreRoleList -Tokens $Tokens -Start ($i + 1) -Roles $Roles -Boundary @('CASCADE', 'RESTRICT')
        }
    }
    if ($depth -ne 0) { throw 'The restore SQL contained an unmatched opening parenthesis.' }
}

function Get-RestoreRoleNames {
    <# Return every concrete role referenced by pg_restore schema-only SQL. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$SchemaSql)
    $tokens = Get-RestoreSqlTokens -Sql $SchemaSql
    $roles = New-Object System.Collections.ArrayList
    $statement = New-Object System.Collections.ArrayList
    for ($i = 0; $i -lt $tokens.Count; $i++) {
        $token = $tokens[$i]
        if ($token.Kind -eq 'Symbol' -and $token.Value -eq ';') {
            if ($statement.Count -gt 0) { Add-RestoreStatementRoles -Tokens $statement -Roles $roles }
            $statement = New-Object System.Collections.ArrayList
        }
        else { [void]$statement.Add($token) }
    }
    if ($statement.Count -gt 0) { Add-RestoreStatementRoles -Tokens $statement -Roles $roles }
    return $roles
}

function Build-RestoreRolePreparationSql {
    <#
      Build idempotent DDL for the disposable restore database. The original three
      roles are retained; every other referenced role is added only if absent.
      Built-in PostgreSQL roles are never replaced or recreated here.
    #>
    [CmdletBinding()]
    param([string[]]$ReferencedRoles = @())
    $roles = New-Object System.Collections.ArrayList
    foreach ($role in @('anon', 'authenticated', 'service_role')) { Add-RestoreRole -Roles $roles -Name $role }
    foreach ($role in @($ReferencedRoles)) {
        if ($null -ne $role -and ([string]$role).Length -gt 0) { Add-RestoreRole -Roles $roles -Name ([string]$role) }
    }
    # A role name is data, not SQL syntax. Choose a dollar-quote tag that does
    # not occur in any role name so even an unusual quoted name cannot terminate
    # the PL/pgSQL body early.
    $tag = 'OECI_RESTORE'
    $suffix = 0
    while ($true) {
        $collision = $false
        foreach ($role in $roles) {
            if ([string]$role -like ('*' + $tag + '*')) { $collision = $true; break }
        }
        if (-not $collision) { break }
        $suffix++
        $tag = ('OECI_RESTORE_' + [string]$suffix)
    }
    $delimiter = ('$' + $tag + '$')
    $builder = New-Object System.Text.StringBuilder
    [void]$builder.AppendLine(('DO ' + $delimiter))
    [void]$builder.AppendLine('BEGIN')
    foreach ($role in $roles) {
        if ($role -ceq 'postgres' -or $role -cmatch '^pg_') { continue }
        $literal = ConvertTo-PgSqlLiteral -Value $role
        $identifier = ConvertTo-PgIdentifier -Value $role
        [void]$builder.AppendLine(('  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ' + $literal + ') THEN'))
        [void]$builder.AppendLine(('    CREATE ROLE ' + $identifier + ' NOLOGIN;'))
        [void]$builder.AppendLine('  END IF;')
    }
    [void]$builder.AppendLine('END')
    [void]$builder.Append($delimiter + ';')
    return $builder.ToString()
}

function Invoke-PgRestoreSchemaInspection {
    <# Read schema-only SQL from the decrypted custom dump; keep it in memory. #>
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][string]$PgRestorePath,
        [Parameter(Mandatory)][string]$DumpPath,
        [int]$TimeoutSeconds = 3600
    )
    $arguments = @('--schema-only', '--no-owner', '--exit-on-error', '--file=-', (ConvertTo-ToolArgument -Value $DumpPath))
    $probe = Invoke-CapturedProcess -FilePath $PgRestorePath -Arguments $arguments -TimeoutSeconds $TimeoutSeconds
    if ($probe.ExitCode -ne 0) {
        $detail = $probe.StdErr.Trim()
        if ($detail.Length -gt 500) { $detail = $detail.Substring(0, 500) }
        throw ('pg_restore could not inspect the archive schema (exit ' + $probe.ExitCode + '): ' + $detail)
    }
    if ([string]::IsNullOrWhiteSpace($probe.StdOut)) { throw 'pg_restore schema inspection produced no SQL.' }
    return $probe.StdOut
}

function Get-PgServerMajor {
    <# Strictly parse current_setting('server_version'), never a TLS version. #>
    [CmdletBinding()]
    param([Parameter(Mandatory)][AllowEmptyString()][string]$Version)
    $match = [regex]::Match($Version, '^(?<major>[0-9]+)\.(?<minor>[0-9]+)(?:\.(?<patch>[0-9]+))?\z')
    if (-not $match.Success) { throw ('The PostgreSQL server version was not numeric major.minor[.patch]: ' + $Version) }
    $major = 0
    $parsed = [int]::TryParse($match.Groups['major'].Value, [ref]$major)
    if (-not $parsed -or $major -lt 10 -or $major -gt 99) {
        throw ('The PostgreSQL server major version was out of range: ' + $Version)
    }
    return $major
}
