# Operations, deployment and maintenance

> **About this documentation set.** This repository is public, so it carries the
> technical and operational records only: how the site is built, deployed and
> maintained. Internal investigations — incident reports, security audits, archive
> and recovery records, and key-custody design — are held locally by the owner and
> are not published here. A few historical documents reference them by filename;
> those files exist in the owner's local working copy, not in this repository.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` (or `POSTGRES_URL`) | production | Managed PostgreSQL connection string. Without it the app uses an embedded PGlite database (development only). |
| `NEXT_PUBLIC_SITE_URL` | production | Canonical URL for metadata, sitemap and PWA start URL. |
| `ALLOW_DEV_SESSION` | never in production | `1` enables the dev-only sign-in helper. Leave unset in production. |

Secrets are set in the hosting provider's dashboard, never in the repository. No key,
password or token is stored in this codebase.

## First deployment (requires owner approval)

1. Confirm the church owns and controls: domain, database, hosting, media accounts.
2. Create the managed PostgreSQL database and record the connection string as `DATABASE_URL`.
3. Set `NEXT_PUBLIC_SITE_URL` to the final domain.
4. `npm ci && npm run build` — the build must not touch the database.
5. `npm run db:migrate` — the explicit schema step, **before** starting the app.
6. `npm run owner:create` — creates the Head Pastor's protected owner account.
   Never ship the demo seed to production; it is refused there by design.
7. `npm start` (or the host's Next.js preset).
8. Point the domain at the deployment, confirm TLS, and check `/`, `/login`, `/admin`.
9. Enrol MFA on the owner account at `/account/security`. Until this is done the
   owner cannot use administration at all.
10. Schedule the backup job before announcing the site.

## Demo data (development only)

`npm run db:seed` creates demonstrable content and three demo accounts
(`pastor@`, `quiz@`, `ama@`) that all share one fixture password.

That password is **not in this repository**. Set it locally before seeding, in
the git-ignored `.env.development.local`:

```
DEMO_PASSWORD=<choose your own>
```

The seed script refuses to run when it is unset — there is deliberately no
default. The demo password formerly published here has been retired and cannot
be used again: `scripts/create-owner.ts` rejects it permanently, including the
retired value itself, whether or not `DEMO_PASSWORD` is set.

Seeding is **refused outright when `NODE_ENV=production`**, and the refusal has
no override flag — `src/lib/db/seed-guard.ts` throws before any database work.
Do not build one: an "allow seeding" switch is exactly the thing that gets left
switched on.

## Creating the platform owner (production)

```bash
npm run owner:create
```

This is the only supported way to create the first administrator. It:

* refuses to run non-interactively (`--yes` with no terminal), so it cannot be
  triggered by a stray script;
* rejects the demo password and enforces the password policy;
* refuses to run if an owner is already designated, or if any `super_admin`
  already exists;
* verifies the stored hash round-trips before reporting success;
* records a `governance.owner_created` audit entry (and warns if the log could
  not be written).

It designates exactly one **protected owner** in `settings.governance.ownerProfileId`.
That account cannot be demoted, removed, or have its password reset through the
admin interface — ownership moves only through an explicit transfer.

The owner is **not production-ready** on creation. `governance.ownerSetupComplete`
stays `false` until MFA is enrolled and recovery codes are issued.

## Head Pastor MFA access gate (Phase 1 addendum)

A `super_admin` account **without enrolled MFA cannot use administration** —
pages, server actions or privileged API operations. Direct URL access is refused
at the edge and again on the server.

- The check uses the database value `profiles.mfa_enabled`, resolved on every
  request. It is never a client-side flag.
- The owner can still reach `/account/security` (enrolment), `/account/password`
  and sign-out. Those are the only administrative-adjacent paths an unenrolled
  owner may use.
- Enrolling successfully and signing in again restores access immediately.
- Disabling MFA re-applies the gate on the next request.
- Other administrative roles are **not** affected by this gate.

**Recovery codes are not implemented yet.** They are Phase 2. Until they exist,
the platform must not be treated as production-ready: a lost authenticator would
leave the owner locked out with no self-service recovery. That limitation is
stated on the enrolment page itself rather than hidden.

## Backups

**The church project runs on Supabase Free. That plan has no automated database backups and no
point-in-time recovery.** There is no daily snapshot to fall back on and no "restore to yesterday"
button. The procedure below *is* the backup.

It is written for the machine that actually holds the credentials: **Windows 11, Windows PowerShell
5.1**, PostgreSQL 17 client utilities (17.12 verified on the owner's machine) and **7-Zip 26.06**.
No GPG and no Docker are required, or used.

Run it before every migration that touches production (010 included), weekly while the contact inbox
is receiving messages, and before any deliberate irreversible change.

**Never call the result a full-project backup.** It exports schema `public` only; § *What is not
exported* lists exactly what is missing.

### The three stages, and the rule that governs them

1. **Dump and encrypt in one pass.** `pg_dump` writes its custom-format archive to a pipe; 7-Zip
   reads that pipe and writes an AES-256 archive with encrypted headers. **No unencrypted dump file
   is ever created**, not even for a second, and the archive is never written unencrypted.
2. **Verify the archive before it counts as a backup.** SHA-256 of the ciphertext, a wrong-password
   test, and a real listing with the real passphrase.
3. **Restore it into an isolated scratch cluster and compare exact row counts.** A backup that has
   not been restored is a file, not a backup.

### Prerequisites, once

| Item | Where | Check |
| --- | --- | --- |
| `pg_dump.exe`, `pg_restore.exe`, `psql.exe`, `initdb.exe`, `pg_ctl.exe`, `createdb.exe` | `C:\Program Files\PostgreSQL\17\bin` | `& "$PgBin\pg_dump.exe" --version` → `pg_dump (PostgreSQL) 17.12` |
| 7-Zip | `C:\Program Files\7-Zip\7z.exe` | `& $SevenZip i` shows `7z` with `AES` |
| PostgreSQL 17 **server** binaries for the drill | the same EDB installer, or the "PostgreSQL Server" component | `initdb.exe` exists next to `pg_dump.exe` |
| Backup directory | `D:\oeci-backups` (not the system drive) | free space ≥ 3 × the database size |
| Supabase root CA | `C:\oeci-backup\prod-ca-2021.crt` | starts with `-----BEGIN CERTIFICATE-----`; downloaded from *Project Settings → Database → SSL Configuration* |

The drill needs a throwaway PostgreSQL **server**, and Docker is not available. If the machine
only has the client tools, install the PostgreSQL 17 server component once (`initdb` and `pg_ctl`
ship with the server, not with the command-line client package). Nothing is registered as a Windows
service: the drill starts a cluster by hand, on port 55432, bound to `127.0.0.1`, and deletes it
afterwards.

### Two modes, and they never mix

| Mode | Where | Touches | Requires |
| --- | --- | --- | --- |
| **synthetic** — Stage 0, this section | `scripts/backup-stage0-rehearsal.ps1` | two throwaway clusters on `127.0.0.1`, ports 55432 and 55433 | PostgreSQL 17 server + 7-Zip. Nothing else |
| **production** — Stages 1 to 3, below | the commands in this document | Supabase | the CA certificate, the project ref, the production password, and a passing `verify-full` preflight |

There is no shared switch and no fall-through between them. The rehearsal script has no
production parameter, never reads a connection string, and refuses to run if its ports are taken.
The production commands never point at `127.0.0.1:55432` or `:55433` and never run without the
preflight in *The connection, and TLS that is never optional*. A test asserts both properties.

### Stage 0 — rehearse the whole chain on synthetic data (mandatory first)

One command. No substitutions, no production values, no editing:

```powershell
cd C:\path\to\the\repository
powershell.exe -ExecutionPolicy Bypass -File .\scripts\backup-stage0-rehearsal.ps1
```

It runs the complete chain, end to end:

1. refuses to start if a PostgreSQL program, 7-Zip or the fixture is missing, or if port 55432 or
   55433 is already in use;
2. creates a **source** cluster on `127.0.0.1:55432`, database `rehearsal`, and loads
   `scripts/sql/backup-rehearsal-fixture.sql` (four synthetic tables shaped like the real ones, RLS
   on two, `anon` revoked, a 20,000-character message and non-ASCII text);
3. creates a **separate restore** cluster on `127.0.0.1:55433`, database `drill`, creates the three
   Supabase role names and drops the template's `public` schema;
4. runs `pg_dump --schema=public` against the source and joins its bytes straight into `7z.exe`
   (`-t7z -mhe=on`, AES-256 with encrypted headers) **in one shell pipeline** — no plaintext dump
   file is created for this step. The shell builds the pipe, not .NET: on Windows PowerShell 5.1 a
   .NET-created pipe put three bytes in front of the `PGDMP` signature, so the archive it produced
   could never be restored. A failing `pg_dump` writes a flag file and stops the run, because
   7-Zip reports success even on truncated input;
5. verifies the archive: SHA-256 recomputed, a deliberately wrong passphrase **must** fail (its
   output is captured and reported as `Wrong passphrase rejected (expected)`, so the run does not
   look broken when it is behaving correctly), the real passphrase must list `oeci.dump`, and
   `7z t` must pass;
6. restores from a **file**, not a pipe: the archive is decrypted into `restore-dump.custom` inside
   the work folder. That file is created owner-only first (`icacls` with inheritance removed and one
   SID granted, `chmod 600` elsewhere), checked for the `PGDMP` signature, and only then handed to
   `pg_restore --exit-on-error` on the 55433 cluster. `pg_restore` rejects a stdin pipe created by
   .NET on Windows PowerShell 5.1, which is why the drill in `scripts/backup-production.ps1` and this
   rehearsal both use a file argument. The decrypted dump is deleted as soon as the restore has been
   attempted, whatever its outcome, and the cleanup library removes it again on any path that never
   reaches that point;
7. compares the **table-name sets** and then the **exact `count(*)` for every table** between the two
   local databases, and spot-checks that the 20,000-character message is still 20,000 characters
   with an identical `md5`, the non-ASCII message is byte-identical, RLS is still enabled on
   `contact_messages` and `prayer_requests`, and `anon` still cannot read `contact_messages`;
8. cleans up in `finally`, and cleans up carefully: each cluster is stopped with `pg_ctl -m fast -w
   stop`, its exit code is read immediately, and the cluster is then re-checked with `pg_ctl status`
   **and** an independent look at its port. Only a cluster proven stopped is deleted. If it cannot
   be stopped, the directory is kept and the warning names the cluster, port and path — nothing
   belonging to a possibly running server is ever removed. Both clusters are registered before
   either is created, so a partial `initdb` or a failed start is cleaned up too. The work directory
   is removed only when it is empty, and cleanup never replaces the original failure reason.
   `-KeepWork` / `-KeepArchive` keep them deliberately.

   Each cluster's PostgreSQL log is written inside that cluster's own data directory, so the log
   disappears with the directory it belongs to. A clean run therefore leaves **no**
   `C:\oeci-stage0`, and the next run's leftover-directory preflight passes on the same default
   path. The `pg_dump`, 7-Zip and `pg_restore` output of the run goes to `C:\oeci-stage0\tool-logs`
   instead: a run that **passed** has it removed with the work folder, and a run that failed or was
   interrupted keeps it, because those logs are the evidence of what went wrong. Keeping them is
   recorded as a deliberate preservation, not as a cleanup failure.
   If either cluster cannot be proven stopped and removed, cleanup reports failure, the
   directories are kept, and the run ends with `STAGE 0 FAILED: cleanup incomplete - kept: <dirs>`
   and exit code `1`: success is only ever reported when the dump, the restore **and** the cleanup
   all succeeded.

Every native call — `initdb`, `pg_ctl`, `createdb`, `psql`, `pg_dump`, `7z`, `pg_restore` — is
followed immediately by an exit-code check; `$ErrorActionPreference = 'Stop'` alone does not catch
native exit codes in Windows PowerShell 5.1, so the script never relies on it.

The content checks compare **complete values**. PowerShell unrolls an array returned from a
function, so a query that yields one row arrives as a bare string and `$value[0]` is only its first
character — that compared `2` with `20000` and failed a perfect restore on the first Windows 11 run.
Every `psql` result is therefore wrapped in `@(...)`, its row count is checked before anything is
indexed, and the comparisons are done on whole values: the full `length:md5` of the 20,000-character
message (with the length field checked to be exactly `20000`), the full md5 of the non-ASCII
message, and the full `false` privilege result for `anon`. A missing row or a duplicate row fails
closed with a message naming what was being checked. `scripts/tests/backup-verify.tests.ps1` pins
all of that under Windows PowerShell 5.1.

Expected output ends with:

```
   Wrong passphrase rejected (expected), 7-Zip exit code 2.
  contact_message_notes|2
  contact_messages|3
  prayer_requests|3
  profiles|2

STAGE 0 PASSED: local dump, encryption, restore and exact comparison all succeeded.
```

Exit code `0` means the chain works on this machine. Any other outcome prints
`STAGE 0 FAILED: …` and exits `1`; **do not attempt a production backup until this passes.**

What Stage 0 deliberately does not do: it does not contact Supabase, does not use the CA
certificate, the project ref or any production credential, does not exercise `verify-full` TLS or
the session pooler, and does not prove 7-Zip behaviour against the real archive size. Those are only
proven by the first **production** run in Stage 1 followed by its Stage 3 drill.

### The connection, and TLS that is never optional

Every command below talks to Supabase with **`PGSSLMODE=verify-full`**: the server certificate must
chain to the Supabase root CA *and* match the host name, or libpq refuses to connect. There is no
fallback to `require`, `prefer` or plaintext anywhere in this document, and no code path downgrades
the connection.

| Profile | Host | Port | User |
| --- | --- | --- | --- |
| `direct` (preferred) | `db.<project-ref>.supabase.co` | **5432** | `postgres` |
| `session-pooler` (IPv4, when the direct endpoint is unreachable) | `aws-0-<region>.pooler.supabase.com` | **5432** | `postgres.<project-ref>` |

**Never port 6543.** That is the transaction pooler: it cannot hold the snapshot `pg_dump` needs and
it is not what the application uses. Both profiles above use session mode on 5432.

The root CA is downloaded once, from the dashboard: *Project Settings → Database → SSL
Configuration → Download certificate*. Save it as
`C:\oeci-backup\prod-ca-2021.crt`. It is a public certificate, not a secret, but it must be the file
the dashboard gave you — the preflight checks that it exists and begins with
`-----BEGIN CERTIFICATE-----`.

### Preflight — run before Stage 1 and before the production read in Stage 3

```powershell
$ErrorActionPreference = 'Stop'
$PgBin     = 'C:\Program Files\PostgreSQL\17\bin'
$Psql      = Join-Path $PgBin 'psql.exe'
$CaFile    = 'C:\oeci-backup\prod-ca-2021.crt'
$ProjectRef = '<project-ref>'

function Assert-SupabaseTarget {
  param(
    [Parameter(Mandatory)][string]$TargetHost,
    [Parameter(Mandatory)][string]$TargetUser,
    [Parameter(Mandatory)][int]$TargetPort,
    [string]$TargetDatabase = 'postgres'
  )

  if (-not (Test-Path -LiteralPath $CaFile)) {
    throw "Root CA not found at $CaFile. Download it from Project Settings -> Database -> SSL Configuration."
  }
  if ((Get-Content -LiteralPath $CaFile -TotalCount 1) -notmatch 'BEGIN CERTIFICATE') {
    throw "$CaFile is not a PEM certificate. Do not continue with an unverified connection."
  }
  if ($TargetPort -ne 5432) {
    throw "Port $TargetPort is not a session connection. Use 5432; never 6543."
  }

  $env:PGSSLMODE       = 'verify-full'
  $env:PGSSLROOTCERT   = $CaFile
  $env:PGCONNECT_TIMEOUT = '15'

  $probe = & $Psql -h $TargetHost -p $TargetPort -U $TargetUser -d $TargetDatabase -At -F '|' -c @'
SELECT current_user,
       current_database(),
       coalesce((SELECT ssl::text    FROM pg_stat_ssl WHERE pid = pg_backend_pid()), 'false'),
       (to_regclass('public.schema_migrations') IS NOT NULL)::text
'@
  if ($LASTEXITCODE -ne 0) {
    throw "Preflight connection to ${TargetHost}:${TargetPort} failed (exit $LASTEXITCODE). If this is the direct endpoint, switch Profile to 'session-pooler'. Do not relax TLS."
  }

  $f = ($probe | Select-Object -First 1) -split '\|'
  if ($f.Count -ne 4) { throw "Preflight returned an unexpected row: $probe" }
  if ($f[2] -ne 'true') { throw "The connection is not encrypted (pg_stat_ssl.ssl = $($f[2])). Refusing to continue." }
  if ($f[0] -ne $TargetUser) { throw "Connected as '$($f[0])', expected '$TargetUser'." }
  if ($f[1] -ne $TargetDatabase) { throw "Connected to database '$($f[1])', expected '$TargetDatabase'." }
  if ($f[3] -ne 'true') { throw "The target has no public.schema_migrations. This is not the church database." }

  # pg_stat_ssl.version is TLS, not PostgreSQL. Query the server version separately
  # and accept only numeric major.minor[.patch], never a full version() string.
  $serverVersionRows = @(& $Psql -h $TargetHost -p $TargetPort -U $TargetUser -d $TargetDatabase -At -c "SELECT current_setting('server_version')")
  if ($LASTEXITCODE -ne 0 -or $serverVersionRows.Count -ne 1) { throw 'The PostgreSQL server_version probe failed or returned an ambiguous row. Refusing to continue.' }
  $serverVersion = ([string]$serverVersionRows[0]).Trim()
  if ($serverVersion -notmatch '^\d+\.\d+(\.\d+)?\z') { throw "Unexpected PostgreSQL server_version: $serverVersion" }

  if ($TargetUser -like 'postgres.*') {
    if ($TargetUser -ne "postgres.$ProjectRef") {
      throw "The pooler user '$TargetUser' does not belong to project '$ProjectRef'."
    }
  } elseif ($TargetHost -notlike "*$ProjectRef*") {
    throw "The host '$TargetHost' does not name project '$ProjectRef'."
  }

  Write-Host "Preflight OK — TLS $($f[2]), PostgreSQL $serverVersion, user $($f[0]), database $($f[1]), schema present."
}
```

Expected output looks like:

```
Preflight OK — TLS 1.3, PostgreSQL 17.12, user postgres.abcdefghijklmnopqrst, database postgres, schema present.
```

The project check is two independent facts: the host (or the pooler user) names the project, **and**
the database actually contains this application's `public.schema_migrations`. A wrong project that
happens to be reachable fails the second check.

If the direct endpoint cannot be reached, the operator changes the profile **explicitly**:

```powershell
$Profile    = 'session-pooler'
$DbHost     = 'aws-0-<region>.pooler.supabase.com'
$DbPort     = 5432
$DbUser     = "postgres.$ProjectRef"
$DbName     = 'postgres'
Assert-SupabaseTarget -TargetHost $DbHost -TargetUser $DbUser -TargetPort $DbPort -TargetDatabase $DbName
```

Nothing in these scripts retries on another port, changes the SSL mode, or continues after a
preflight failure.

### The one command

`scripts/backup-production.ps1` runs the whole chain — preflight, dump and encrypt in
one stream, checksum, encryption proof, restore into a disposable cluster, comparison,
cleanup and a written report. Use it instead of pasting the stages below; the stages
remain as the explanation of what it does and why.

```powershell
# normal run, archive on this machine
powershell -ExecutionPolicy Bypass -File .\scripts\backup-production.ps1 -Destination 'C:\OECI\backups' -AllowSystemDrive

# prove the tooling on this machine, no credentials and no network
powershell -ExecutionPolicy Bypass -File .\scripts\backup-production.ps1 -Drill
```

- The destination is configurable (`-Destination`, else `OECI_BACKUP_DIR`, else
  `C:\OECI\backups`). A destination on the system drive needs `-AllowSystemDrive`,
  and the report records `independent storage: no` until the archive is copied
  elsewhere. One disk is not a backup.
- The default connection is the session pooler (`aws-0-eu-west-1.pooler.supabase.com`,
  user `postgres.<project-ref>`, port 5432). Port 6543 is refused. TLS is
  `verify-full` against the Supabase CA and is never relaxed.
- The database password and the archive passphrase are read with hidden prompts,
  never echoed and never written. 7-Zip still requires the passphrase as an argument;
  the report states that rather than pretending otherwise.
- The archive is never deleted or overwritten, and a failed run leaves
  `*.7z.INCOMPLETE` with no checksum, so it cannot be mistaken for a backup.
- Reports: `backup-report-<stamp>.json` and `.md` beside the archive, with a blank
  operator sign-off block.

The command is exercised in CI on every change: `.github/workflows/backup-drill.yml`
runs `-Drill` end to end against real PostgreSQL and 7-Zip, and
`scripts/tests/backup-production-guards.tests.ps1` proves on Windows PowerShell 5.1
that a missing certificate, a destination inside the repository, and a restore with no
archive all stop in preflight with exit 2 and leave nothing behind.

### Stage 1 — dump and encrypt in a single pass

Run this in **Windows PowerShell 5.1** on the owner's machine, in the same session as the
preflight block above, so `Assert-SupabaseTarget` is defined. It starts `pg_dump.exe` and `7z.exe`
as two native processes and forwards the bytes between them through .NET streams
(`StandardOutput.BaseStream` → `StandardInput.BaseStream`). The PowerShell pipeline is **not** used
for the data, because PowerShell 5.1 would decode the binary archive as text and corrupt it. Both
exit codes are readable, which a `cmd` pipeline cannot give you.

```powershell
$ErrorActionPreference = 'Stop'
$PgBin     = 'C:\Program Files\PostgreSQL\17\bin'
$SevenZip  = 'C:\Program Files\7-Zip\7z.exe'
$OutDir    = 'D:\oeci-backups'
$CaFile    = 'C:\oeci-backup\prod-ca-2021.crt'
$ProjectRef = '<project-ref>'

$DbHost = "db.$ProjectRef.supabase.co"
$DbPort = 5432
$DbUser = 'postgres'
$DbName = 'postgres'

$Psql = Join-Path $PgBin 'psql.exe'

$dbSecure  = Read-Host 'Production database password' -AsSecureString
$arcSecure = Read-Host 'Archive passphrase (25+ characters, store it in the password manager)' -AsSecureString

function ConvertFrom-Secure {
  param([Parameter(Mandatory)][Security.SecureString]$Secure)
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
  try   { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

$dbPass  = ConvertFrom-Secure $dbSecure
$arcPass = ConvertFrom-Secure $arcSecure
$dbSecure.Dispose()
$arcSecure.Dispose()

if ([string]::IsNullOrEmpty($arcPass) -or $arcPass -eq 'System.Security.SecureString') {
  throw 'The archive passphrase was not read correctly. Nothing was written.'
}
if ($arcPass -match '["%]') {
  throw 'The passphrase must not contain " or % (they break 7-Zip and cmd quoting). Nothing was written.'
}

$saved = @{ PGPASSWORD = $env:PGPASSWORD; PGSSLMODE = $env:PGSSLMODE; PGSSLROOTCERT = $env:PGSSLROOTCERT }
$env:PGPASSWORD = $dbPass
try {
  Assert-SupabaseTarget -TargetHost $DbHost -TargetUser $DbUser -TargetPort $DbPort -TargetDatabase $DbName
} finally {
  $env:PGPASSWORD   = $saved.PGPASSWORD
  $env:PGSSLMODE    = $saved.PGSSLMODE
  $env:PGSSLROOTCERT = $saved.PGSSLROOTCERT
}

$stamp   = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
$archive = Join-Path $OutDir "oeci-public-$stamp.7z"

$dumpArgs = @(
  '-Fc', '-Z0', '--no-owner', '--schema=public',
  '-h', $DbHost, '-p', $DbPort, '-U', $DbUser, '-d', $DbName
) -join ' '

$pDump = New-Object System.Diagnostics.Process
$pDump.StartInfo.FileName               = Join-Path $PgBin 'pg_dump.exe'
$pDump.StartInfo.Arguments              = $dumpArgs
$pDump.StartInfo.UseShellExecute        = $false
$pDump.StartInfo.RedirectStandardOutput = $true
$pDump.StartInfo.CreateNoWindow         = $true
$pDump.StartInfo.EnvironmentVariables['PGPASSWORD']     = $dbPass
$pDump.StartInfo.EnvironmentVariables['PGSSLMODE']      = 'verify-full'
$pDump.StartInfo.EnvironmentVariables['PGSSLROOTCERT']  = $CaFile
$pDump.StartInfo.EnvironmentVariables['PGCONNECT_TIMEOUT'] = '15'

$pZip = New-Object System.Diagnostics.Process
$pZip.StartInfo.FileName              = $SevenZip
$pZip.StartInfo.Arguments             = "a -t7z -mhe=on -mx=9 -bd -y -p`"$arcPass`" -si`"oeci.dump`" `"$archive`""
$pZip.StartInfo.UseShellExecute       = $false
$pZip.StartInfo.RedirectStandardInput = $true
$pZip.StartInfo.CreateNoWindow        = $true

$streamOk  = $false
$streamErr = $null
try {
  $null = $pDump.Start()
  $null = $pZip.Start()
  $pDump.StandardOutput.BaseStream.CopyTo($pZip.StandardInput.BaseStream, 81920)
  $streamOk = $true
}
catch {
  $streamErr = $_
}
finally {
  # Close 7-Zip's stdin exactly once so it can finalise, then make sure neither
  # child is left running. A process that does not exit within a minute is killed.
  if ($pZip -and $pZip.StartInfo.RedirectStandardInput) {
    try { $pZip.StandardInput.BaseStream.Close() } catch { }
  }
  foreach ($proc in @($pDump, $pZip)) {
    if (-not $proc) { continue }
    try {
      if (-not $proc.HasExited -and -not $proc.WaitForExit(60000)) { $proc.Kill() }
      $null = $proc.WaitForExit(10000)
    } catch { }   # the process never started, or already exited
  }
  Remove-Variable dbPass, arcPass -ErrorAction SilentlyContinue
  $env:PGPASSWORD    = $saved.PGPASSWORD
  $env:PGSSLMODE     = $saved.PGSSLMODE
  $env:PGSSLROOTCERT = $saved.PGSSLROOTCERT
}

$dumpExit = if ($pDump -and $pDump.HasExited) { $pDump.ExitCode } else { -1 }
$zipExit  = if ($pZip  -and $pZip.HasExited)  { $pZip.ExitCode }  else { -1 }

if (-not $streamOk -or $dumpExit -ne 0 -or $zipExit -ne 0) {
  $bad = $archive
  if (Test-Path -LiteralPath $archive) {
    $bad = "$archive.INCOMPLETE"
    Move-Item -LiteralPath $archive -Destination $bad -Force
  }
  $reason = if ($streamErr) { "stream copy failed: $($streamErr.Exception.Message)" }
            else { "pg_dump exit $dumpExit, 7-Zip exit $zipExit" }
  throw "Backup FAILED ($reason). Incomplete output: $bad — delete it. No backup exists for this run."
}

Get-FileHash -Algorithm SHA256 -Path $archive |
  ForEach-Object { "$($_.Hash)  $([IO.Path]::GetFileName($archive))" } |
  Set-Content -Encoding ASCII "$archive.sha256"

Get-Item $archive, "$archive.sha256" | Select-Object Name, Length, LastWriteTime
```

Expected: both exit codes `0`, an archive of roughly the database size or smaller, and a `.sha256`
file beside it. `-mhe=on` encrypts the archive headers, so the member name `oeci.dump` is not
readable in the file; 7-Zip's 7z format encrypts with **AES-256**.

A failure is never left ambiguous: the partial archive is renamed to `*.7z.INCOMPLETE`, the message
names it, and no `.sha256` file is written — so nothing downstream can mistake it for a backup.

### Stage 2 — verify the archive, with the real passphrase

```powershell
$ErrorActionPreference = 'Stop'
$SevenZip = 'C:\Program Files\7-Zip\7z.exe'
$archive  = 'D:\oeci-backups\oeci-public-20261203T081500Z.7z'

$arcSecure = Read-Host 'Archive passphrase' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($arcSecure)
try   { $arcPass = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
$arcSecure.Dispose()

# Guards against the classic bug: interpolating the SecureString object itself
# into the command, which produces the literal text 'System.Security.SecureString'.
if ([string]::IsNullOrEmpty($arcPass) -or $arcPass -eq 'System.Security.SecureString') {
  throw 'The passphrase was not converted from the SecureString. Nothing was tested.'
}
if ($arcPass -match '["%]') { throw 'The passphrase must not contain " or %.' }

try {
  # 2a. the file is the one that was written
  $expected = ((Get-Content "$archive.sha256" -Raw) -split '\s+')[0]
  $actual   = (Get-FileHash -Algorithm SHA256 $archive).Hash
  if ($actual -ne $expected) { throw 'SHA-256 mismatch: the file changed. Do not keep it, do not delete older backups.' }

  # 2b. it is really encrypted: a wrong passphrase must fail
  & $SevenZip t -bd "-pTHIS-IS-NOT-THE-PASSPHRASE" $archive 2>&1 | Out-Null
  if ($LASTEXITCODE -eq 0) { throw 'The archive opened with a wrong passphrase: it is not encrypted.' }

  # 2c. the real passphrase must verify the archive and list exactly one member
  $listing = & $SevenZip l -bd "-p$arcPass" $archive
  if ($LASTEXITCODE -ne 0) { throw "7-Zip could not open the archive with the real passphrase (exit $LASTEXITCODE)." }
  if (-not ($listing | Select-String 'oeci\.dump')) { throw 'The archive does not contain oeci.dump.' }

  & $SevenZip t -bd "-p$arcPass" $archive
  if ($LASTEXITCODE -ne 0) { throw "7-Zip integrity test failed (exit $LASTEXITCODE)." }
}
finally {
  Remove-Variable arcPass -ErrorAction SilentlyContinue
}
```

Expected: `Everything is Ok`, `Files: 1`, and a listing line naming `oeci.dump`. The wrong-passphrase
probe failing is the proof that the archive is encrypted, and 2c proves the passphrase that will be
stored in the password manager is the one that opens it.

### Stage 3 — isolated restore drill, no Docker

> **Prefer the scripted drill.** `scripts/backup-production.ps1 -Drill` is the procedure the CI
> workflows run, on Windows PowerShell 5.1 with PostgreSQL 17 and on pwsh with PostgreSQL 16, and it
> is the one whose failure paths are tested. The hand-run block below is the fallback for an operator
> who wants to see each step; it was written when its `pg_restore` step read a .NET-created stdin
> pipe, which Windows PowerShell 5.1 rejects, and it has since been corrected to the same file-based
> restore the scripts use. If you find a .NET stream (`RedirectStandardInput`,
> `StandardOutput.BaseStream.CopyTo`) in any restore step here, that text is stale — report it rather
> than running it.

The drill restores into its own throwaway cluster on port 55432 and needs `Assert-SupabaseTarget`
from the preflight block in the same session. It never touches production and it
does not need Docker or WSL.

```powershell
$ErrorActionPreference = 'Stop'
$PgBin     = 'C:\Program Files\PostgreSQL\17\bin'
$SevenZip  = 'C:\Program Files\7-Zip\7z.exe'
$Psql      = Join-Path $PgBin 'psql.exe'
$Drill     = 'C:\oeci-drill'
$archive   = 'D:\oeci-backups\oeci-public-20261203T081500Z.7z'
$CaFile    = 'C:\oeci-backup\prod-ca-2021.crt'
$ProjectRef = '<project-ref>'
$DbHost    = "db.$ProjectRef.supabase.co"
$DbPort    = 5432
$DbUser    = 'postgres'
$DbName    = 'postgres'

$arcSecure = Read-Host 'Archive passphrase' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($arcSecure)
try   { $arcPass = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
$arcSecure.Dispose()
if ([string]::IsNullOrEmpty($arcPass) -or $arcPass -eq 'System.Security.SecureString') {
  throw 'The passphrase was not converted from the SecureString.'
}

if (Get-NetTCPConnection -LocalPort 55432 -ErrorAction SilentlyContinue) {
  throw 'Port 55432 is already in use. Stop that server first: this drill must use its own cluster.'
}

function Invoke-PsqlChecked {
  param([Parameter(Mandatory)][string]$Database, [Parameter(Mandatory)][string]$Query, [string]$OutFile)
  if ($OutFile) {
    & $Psql -h 127.0.0.1 -p 55432 -U postgres -d $Database -At -F '|' -c $Query | Set-Content -Encoding ASCII $OutFile
  } else {
    & $Psql -h 127.0.0.1 -p 55432 -U postgres -d $Database -At -c $Query
  }
  if ($LASTEXITCODE -ne 0) { throw "psql failed on database '$Database' (exit $LASTEXITCODE). Query: $Query" }
  if ($OutFile) {
    if (-not (Test-Path -LiteralPath $OutFile)) { throw "psql produced no file: $OutFile" }
    if ((Get-Item -LiteralPath $OutFile).Length -eq 0) { throw "psql produced an empty file: $OutFile" }
  }
}

New-Item -ItemType Directory -Force $Drill | Out-Null
& "$PgBin\initdb.exe" -D "$Drill\data" -U postgres -A trust -E UTF8 --locale=C
if ($LASTEXITCODE -ne 0) { throw 'initdb failed.' }
& "$PgBin\pg_ctl.exe" -D "$Drill\data" -o '"-p 55432 -c listen_addresses=127.0.0.1"' -l "$Drill\pg.log" -w start
if ($LASTEXITCODE -ne 0) { throw 'the drill cluster did not start.' }

try {
  & "$PgBin\createdb.exe" -h 127.0.0.1 -p 55432 -U postgres -T template0 drill
  if ($LASTEXITCODE -ne 0) { throw 'createdb failed.' }

  # Legacy three-role fixture only. The current scripted drill instead decrypts and
  # inspects the archive with pg_restore --schema-only in memory, discovers every
  # referenced principal, and creates only missing roles in the disposable cluster.
  # Do not use this fixed list for the current ACL fixture or a production archive.
  Invoke-PsqlChecked -Database drill -Query @'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END
$$;
DROP SCHEMA public CASCADE;
'@

  # Decrypt to a file and restore from that file. On Windows PowerShell 5.1 `pg_restore`
  # rejects a stdin pipe that .NET creates for it, which is exactly the mistake an earlier
  # version of this block made. A file argument restores correctly, lets the PGDMP signature
  # be checked before anything is written to the cluster, and gives a readable exit code.
  $plainDump = Join-Path $Drill 'restore-dump.custom'
  if (Test-Path $plainDump) { Remove-Item $plainDump -Force }
  $null = New-Item -ItemType File -Path $plainDump -Force
  $sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  & "$env:SystemRoot\System32\icacls.exe" "$plainDump" /inheritance:r /grant:r "*${sid}:F"
  if ($LASTEXITCODE -ne 0) { throw 'icacls could not restrict the decrypted dump. No plaintext is written.' }

  # The shell writes the file: -so sends the member to stdout, -bso0 keeps the 7-Zip banner
  # out of it, and <nul gives 7-Zip no stdin to wait on. The passphrase reaches 7-Zip on
  # this command line, so this form is for a throwaway drill on your own machine.
  & cmd.exe /d /s /c "`"$SevenZip`" x -so -y -bd -bso0 `"-p$arcPass`" `"$archive`" <nul >`"$plainDump`""
  $unzipExit = $LASTEXITCODE
  Remove-Variable arcPass -ErrorAction SilentlyContinue
  if ($unzipExit -ne 0) {
    Remove-Item $plainDump -Force -ErrorAction SilentlyContinue
    throw "7-Zip could not decrypt the archive (exit $unzipExit). The archive is not restorable."
  }

  $head = @(Get-Content -Path $plainDump -Encoding Byte -TotalCount 5)
  if (($head.Count -ne 5) -or ((($head | ForEach-Object { [char]$_ }) -join '') -ne 'PGDMP')) {
    Remove-Item $plainDump -Force -ErrorAction SilentlyContinue
    throw 'The decrypted data is not a PostgreSQL custom-format dump. The archive is not restorable.'
  }

  & "$PgBin\pg_restore.exe" -h 127.0.0.1 -p 55432 -U postgres -d drill --no-owner --exit-on-error "$plainDump"
  $restoreExit = $LASTEXITCODE
  Remove-Item $plainDump -Force -ErrorAction SilentlyContinue
  if (Test-Path $plainDump) { throw 'The decrypted dump could not be removed. Delete it by hand: it is plaintext.' }
  if ($restoreExit -ne 0) { throw "pg_restore failed (exit $restoreExit). The archive is not restorable." }

  # Exact row counts for EVERY table in public, on both sides.
  $gen = @'
SELECT string_agg(format('SELECT %L::text AS table_name, count(*)::bigint AS rows FROM public.%I',
                         c.relname, c.relname), ' UNION ALL ' ORDER BY c.relname) || ' ORDER BY 1'
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind = 'r'
'@

  $countSql = Invoke-PsqlChecked -Database drill -Query $gen
  if ([string]::IsNullOrWhiteSpace($countSql)) { throw 'Could not build the count query from the restored catalog.' }

  Invoke-PsqlChecked -Database drill -Query $countSql -OutFile "$Drill\restored-counts.txt"

  # Production counts, over TLS, with the same preflight as the backup.
  $prodSecure = Read-Host 'Production database password' -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($prodSecure)
  $saved = @{ PGPASSWORD = $env:PGPASSWORD; PGSSLMODE = $env:PGSSLMODE; PGSSLROOTCERT = $env:PGSSLROOTCERT }
  try {
    $env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
    Assert-SupabaseTarget -TargetHost $DbHost -TargetUser $DbUser -TargetPort $DbPort -TargetDatabase $DbName

    $prodCountSql = & $Psql -h $DbHost -p $DbPort -U $DbUser -d $DbName -At -c $gen
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($prodCountSql)) {
      throw 'Could not build the count query against production.'
    }
    & $Psql -h $DbHost -p $DbPort -U $DbUser -d $DbName -At -F '|' -c $prodCountSql |
      Set-Content -Encoding ASCII "$Drill\production-counts.txt"
    if ($LASTEXITCODE -ne 0) { throw 'Reading the production counts failed.' }
  }
  finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    $prodSecure.Dispose()
    $env:PGPASSWORD    = $saved.PGPASSWORD
    $env:PGSSLMODE     = $saved.PGSSLMODE
    $env:PGSSLROOTCERT = $saved.PGSSLROOTCERT
  }

  foreach ($file in @("$Drill\production-counts.txt", "$Drill\restored-counts.txt")) {
    if (-not (Test-Path -LiteralPath $file)) { throw "Missing count file: $file" }
    if ((Get-Item -LiteralPath $file).Length -eq 0) { throw "Empty count file: $file" }
  }

  $prodLines     = @(Get-Content "$Drill\production-counts.txt")
  $restoredLines = @(Get-Content "$Drill\restored-counts.txt")

  $prodNames     = @($prodLines     | ForEach-Object { ($_ -split '\|')[0] })
  $restoredNames = @($restoredLines | ForEach-Object { ($_ -split '\|')[0] })

  $missing = Compare-Object -ReferenceObject $prodNames -DifferenceObject $restoredNames
  if ($missing) {
    $missing | Format-Table | Out-String | Write-Host
    throw 'The restored table set does not match production. RESTORE NOT VERIFIED.'
  }

  $diffs = Compare-Object -ReferenceObject $prodLines -DifferenceObject $restoredLines
  if ($diffs) {
    $diffs | Format-Table | Out-String | Write-Host
    throw 'Row counts differ: the restore is incomplete or truncated. RESTORE NOT VERIFIED.'
  }

  $restoredLines
  Write-Host "RESTORE VERIFIED: $($prodNames.Count) tables, identical exact row counts."
}
finally {
  & "$PgBin\pg_ctl.exe" -D "$Drill\data" -m fast -w stop
}
```

Every `psql` call above is checked: a non-zero exit throws, and an empty or missing count file
throws. The two comparisons are separate and both mandatory — first the **set of table names**, then
the **exact counts**, line for line. `RESTORE VERIFIED` is printed only after both pass; there is no
code path that reaches it otherwise.

`count(*)` per table, never `pg_stat_user_tables.n_live_tup` — that is an estimate, and an estimate
cannot prove a restore.

Expected output ends with:

```
contact_message_notes|2
contact_messages|3
contact_message_events|0
message_outbox|0
prayer_requests|3
profiles|2
...
RESTORE VERIFIED: 41 tables, identical exact row counts.
```

Cleanup, after recording the result in the operations log:

```powershell
Remove-Item -Recurse -Force C:\oeci-drill
```

The restored copy is deleted, the archive stays, and no decrypted file was ever written to disk.

### Failure handling

| Symptom | Meaning | Action |
| --- | --- | --- |
| `pg_dump failed (exit N)` | connection, credentials, or a mid-dump error | delete the partial `.7z`, fix the cause, rerun. Never keep a partial archive |
| `7-Zip failed (exit N)` | encryption or disk error | delete the partial `.7z`; check free space and the passphrase quoting rule |
| `7z t` with a wrong passphrase **succeeds** | the archive is not encrypted | stop immediately: the passphrase was not applied, and any copy of the file is exposed. Delete it |
| `Everything is Ok` never appears | CRC error or truncated archive | the backup is unusable and the source must be re-dumped now |
| SHA-256 mismatch | the file changed after it was written | do not delete older backups; re-dump and investigate the storage |
| `pg_restore` exit ≠ 0 | archive not restorable | the backup does not exist for recovery purposes; keep the file for diagnosis, re-dump |
| `schema "public" already exists` | the drill target was not emptied | re-run the `DROP SCHEMA public CASCADE` step |
| row counts differ | partial restore or an in-flight write | keep both count files, do not delete anything, investigate before trusting the backup |
| `Root CA not found` / `not a PEM certificate` | the CA file is missing or wrong | download it again from the dashboard. Never continue with `PGSSLMODE` relaxed |
| `Preflight connection … failed` | wrong host, credentials, or the direct endpoint is unreachable over IPv4 | switch `$Profile` to `session-pooler` explicitly (5432, user `postgres.<ref>`), rerun the preflight. Do not change the SSL mode |
| `connection is not encrypted` | `pg_stat_ssl.ssl` is not true | stop. Nothing may run over an unencrypted or unverified link |
| `does not name project` / `pooler user … does not belong` | wrong project | fix `$ProjectRef`, rerun the preflight |
| `no public.schema_migrations` | reachable, but not the church database | stop; this is a different project or an empty database |
| `Backup FAILED … .7z.INCOMPLETE` | dump, stream copy or 7-Zip failed | delete the `.INCOMPLETE` file. No `.sha256` exists, so it cannot be mistaken for a backup |
| `psql failed on database …` / `empty file` / `Missing count file` | the counting step did not complete | `RESTORE VERIFIED` is never printed; fix the cause and rerun the drill |
| `table set does not match` | the archive and production disagree about which tables exist | keep both files; the archive is older or incomplete. Re-dump |
| `initdb`/`pg_ctl` missing | client tools only | install the PostgreSQL 17 server component; this is the only extra dependency in this procedure |

### What is exported

One `pg_dump --format=custom --schema=public` of the production database, encrypted in the same
pipeline:

| Included | Detail |
| --- | --- |
| Tables and rows | all 37 tables today (41 after 010), every row, including `contact_messages`, `profiles`, `sessions`, `prayer_requests` and the `media_assets` metadata |
| Sequences | current values, so new ids do not collide after a restore |
| Indexes, constraints, triggers | those defined in `public` |
| Functions | any function defined in `public` |
| RLS state and table grants | `ENABLE ROW LEVEL SECURITY` is part of the table DDL; non-default grants are emitted as `GRANT`/`REVOKE` |
| Ownership | **not** included (`--no-owner`); the restore target assigns it |

### What is not exported

| Excluded | Why it matters |
| --- | --- |
| Supabase-managed schemas: `auth`, `storage`, `realtime`, `graphql`, `graphql_public`, `extensions`, `vault`, `supabase_functions`, `supabase_migrations`, `net`, `cron` | the application does not use Supabase Auth — sessions are its own `sessions` table — so `auth` holds nothing the application reads. If that ever changes, this list changes with it |
| Storage bucket objects | `media_assets` and `media_links` store paths and URLs, not bytes. A restored database will point at files that were never exported. Download the bucket separately if uploaded media must survive |
| Project configuration | API keys, Auth providers, Edge functions, custom domains, pooler settings, database roles and role memberships — the drill creates `anon`, `authenticated` and `service_role` by hand for this reason |
| The extensions themselves | `gen_random_uuid()` comes from core/`pgcrypto`; the extension must exist on the restore target before the dump is replayed |
| Everything outside the database | Vercel project settings and environment variables, DNS, the email provider |

### After a real restore: re-check the locks

A dump with `--no-owner` and default-equivalent ACLs emits no `GRANT`/`REVOKE` for a table whose
ACL is already "owner only". If the restore target has broad defaults (for example a brand-new
Supabase project), the restored tables would inherit them. After any real restore, re-run the
statements from `docs/security/contact-message-rls.md` and confirm that `relacl` names neither
`anon` nor `authenticated` and that `pg_default_acl` does not either.

### What this procedure cannot promise

* **Recovery point.** Everything written since the last export is gone. Weekly exports mean up to
  seven days; a migration-only schedule would mean up to three months, which is not acceptable for a
  live inbox.
* **Recovery time.** Roughly one to two hours: provision, restore, verify, repoint `DATABASE_URL`,
  redeploy.
* **Anything outside `public`.** See the table above.
* **One encrypted file on one disk is not a backup.** Copy the `.7z` **and** its `.sha256` to the
  church's OneDrive folder and to a second, independent medium, and confirm both copies before
  removing anything local.

### Residual risks of this procedure

* **7-Zip takes the passphrase on its command line.** Unlike `pg_dump`, `7z.exe` has no way to read
  a passphrase from anywhere else, so for the duration of the run it is visible in the process
  command line to the same Windows account and to administrators on that machine. Mitigations: run
  it on the owner's own workstation, never in a shared session; use a long random passphrase kept in
  the password manager; the window is the length of the compression run. Do not "fix" this by
  writing the passphrase into a script file.
* **Shell pipelines are used in the scripted drill and production backup, and nowhere else.**
  `scripts/backup-production.ps1` runs `pg_dump` into 7-Zip, and the restore's 7-Zip extraction, through
  one shell command each, with the passphrase in the environment, never on the command line.
  `pg_dump` failure is detected by a flag file, because 7-Zip alone would report success. On
  Windows PowerShell 5.1, `pg_restore` rejected a stdin pipe created by .NET, and the .NET-created
  dump pipe produced a dump with three bytes before `PGDMP`; both are why these paths changed.
  `scripts/backup-stage0-rehearsal.ps1` now uses the same two forms - one shell pipeline for the
  dump, a file for the restore - so no restore step in this repository depends on a .NET pipe.
  The hand-run Stage 3 block above is the one place a passphrase still appears on a command line
  (`7z x -p`), because it is written to be pasted into a console; the scripts pass it through the
  environment instead. `scripts/tests/backup-stage0-rehearsal.tests.ps1` fails if a .NET stream
  returns to either script, and the `stage0-windows-51` job in
  `.github/workflows/backup-drill-windows.yml` runs the rehearsal for real on PostgreSQL 17.
* **The drill restore holds the decrypted dump in a plaintext file.** See the next entry.
* **TLS is pinned to a downloaded root CA.** If Supabase rotates its CA, `verify-full` will start
  failing loudly — which is the intended behaviour — and the file must be replaced from the
  dashboard. There is no automatic fallback, no `sslmode=require`, and no plaintext path anywhere in
  this procedure.
* **Port 6543 is never used.** It is the transaction pooler, it cannot hold a dump snapshot, and the
  preflight refuses any port other than 5432.
* **`PGPASSWORD` lives in the process environment** of `pg_dump` and `psql` for the duration of the
  run. It is never on a command line and never written to disk; the scripts restore the previous
  environment values in `finally` and remove the plaintext variables.
* **Version drift.** Dump with the PostgreSQL 17 client; a newer client against an older server is
  fine, the reverse is not.
* **Plaintext dump during the restore (decision, with remaining risk).** `pg_restore` cannot be
  reliably fed from a stdin pipe on Windows PowerShell 5.1, and a file argument restores correctly.
  So the production script decrypts the archive to `restore-dump.custom` inside its work folder
  (default `%TEMP%\oeci-restore-<id>`, or `-WorkRoot`), and restores from that file. What is done
  about it:
  - Created empty and then restricted before any plaintext is written: on Windows, inheritance is
    removed and only the current user's SID keeps full control (`icacls`); elsewhere, mode 600.
    If the restriction cannot be applied, nothing is decrypted.
  - The work folder must not be inside a git repository (the run refuses), and the archive
    passphrase never reaches a file.
  - The file is deleted right after `pg_restore` returns, whatever its outcome, and cleanup removes
    it again on every path, including a kept work folder after a failed run.
  - **Deletion is not secure erasure.** Deleting unlinks the file; the bytes can remain in free
    space, on an SSD until the controller reuses them, in the NTFS journal, in a volume shadow copy
    taken during the window, in a hibernation or page file, and in a crash dump.
  - **Exposure:** any process running as the same account during the window; administrators; any
    backup, search or anti-malware product that reads the file; and any cloud sync client, if
    `-WorkRoot` points into a synced folder. The check above covers git repositories only, not
    sync folders, so **do not point `-WorkRoot` at OneDrive, Dropbox, or any other synced folder.**
  - **Decision:** this trade-off is accepted for the drill, which uses synthetic data on a disposable
    runner. For production data, run the restore step only on the owner's own machine with full-disk
    encryption on, with `-WorkRoot` on a local, unsynced disk, and with no other user sessions open.
    Whether a production run may restore real data on a given machine is a separate sign-off item.
* **The drill cluster uses `-A trust`** on `127.0.0.1` port 55432. It is temporary, is deleted
  afterwards, and must never be exposed on a network interface.

### Verified while writing this procedure

The SQL and the shape of the drill were executed against a real PostgreSQL 16 cluster (the binaries
available in the authoring environment; the owner's client is 17.12) with a stand-in stream cipher
in place of 7-Zip:

* dump → encrypt in one pipe, no plaintext file created;
* decrypt → `pg_restore` from stdin, exit `0`;
* exact `count(*)` identical for every `public` table on both sides (`3`/`2`/`3`/`2`);
* a 20,000-character message and non-ASCII text (`ünïcode ✓ 🙂`) restored byte-for-byte;
* `ENABLE ROW LEVEL SECURITY` survived the round trip;
* wrong passphrase → `pg_restore` exit `1`, *input file does not appear to be a valid archive*;
* truncated archive → exit `1`; tampered ciphertext → SHA-256 mismatch;
* restoring into a non-empty schema → exit `1`, *schema "public" already exists*.

* the Stage 3 `DO` block exactly as printed in this document — including `rolname = 'anon'` — was
  executed against a real server and created the three roles, then `DROP SCHEMA public CASCADE`
  succeeded (a unit test now extracts that block from this file and runs it, so the quoting cannot
  regress silently);
* the preflight TLS/identity probe (identity, `pg_stat_ssl`, `to_regclass('public.schema_migrations')`)
  returns one row of four fields; PostgreSQL's `server_version` is queried separately and parsed strictly;
* the per-table count generator (`string_agg(format('…%I…'))`) produced and ran the exact-count
  query on both databases;
* the **whole Stage 0 sequence**, in the order the script runs it, against two separate clusters:
  source on `127.0.0.1:55432`, restore on `127.0.0.1:55433`. Counts were identical, the
  20,000-character row and the non-ASCII row matched by `md5`, RLS survived, `anon` was still denied
  `SELECT` on `contact_messages`, and a wrong passphrase still failed.

Not executed in that environment: `7z.exe`, Windows PowerShell 5.1 and Windows 11 itself, and any
connection to Supabase (so `verify-full`, `PGSSLROOTCERT` and the pooler profile are unproven here).
The Stage 0 script is now both parsed **and run** by the repository's Windows PowerShell 5.1 CI:
the `stage0-windows-51` job of `.github/workflows/backup-drill-windows.yml` starts a child
`powershell.exe` on `windows-latest` with the real `pg_ctl.exe`/`pg_restore.exe` of PostgreSQL 17 and
the real `7z.exe`, runs the rehearsal end to end, and then proves that the transcript says
`STAGE 0 PASSED` and that no decrypted dump, cluster, port or work folder survived.

That proves the procedure works on Windows PowerShell 5.1. It does not prove this particular laptop:
GitHub's runner is not the owner's Windows 11 machine, and its 7-Zip build is not the one the owner
installed. **The owner must still run Stage 0 on the target machine, and the result must be
`STAGE 0 PASSED`, before the first production backup.** Until then the owner's own 7-Zip build and
any connection to Supabase (`verify-full`, `PGSSLROOTCERT`, the pooler profile) remain unverified.

## Migrations — explicit, never automatic

**A production build must never open or migrate the database. Migrations are an
explicit, separate step.**

Migrations live in `src/lib/db/schema.ts` as a named list (`MIGRATIONS`). The
only function permitted to apply them is `migrateExplicitly()`, called by
`npm run db:migrate` and by nothing else.

### The three environments

| Context | What happens |
| --- | --- |
| `next build` | The migration runner is a **no-op**. The database driver is never opened. A build creates no files, migrates nothing, seeds nothing. |
| Production request time | The schema is **verified, not changed**. If a migration is missing, the request fails with: *"The database schema is missing or out of date. Run `npm run db:migrate` before starting the application."* |
| Development | Migrations still run automatically, so a fresh checkout works. This convenience is refused in build and production. |

### Correct release sequence

```bash
npm ci                  # deterministic install
npm run build           # must NOT touch the database
npm run db:migrate      # the explicit schema step — run BEFORE start
npm start               # or the host's Next.js preset
```

If `db:migrate` is skipped, the application fails fast with the message above
rather than silently altering a schema. That failure is the intended behaviour.

**On a managed platform** (Vercel and similar) the build and the runtime are
separate. Run `npm run db:migrate` as a one-off job against the production
`DATABASE_URL` **before** promoting the deployment, not as part of the build
command. Never put `db:migrate` in a build hook — that reintroduces the exact
problem this rule exists to prevent.

### Rules for new migrations

1. Add a new named step to `MIGRATIONS`; **never edit an applied step**. The
   runner records applied steps by name, so a reused name is silently skipped.
2. The series currently runs `002`…`012`. `013` is the next free number.
   `010_message_delivery` is the Phase 1b contact-message step (see below),
   `011_programme_confirmation` is the programme approval queue
   (`docs/runbooks/migration-011-programme-confirmation.md`) and
   `012_church_operations` adds the attendance registers, the visitor register,
   the Live section, the FAQ, the widened testimonies table and the giving ledger.
   `011` **is** applied to production (it is in `schema_migrations`; never re-run
   it). `010` and `012` are written and **neither is applied to production** —
   both need the four gates below.

   `012_church_operations` is safe to re-run in a test database: every statement is
   `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS` or a guarded
   `DO $$ … $$`. It widens the *existing* `testimonies` table from migration 003
   rather than creating a second one, and it maps legacy rows by what they already
   say — a published row whose author consented stays published, anything else is
   held back as private. It does not invent consent for any existing row.
3. Prefer additive SQL (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`).
4. Take an encrypted backup before applying a migration in production.
5. Verify on a disposable database first, then against a restore of production.

### Phase 1b — contact message delivery (migration 010)

`010_message_delivery` is additive and idempotent. It:

* adds `reference`, `category`, `assigned_to`, `first_read_at`, `responded_at`,
  `archived_at` and `updated_at` to `contact_messages`;
* backfills a reference and `category = 'general'` for rows that predate it — **no other column is
  touched**, so the genuine message stored before Phase 1b keeps its sender, wording, status and
  creation time;
* creates `contact_message_notes`, `contact_message_events`, `message_outbox` and
  `contact_message_write_failures` with indexes;
* backfills 20-character references; an older 8- or 12-character reference is left as it is,
  because a visitor may already be quoting it. The backfill carries **74 random bits**, not 80: it
  takes the first 80 bits of a UUIDv4, of which 4 version bits and 2 variant bits are fixed. New
  references, written by the application from `crypto.getRandomValues()`, do carry the full 80.
  The unique index and the three-attempt retry are the operative guarantee either way.

**010 is still NO-GO.** Order is necessary but not sufficient: the schema step may only run once
the four gates in `docs/runbooks/migration-010-stage6a.md` have evidence — a full encrypted
backup, a restore rehearsal against that backup, explicit owner authorisation, and a successful
read-only migration verification. Until then the code must not be promoted to a deployment that
receives traffic, because a preview wired to the production database fails closed on every
database route and the contact form refuses every message instead of saving it.

**Release order matters.** `ensureMigrated()` verifies in production that every migration is
recorded, so the schema step must run **before** the new deployment receives traffic:

```bash
# 1. backup (see "Backups")
# 2. schema step, against the production DATABASE_URL
npm run db:migrate
# 3. deploy the Phase 1b code
```

If the code is deployed first, the admin and contact pages fail fast with
"The database schema is missing or out of date" — loud and harmless, never a silent partial
schema.

**After the migration, before the deployment is announced:**

1. Open `/admin/messages` as an administrator with `messages.manage`.
2. Confirm the pre-existing message from 16 December 2026 is listed, unread, with its wording
   intact, and open it so the church office has it in view.
3. Confirm the banner reads "Email sending is not configured yet" and that the queued
   notification shows **Pending**, never Sent.
4. Submit one labelled test message from the public contact form; confirm it appears in the inbox,
   that its reference matches what the visitor was shown, and that its notification is pending.
5. Archive the labelled test message (archiving is a state, not a deletion). Do not touch the
   genuine message.

**If the inbox shows "Some messages were saved without a complete record".** A secondary write (the
handling history, the outbox row or the activity log) failed at submission time. The message itself
is saved and readable. Open each reference listed, do what the missing record would have prompted,
then press **Mark as reviewed**. Reviewing keeps the row and records who looked, so the gap stays
auditable.

*Limit worth knowing:* if the database was unreachable for the secondary write, it may also have
been unreachable for the record of that failure. In that case the failure is **not** in the inbox —
it exists only as one server log line naming the reference and the failing write, with no message
content or personal data. If the log is the only place it appears and the log has rolled over, the
gap is unrecoverable; the message is not. Persisting it outside the database would need a decision
about where that store lives.

**The queue only sends when a provider exists.** `configuredEmailTransport()` returns `null` until
decision X15 is approved and a provider is wired in; with no transport, `deliverDue()` claims
nothing and leaves every row pending. A future scheduled job can call `deliverDue()` — until then
the queue is processed on submission and by the inbox's "Process queue now" button, both of which
are no-ops without a provider.

## Health checks before every release

```bash
npm run typecheck     # TypeScript must be clean
npm test              # marking, scoring, period and password logic
npm run build         # production build must succeed
npm run smoke         # every public/member/admin route answers without a 5xx
```

`npm run smoke` needs a running server and a development database; it signs in using the
dev-only helper, so it must never be pointed at production.

## Dependency overrides — why they exist and when to remove them

`package.json` carries an `overrides` block. JSON cannot hold comments, so the
reasoning lives here. There is currently **one** override.

### `overrides.postcss = "^8.5.23"`

**Why.** `next@15.5.29` pins `postcss` to an exact version, `8.4.31`, as its own
nested dependency. That copy sits inside four published advisories:

| Advisory | Affected | Patched |
| --- | --- | --- |
| GHSA-qx2v-qp2m-jg93 — unescaped `</style>` in stringify output | `<8.5.10` | 8.5.10 |
| GHSA-6g55-p6wh-862q — arbitrary file read via `sourceMappingURL` | `<=8.5.11` | 8.5.12 |
| GHSA-r28c-9q8g-f849 — path traversal in previous source-map loading | `<=8.5.17` | 8.5.18 |
| GHSA-fxqj-rqcc-2cmp — incomplete fix of the above | `<=8.5.22` | 8.5.23 |

The application's own `postcss` was already `8.5.34` and unaffected — the
vulnerable package was only the nested copy. The override forces every consumer,
including Next, onto the patched line, which also lets npm deduplicate it away
entirely.

**Risk in practice was low**, and this is worth recording rather than
overstating: all four advisories require an attacker to control the *CSS input*
passed to `postcss().process()`. The site has exactly one stylesheet
(`src/app/globals.css`), no user-supplied CSS, and no runtime call into postcss;
it is processed once at build time. `postcss` appears in no file of the built
server bundle. The upgrade is taken because it is free and closes the finding,
not because the site was exploitable.

**When it can be removed.** Next pins a patched postcss natively from
**`next@16.3.0`** onward (8.5.23). No 15.x release does — 15.5.24 through 15.5.29
all pin 8.4.31, and so do 16.0.0 and 16.1.0. When Next is upgraded to 16.3.0 or
later, delete this override, regenerate the lockfile, and confirm
`npm audit` still reports zero. Doing it earlier would leave the nested copy
vulnerable again.

### `sharp` is held at `^0.35.6` (not an override — a direct upgrade)

`next` accepts `^0.34.3 || ^0.35.5`, so 0.35.6 is within Next's own range and npm
deduplicates to it. This clears three libvips/libheif/librsvg advisories, all
scoped to *"those processing untrusted input"*.

**What that means for this site, stated precisely.** The application has no
user-upload path — no form action reads a `File` from `FormData` — and
`next.config.ts` sets neither `remotePatterns` nor `domains`, so `next/image` has
no configured way to fetch a remote source. In the configuration as it stands,
the images it optimises are the ones committed under `public/`.

That is a statement about **this configuration and these inputs**, not a proof
that every conceivable path into libvips has been enumerated. `sharp` is also
invoked directly by `scripts/build-brand-assets.mjs` and `scripts/build-portraits.mjs`,
which run locally against committed or owner-supplied files. If a future change
adds an upload handler, a remote image pattern, or any endpoint that decodes
attacker-supplied image bytes, treat these advisories as live and re-assess
before shipping it. Keeping `sharp` on a patched line is the durable answer;
reasoning about reachability is the stopgap.

`sharp@0.35.6` requires **Node >= 20.9.0** (0.34.x allowed 18.x). Confirm the host
runtime meets that before deploying.

## Known operational notes

* PGlite is a single-process embedded database. Only one process may open `data/pglite` at a
  time — do not run scripts against it while the dev server is running.
* After editing `next.config.ts` the first request may 500 once; retry before investigating.
* Deleting `.next` while a dev server is running breaks that server; stop it first.

## Confirmed church facts (must stay in sync)

Three files carry the same church facts and must not drift apart. Change them together:

| File | What it holds |
| --- | --- |
| `src/lib/db/seed.ts` | `service_times` rows written on seed |
| `src/lib/confirmed-programmes.ts` | the public programme strip / event overlay |
| `scripts/publish-supplied-content.ts` | event records written to the database |

| Fact | Confirmed value |
| --- | --- |
| Sunday Morning Service | **08:20 – 10:30** `Africa/Accra` |
| Midweek Service (Wednesday) | **19:20 – 21:00** `Africa/Accra` |
| Venue | **JWPW+398, Sakumono, Greater Accra Region, Ghana** (Plus Code `6CQXJWPW+398`) |
| Pastor Appreciation Sunday | **13 December 2026 only**; 6 December withdrawn |
| 31st Night Service | date and venue only — time and programme stay NULL |

`scripts/publish-supplied-content.ts` deletes the withdrawn 6 December row on every run, so a
re-run cannot republish it. The 31st Night Service stores `starts_at = NULL` on purpose: the
church has not confirmed a start time, and inheriting the morning service hours would be an
invention. A 6-character Plus Code cannot resolve without its locality, so "Sakumono" must
always accompany the code.

## How `publish-supplied-content.ts` is prevented from reaching production

The protection is **structural, not a name check**. It rests on three independent facts, and
removing any one of them should be treated as a regression.

**1. There is no network database driver in the script.**
It imports `@electric-sql/pglite` and `node:fs`, and nothing else. It never imports `pg`, never
reads `DATABASE_URL` or `POSTGRES_URL`, and never passes a connection string. PGlite is *embedded*
Postgres: its constructor takes a **directory**, so there is no host, port, user or password that a
misconfigured environment variable could redirect. A hosted Postgres is simply not reachable from
this file — the capability is absent rather than merely disabled.

**2. `assertSafePgliteTarget()` proves the target is a local PGlite directory.**
In `src/lib/db/pglite-target.ts`, and run before the backup and before the database is opened.
It refuses unless *all* of these hold:

| Check | Refuses when |
| --- | --- |
| Value shape | `PGLITE_DATA_DIR` is empty, or is a URL/connection string (`postgresql://…`) |
| Durability | the value is `memory://` or `idb://` — a "successful" run would persist nothing |
| Path segment | any whole segment is `prod`, `production`, `prd` or `live` |
| Existence | the directory does not exist — PGlite would otherwise **create an empty database** and every write would land somewhere with no schema and no users |
| Content | the directory has no `PG_VERSION`, `base/` and `global/` |
| **Live server** | a real Postgres process is running on that directory (see below) |
| Environment drift | `DATABASE_URL` or `POSTGRES_URL` is set while running it |

That last row matters most. An operator who sets `DATABASE_URL` expecting a hosted write would
otherwise get a silent write to a local directory and believe production had been updated. The
script now refuses outright and says so.

**Why the "live server" check is the decisive one.** A PGlite directory and a real Postgres
cluster are both directories of Postgres files; a path name cannot tell them apart. But a real
cluster has a `postmaster.pid` whose **first line is the live server PID**, while PGlite writes a
negative placeholder (`-42`) because no server process exists. The guard reads that file and
signal-0-probes the PID. A live server means somebody's real database is on that path, and the
run stops. This is what catches a production cluster mounted at a neutral path such as
`/mnt/pgdata`, which the previous `/prod/i` test passed without comment.

**3. `assertEmbeddedSession()` asks the session itself.**
Immediately after connecting, before the first write, it runs
`SELECT inet_server_addr() IS NULL`. An embedded database has no server address; anything that
answers over a network does. If that check fails, the script exits without writing.

### What changed and why

The previous guard was a single line: `if (/prod/i.test(dir)) throw`. It was wrong in both
directions — it refused harmless local paths (`/home/prodriguez/dev/oeci-db`,
`/srv/apps/product-tools/db`) while waving through any real cluster at a path without those
letters. Both behaviours are now covered by tests in
`src/lib/db/pglite-target.test.ts`: the guard must refuse the hazards *and* must not refuse
ordinary work, because a guard that fires spuriously gets deleted by the next person.

### Verifying it yourself

```bash
npm test                      # includes the guard's refusal and non-refusal cases
PGLITE_DATA_DIR=/tmp/nope node --experimental-strip-types --import ./scripts/register.mjs \
  scripts/publish-supplied-content.ts          # refuses: directory does not exist
DATABASE_URL=postgresql://x@y/z PGLITE_DATA_DIR=/tmp/oeci-final-db \
  node --experimental-strip-types --import ./scripts/register.mjs \
  scripts/publish-supplied-content.ts          # refuses: DATABASE_URL is set
```

A successful run prints `target verified: …` and `session verified: embedded (Postgres 19.0)`
before it changes anything.

## Publication model

**Publication is authorised.** The church has given permission to publish the content and
photographs it supplied, so there is no church-review, approval or consent step anywhere in the
release path. Concretely:

| Surface | State |
| --- | --- |
| Three sermon summaries | `is_published = true`, text stored verbatim as supplied |
| Three December programmes | `is_published = true`; also described in `src/lib/confirmed-programmes.ts` |
| Supplied photographs | cleared for publication; served when the build is told it is the public site |
| Church location, Plus Code, service times | published from the confirmed values |

Two things are **not** publication gates and must not be confused with one:

1. `OECI_PUBLIC_PHOTOGRAPHS=1` — an operational flag marking a build as the public site. It is
   not a permission request. Without it, `/images/people/*` returns 404 so a stray development
   deployment cannot publish by inertia.
2. `is_published = false` on a row means the content is **unsupplied or incomplete**, never
   "awaiting church approval". Nothing supplied sits in that state.

Absent content is absent: the biography, statement of faith, ministries, social links, phone
number and giving details were never supplied, so those sections are intentionally empty rather
than invented.

> Step-by-step first-time setup: **[`docs/DEPLOYMENT-CHECKLIST.md`](./DEPLOYMENT-CHECKLIST.md)**.

## Deployment environment reference

| Variable | Required in production | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | **yes** | Managed PostgreSQL (Supabase). Its absence is a hard failure — see below |
| `DB_DRIVER` | optional | `postgres` is inferred from `DATABASE_URL` |
| `DB_POOLER_MODE` | **yes** in Vercel Production | `transaction` selects Supabase shared transaction pooling (6543) without changing the stored secret URL |
| `DB_SSL_NO_VERIFY` | **never** | Honoured only on a local container. **Ignored on any deployment** and logged as refused |
| `DB_SSL_CA` | optional | PEM of a private CA (Supabase's `prod-ca-2021.crt`). **Adds** a trusted root; never disables verification |
| `NEXT_PUBLIC_SITE_URL` | **yes** | Canonical origin for metadata, sitemap and robots |
| `OECI_PUBLIC_PHOTOGRAPHS` | **yes** (`=1`) | Marks the build as the public site; opens the photo gate |
| `OECI_HSTS_MAX_AGE` | no | Overrides the 180-day HSTS max-age |
| `OECI_HSTS_INCLUDE_SUBDOMAINS` | no | Adds `includeSubDomains`; only after TLS covers all subdomains |
| `DEMO_PASSWORD` | no | Local fixture only; must never be set with the retired value |
| `IP_HASH_SALT` | **yes** | Salt for IP hashing in security logs |
| `OECI_FRAME_ANCESTORS` | no | Extra CSP `frame-ancestors` origins. Leave **unset** in production |
| `OECI_ALLOW_PGLITE` | no | Local preview opt-in only, and only together with a loopback `NEXT_PUBLIC_SITE_URL`. Never set on a server |
| `OECI_PREVIEW_PHOTOGRAPHS`, `OECI_PREVIEW_NOTES` | **no** | Review builds only. Setting these in production shows the review bar |

### PGlite is local-only, enforced

`src/lib/db/index.ts` refuses to serve an embedded database on a real deployment. It combines two
independent signals:

1. **Deployment evidence** — `VERCEL_URL`, `OECI_PUBLIC_PHOTOGRAPHS`, a non-loopback
   `NEXT_PUBLIC_SITE_URL`, and the other hosting variables listed below. Any one of them is an
   absolute veto.
2. **An affirmative local claim** — in production mode, `OECI_ALLOW_PGLITE=1` *and* a loopback
   `NEXT_PUBLIC_SITE_URL`.

The guard deliberately does not key on `NODE_ENV` alone, because `next start` sets
`NODE_ENV=production` even on a laptop. It does not key on `NEXT_PUBLIC_SITE_URL` alone either:
an unset URL must not read as "local".

| `NODE_ENV` | hosting marker | `NEXT_PUBLIC_SITE_URL` | `OECI_ALLOW_PGLITE` | PGlite |
| --- | --- | --- | --- | --- |
| any | **set** | any | any | **refused** — deployment evidence is an absolute veto |
| production | — | public | any | **refused** |
| production | — | unset | `1` | **refused** — no local origin declared |
| production | — | unset | unset | **refused** |
| production | — | loopback | unset | **refused** |
| production | — | loopback | `1` | **allowed** — the local preview |
| development / test | any | any | any | **allowed** |

**Production-mode default deny.** In production mode PGlite needs *two* positive
signals — `OECI_ALLOW_PGLITE=1` **and** a loopback `NEXT_PUBLIC_SITE_URL`. Anything
else is refused. This closes the case where a server was started with a stray
`OECI_ALLOW_PGLITE=1` and no site URL: `next start` always sets
`NODE_ENV=production`, so that process was indistinguishable from a laptop. A
real preview always knows its own origin, so requiring it costs a genuine
preview nothing.

**What counts as a loopback origin.** `NEXT_PUBLIC_SITE_URL` is parsed with the
WHATWG `URL` parser and the hostname must be exactly one of `localhost`,
`127.0.0.1` or `[::1]`. The scheme must be `http` or `https`; the URL must not
carry credentials; and a malformed URL or an invalid/out-of-range port is
refused. Lookalike hosts (`localhost.attacker.example`, `127.0.0.1.nip.io`,
`127.0.0.11`) are different hostnames and never match.

`0.0.0.0` is **not** accepted. It is the unspecified address, not a loopback
address, and a URL naming it does not identify this machine. Note this is
distinct from the `-H 0.0.0.0` **bind** flag used to make the preview reachable
from outside the container: binding to all interfaces is fine, but the site URL
the app advertises must still name a real loopback host.

**The local preview therefore must name its origin**, for example:

```bash
NODE_ENV=production OECI_ALLOW_PGLITE=1 \
NEXT_PUBLIC_SITE_URL=http://localhost:4500 \
PGLITE_DATA_DIR=/tmp/oeci-db npx next start -p 4500 -H 0.0.0.0
```

Detection covers `VERCEL`, `VERCEL_URL`, `VERCEL_ENV`, `VERCEL_PROJECT_PRODUCTION_URL`, `NETLIFY`,
`AWS_LAMBDA_FUNCTION_NAME`, `AWS_EXECUTION_ENV`, `K_SERVICE`, `KUBERNETES_SERVICE_HOST`, `DYNO`,
`RENDER`, `FLY_APP_NAME`, `CF_PAGES`, `GOOGLE_CLOUD_PROJECT`, a non-loopback `NEXT_PUBLIC_SITE_URL`,
and `OECI_PUBLIC_PHOTOGRAPHS=1`. The check runs **before** the opt-in is consulted, and the
decision is exposed as `databasePolicy()` so it can be table-tested against every bypass.
The full decision table is asserted by `src/lib/governance.test.ts`, including the regression
case that opt-in without a site URL is refused.

A failed Postgres connection follows the same rule: it falls back to PGlite only where PGlite is
allowed, and otherwise throws a named error so the deployment fails visibly instead of quietly
serving a throwaway database.

### Managed PostgreSQL and the Supabase pooler

Supabase exposes three connection methods, distinguishable by host and port:

| Mode | Host / port | Backend connection held for |
| --- | --- | --- |
| Direct | `db.PROJECTREF.supabase.co:5432` | The client's session, no pooler |
| Shared session pooler | `...pooler.supabase.com:5432` | The client's session |
| Shared transaction pooler | `...pooler.supabase.com:6543` | One transaction only |

**The Vercel production runtime uses the shared transaction pooler on port 6543.** Vercel
functions are short-lived and can scale out into many separate instances. Session mode has a
client limit tied to the database-role pool size; production reached that limit of 15. Transaction
mode is Supabase's recommended shared-pooler mode for serverless functions.

The production environment uses `DB_POOLER_MODE=transaction`. The application keeps the existing
secret `DATABASE_URL` unchanged and changes only its port from 5432 to 6543 at runtime. The
setting is scoped to Vercel Production; leave it unset for local development, migration scripts,
backup/restore and other operator tools. Those tools should use a direct or session connection as
appropriate for their PostgreSQL-native operations.

Transaction pooling assigns one backend connection for the duration of each database transaction.
The application's `withTransaction()` reserves one `pg` client and runs `BEGIN`, all statements,
then `COMMIT` or `ROLLBACK` on that client, so the transaction remains atomic. The request path
does not depend on persistent session state or named prepared statements. Do not add session-level
features such as `LISTEN/NOTIFY`, persistent `SET` state or named prepared statements to that path
without revisiting the pooler mode.

The application keeps `PG_POOL_MAX=1` in Production, limiting each warm Vercel function instance
to one client connection. The direct endpoint is not used by the hosted runtime because each
serverless instance would otherwise open its own independent database connections.

### Database TLS and the Supabase CA

Certificate verification is on by default and **cannot be turned off on a deployment**:
`verifyDatabaseCertificate()` returns `true` whenever deployment evidence is present, and a
`DB_SSL_NO_VERIFY=true` request is logged as refused rather than honoured.

Supabase signs its database certificates with a private CA, so the operating system trust store
does not recognise them. Locally the usual fix is a file:

```bash
NODE_EXTRA_CA_CERTS=./prod-ca-2021.crt npm run db:migrate
```

That does not work on a serverless runtime. `NODE_EXTRA_CA_CERTS` points at a file that is not
deployed, and Node reads it once at process start — before platform environment variables are
necessarily in place. So the certificate is supplied as a value:

```bash
vercel env add DB_SSL_CA production < prod-ca-2021.crt
```

`DB_SSL_CA` accepts either a literal multiline PEM (what a dashboard editor produces) or a
single-line value with escaped `\n` sequences (what the command above produces). Both are
normalised to real newlines. A value that is set but contains no PEM certificate is a **hard
error**, deliberately: silently ignoring a malformed CA would resurface later as an unexplained
certificate failure, and the temptation then is to disable verification.

The CA is applied by `databaseTlsConfig()` in `src/lib/env.ts`, which both `createPgDriver()` and
`npm run db:preflight` call — so the preflight reports the TLS setup the application will actually
use, not a parallel copy of it. It only ever **adds** a trusted root:

| Setting | Value | Effect |
| --- | --- | --- |
| `rejectUnauthorized` | `true` (forced on deployments) | An untrusted or expired chain still fails |
| `ca` | the supplied PEM | The private CA is trusted **in addition to** the public roots |
| hostname verification | untouched | A certificate for the wrong host still fails |

There is no configuration, variable or code path in this repository that disables certificate
verification on a deployment.

### Security headers

Issued from `next.config.ts` on every response:

| Header | Value |
| --- | --- |
| `Content-Security-Policy` | from `src/middleware.ts`, per-request nonce |
| `X-Frame-Options` | `SAMEORIGIN` — agrees with `frame-ancestors 'self'` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(self), payment=()` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Resource-Policy` | `same-origin` |
| `Strict-Transport-Security` | `max-age=15552000` (180 days), **no** `includeSubDomains` — only when `NODE_ENV=production` **and** `OECI_PUBLIC_PHOTOGRAPHS=1` |

HSTS is gated so an http:// preview never pins a browser to a scheme it cannot serve.

**This gate is resolved at build time.** `next.config.ts` runs once during `next build`, so
`NODE_ENV=production` and `OECI_PUBLIC_PHOTOGRAPHS=1` must be present *then*, not only at startup.
Hosts set environment variables for the build automatically; a manual build must export them.
Verify with `curl -sI https://DOMAIN/ | grep -i strict-transport`.

**Why 180 days without `includeSubDomains`.** `includeSubDomains` forces every subdomain — mail,
cdn, staging, anything — to serve valid TLS for the life of the max-age, and a browser that has
seen it will not load an http subdomain no matter what the server later says. It cannot be
retracted early. TLS coverage for every subdomain of the church's domain is **not confirmed**, so
the first release ships the narrow, fully reversible policy. Widen it only when verified:

| Variable | Effect |
| --- | --- |
| `OECI_HSTS_MAX_AGE` | Overrides 15552000. Keep it modest until every subdomain is confirmed. |
| `OECI_HSTS_INCLUDE_SUBDOMAINS=1` | Adds `includeSubDomains`. Only after TLS covers every subdomain. |

`preload` is deliberately not implemented: it is a permanent submission to browser vendors and
must be a deliberate decision, not a deploy setting. A regression test asserts that no
two-year `includeSubDomains` pin and no `preload` directive is emitted by default.

### Crawling

`/sitemap.xml` and `/robots.txt` are generated from `siteUrl()`; no domain is hard-coded. The
sitemap is dynamic so it reflects what is published at request time, and it lists only public
pages — never `/portal`, `/admin`, `/leaderboard` or per-user academy routes. Those are also
blocked by `X-Robots-Tag: noindex` and by the sign-in redirect.

## Documentation to keep current

| Document | Audience |
| --- | --- |
| `docs/ADMIN-GUIDE.md` | Church administrators (non-technical) |
| `docs/ARCHITECTURE.md` | Developers and the church's technical steward |
| `docs/OPERATIONS.md` | Whoever holds hosting and database access |
| `docs/CONTENT-CHECKLIST.md` | The information still owed by the church |
