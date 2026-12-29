<#
.SYNOPSIS
Regression tests for archive-driven restore preparation.

No PostgreSQL, 7-Zip, network, credentials, or production data are used.
#>
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0

$scriptsDir = Split-Path -Parent $PSScriptRoot
$library = Join-Path $scriptsDir 'backup-restore-prep.ps1'
if (-not (Test-Path -LiteralPath $library)) { throw "Missing $library" }
. $library

$failures = New-Object System.Collections.ArrayList
$checks = 0

function Assert-True {
    param([bool]$Condition, [string]$Message)
    $script:checks++
    if ($Condition) { Write-Host ("ok    " + $Message) }
    else {
        [void]$script:failures.Add($Message)
        Write-Host ("FAIL  " + $Message)
        Write-Output ("::error title=restore-prep::{0}" -f $Message)
    }
}

function Assert-Throws {
    param([scriptblock]$Action, [string]$Contains, [string]$Message)
    $script:checks++
    $thrown = $null
    try { & $Action } catch { $thrown = $_.Exception.Message }
    if ($null -eq $thrown) {
        [void]$script:failures.Add($Message + ' (nothing was thrown)')
        Write-Host ("FAIL  " + $Message + ' (nothing was thrown)')
        return
    }
    if ($Contains -ne '' -and $thrown -notlike ('*' + $Contains + '*')) {
        [void]$script:failures.Add($Message + ' (said: ' + $thrown + ')')
        Write-Host ("FAIL  " + $Message + ' (said: ' + $thrown + ')')
        return
    }
    Write-Host ("ok    " + $Message)
}

function Assert-RoleSet {
    param([object[]]$Actual, [string[]]$Expected, [string]$Message)
    $names = @($Actual | ForEach-Object { [string]$_ })
    $ok = ($names.Count -eq $Expected.Count)
    foreach ($name in $Expected) {
        if ($names -cnotcontains $name) { $ok = $false }
    }
    Assert-True $ok ($Message + ' (actual: ' + ($names -join ', ') + ')')
}

$schema = @'
-- GRANT SELECT ON TABLE public.fake TO ignored_comment;
SELECT 'GRANT SELECT ON TABLE public.fake TO ignored_string;';
DO $$ BEGIN
  PERFORM 'REVOKE ALL ON TABLE public.fake FROM ignored_body;';
END $$;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public
  GRANT SELECT ON TABLES TO anon, authenticated, service_role;
GRANT SELECT ON TABLE public.example TO anon, authenticated, service_role;
REVOKE INSERT ON TABLE public.example FROM dashboard_user CASCADE;
CREATE POLICY example_policy ON public.example FOR SELECT
  TO "Restore Admin", PUBLIC USING (true AND authorization = 'x');
ALTER TABLE public.example OWNER TO "Quote""Role";
CREATE SCHEMA example AUTHORIZATION "O'Neil";
CREATE USER MAPPING FOR mapping_user SERVER example_server;
GRANT SELECT ON TABLE public.example TO "public", CURRENT_USER;
'@

$roles = @(Get-RestoreRoleNames -SchemaSql $schema)
Assert-RoleSet -Actual $roles -Expected @('supabase_admin', 'anon', 'authenticated', 'service_role', 'dashboard_user', 'Restore Admin', 'Quote"Role', "O'Neil", 'public', 'mapping_user') 'schema-only SQL yields every concrete principal and no SQL keywords'
Assert-True ($roles -cnotcontains 'ignored_comment') 'a role in a comment is not discovered'
Assert-True ($roles -cnotcontains 'ignored_string') 'a role in a string literal is not discovered'
Assert-True ($roles -cnotcontains 'ignored_body') 'a role in a dollar-quoted body is not discovered'
Assert-True ($roles -cnotcontains 'PUBLIC') 'unquoted PUBLIC is not a role to create'
Assert-True ($roles -cnotcontains 'CURRENT_USER') 'session role keywords are not roles to create'
Assert-True ($roles -cnotcontains 'authorization') 'a principal-like word inside a policy expression is not a role clause'

$emptyRoles = @(Get-RestoreRoleNames -SchemaSql 'SELECT 1;')
Assert-True ($emptyRoles.Count -eq 0) 'SQL without role clauses returns an empty role collection'
try {
    $emptyDdl = Build-RestoreRolePreparationSql -ReferencedRoles $emptyRoles
    Assert-True ($emptyDdl -match 'CREATE ROLE "anon" NOLOGIN;') 'an empty referenced-role collection can still prepare the disposable roles'
} catch {
    Assert-True $false ('an empty referenced-role collection must not be rejected by parameter binding: ' + $_.Exception.Message)
}

$ddl = Build-RestoreRolePreparationSql -ReferencedRoles $roles
Assert-True ($ddl -match 'IF NOT EXISTS') 'role creation is guarded by an existence check'
Assert-True ($ddl -match 'CREATE ROLE "supabase_admin" NOLOGIN;') 'the reported default-privileges principal is prepared'
Assert-True ($ddl -match 'CREATE ROLE "Restore Admin" NOLOGIN;') 'quoted role names are preserved'
Assert-True ($ddl -match 'CREATE ROLE "Quote""Role" NOLOGIN;') 'double quotes in role names are escaped'
Assert-True ($ddl -match "rolname = 'O''Neil'") 'single quotes in role names are escaped in the existence check'
Assert-True ($ddl -notmatch 'ALTER ROLE') 'existing roles are never altered'
Assert-True ($ddl -notmatch 'DROP ROLE') 'role preparation never drops roles'
Assert-True ($ddl -notmatch 'CREATE ROLE postgres') 'the built-in postgres role is not recreated'
$collisionDdl = Build-RestoreRolePreparationSql -ReferencedRoles @('OECI_RESTORE')
Assert-True ($collisionDdl -match 'DO \$OECI_RESTORE_1\$') 'a role name cannot collide with the generated dollar-quote delimiter'

Assert-Throws { Get-RestoreRoleNames -SchemaSql 'GRANT SELECT ON TABLE public.t TO anon,;' } 'incomplete role list' 'a trailing role-list comma fails closed'
Assert-Throws { Get-RestoreRoleNames -SchemaSql 'GRANT SELECT ON TABLE public.t TO anon unexpected;' } 'unexpected token' 'an unrecognised role-list boundary fails closed'
Assert-Throws { Get-RestoreRoleNames -SchemaSql 'ALTER DEFAULT PRIVILEGES FOR ROLE "unterminated GRANT SELECT ON TABLES TO anon;' } 'unterminated quoted identifier' 'an unterminated quoted role fails closed'
Assert-Throws { Get-RestoreRoleNames -SchemaSql 'SELECT ''unterminated; GRANT SELECT ON TABLE public.t TO anon;' } 'unterminated string literal' 'an unterminated string fails closed'

Assert-True ((Get-PgServerMajor -Version '17.12') -eq 17) 'the current server_version major is parsed'
Assert-True ((Get-PgServerMajor -Version '16.2.1') -eq 16) 'a patch server_version is parsed'
foreach ($bad in @('1.3', '3.5', 'PostgreSQL 17.12 on aarch64', '17.12.0.002', "17.12`n", '')) {
    Assert-Throws { Get-PgServerMajor -Version $bad } 'server' "an invalid server version is rejected: $bad"
}

$production = Get-Content -LiteralPath (Join-Path $scriptsDir 'backup-production.ps1') -Raw
$stage0 = Get-Content -LiteralPath (Join-Path $scriptsDir 'backup-stage0-rehearsal.ps1') -Raw
Assert-True ($production -match "current_setting\('server_version'\)") 'production uses a separate server_version query'
Assert-True ($production -notmatch 'version FROM pg_stat_ssl') 'the TLS protocol version is no longer parsed as PostgreSQL'
Assert-True ($production -match 'Invoke-PgRestoreSchemaInspection') 'production inspects schema-only archive output'
Assert-True ($production.IndexOf('Invoke-PgRestoreSchemaInspection') -lt $production.IndexOf('restoring: pg_restore reads the dump file')) 'production discovers roles before restoring'
Assert-True ($stage0 -match 'Invoke-PgRestoreSchemaInspection') 'the rehearsal uses the same inspection path'
$fixture = Get-Content -LiteralPath (Join-Path $scriptsDir 'sql/backup-rehearsal-fixture.sql') -Raw
Assert-True ($fixture -match 'ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin') 'the synthetic fixture covers the reported default ACL'

Write-Host ''
Write-Host ("Assertions: " + $checks + ', failures: ' + $failures.Count)
if ($failures.Count -gt 0) {
    foreach ($failure in $failures) { Write-Host ('FAILED  ' + $failure) }
    exit 1
}
Write-Host 'All restore preparation regression tests passed.'
exit 0
