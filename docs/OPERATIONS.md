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
point-in-time recovery.** Nothing in these documents may assume otherwise: there is no daily
snapshot to fall back on and no "restore to yesterday" button. The manual procedure below *is* the
backup.

Run it before every migration that touches production (010 included), weekly while the contact inbox
is receiving messages, and before any deliberate irreversible change.

Never describe the result as a full-project backup. It exports the **application schema only**.

### What is exported

One `pg_dump` of the database, restricted to schema `public`:

| Included | Detail |
| --- | --- |
| Tables and rows | all 37 tables today (41 after 010), every row, including `contact_messages`, `profiles`, `sessions`, `prayer_requests` and the `media_assets` metadata |
| Sequences | current values, so new ids do not collide after a restore |
| Indexes, constraints, triggers | those defined in `public` |
| Functions | any function defined in `public` |
| Ownership and ACLs | deliberately **not** included (`--no-owner --no-privileges`); the restore target assigns them |

### What is not exported

| Excluded | Why it matters |
| --- | --- |
| Supabase-managed schemas: `auth`, `storage`, `realtime`, `graphql`, `graphql_public`, `extensions`, `vault`, `supabase_functions`, `supabase_migrations`, `net`, `cron` | the application does not use Supabase Auth — sessions are its own `sessions` table — so `auth` holds nothing the application reads. If that ever changes, this list changes with it |
| Storage bucket objects | `media_assets` and `media_links` store paths and URLs, not bytes. A restored database will point at files that were never exported. Download the bucket separately if uploaded media must survive |
| Project configuration | API keys, Auth providers, Edge functions, custom domains, pooler settings, database roles and role memberships |
| The extensions themselves | `gen_random_uuid()` comes from core/`pgcrypto`; the extension must exist on the restore target before the dump is replayed |
| Everything outside the database | Vercel project settings and environment variables, DNS, the email provider |

### Encryption, with no plaintext dump on disk

`pg_dump` writes to a pipe and `gpg` writes only ciphertext, so no `.dump` file ever exists:

```bash
# 1. passphrase, read without echo. It is never an argument and never reaches the
#    shell history. Keep it in the church's password manager: if it is lost the
#    backup is unrecoverable, by design.
read -rs BACKUP_PASSPHRASE
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="oeci-public-$STAMP.dump.gpg"

# 2. dump | encrypt, one pipe
pg_dump --format=custom --no-owner --no-privileges \
        --schema=public --dbname="$DATABASE_URL" |
  gpg --batch --yes --symmetric --cipher-algo AES256 --s2k-digest-algo SHA512 \
      --passphrase-fd 3 --output "$OUT" 3< <(printf %s "$BACKUP_PASSPHRASE")

unset BACKUP_PASSPHRASE

# 3. integrity record for the ciphertext
sha256sum "$OUT" > "$OUT.sha256"
```

Use a PostgreSQL **17** `pg_dump` against the Supabase database, or run the same commands in a
`postgres:17` container with the output directory mounted. A newer client dumping an older server is
fine; the reverse is not.

Copy `$OUT` and `$OUT.sha256` to two places — the church's OneDrive folder and a second, independent
medium — and confirm both copies exist before removing anything locally.

### Verifying the archive

1. `sha256sum -c "$OUT.sha256"` — the file is the one that was written.
2. `gpg --list-packets "$OUT"` — needs no passphrase; proves the file is a well-formed OpenPGP
   message and names the cipher. It does **not** prove the passphrase works.
3. The restore drill below — the only check that proves the backup can be restored at all.

### The restore drill (quarterly, and before every migration)

```bash
# a scratch server, never production
docker run -d --name oeci-drill -e POSTGRES_PASSWORD=drill -p 55432:5432 postgres:17
docker exec oeci-drill createdb -U postgres -T template0 drill

# decrypt into a pipe: pg_restore reads the archive from stdin, so no plaintext
# dump is written to disk during the drill either
gpg --decrypt --passphrase-fd 3 "$OUT" 3< <(printf %s "$BACKUP_PASSPHRASE") |
  docker exec -i oeci-drill pg_restore -U postgres -d drill \
      --no-owner --no-privileges --exit-on-error
```

Then prove the contents, not just the exit code:

```sql
SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY relname;
SELECT count(*) FROM contact_messages;
SELECT count(*) FROM profiles;
SELECT count(*) FROM prayer_requests;
```

Compare against the same read-only counts on production and record the numbers and the date in the
operations log. A drill that "restored" but cannot show the contact messages is a failed drill.

Finally: `docker rm -f oeci-drill`.

### What this procedure cannot promise

* **Recovery point.** Data written since the last export is gone. Weekly exports mean up to seven
  days; a migration-only schedule would mean up to three months, which is not acceptable for a live
  inbox.
* **Recovery time.** Roughly one to two hours: provision, restore, verify, repoint `DATABASE_URL`,
  redeploy.
* **Anything outside `public`.** See the exclusion table.
* **One encrypted file on one disk is not a backup.** The second copy is part of the procedure.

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
2. The series currently runs `002`…`010`. `011` is the next free number.
   `010_message_delivery` is the Phase 1b contact-message step — see below.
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
invoked directly by `scripts/build-icons.mjs` and `scripts/build-portraits.mjs`,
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

Supabase exposes three connection strings, distinguishable by host and port:

| Mode | Host / port | Backend connection held for |
| --- | --- | --- |
| Direct | `db.PROJECTREF.supabase.co:5432` | The client's session, no pooler |
| Session pooler | `...pooler.supabase.com:5432` | The client's session — **use this** |
| Transaction pooler | `...pooler.supabase.com:6543` | One transaction only |

**This application requires the session pooler on 5432.** `withTransaction()` reserves a
single client and issues `BEGIN`, the statements, then `COMMIT`/`ROLLBACK` on it. Under
transaction pooling the backend connection is reassigned between statements, so the
`BEGIN` and its `COMMIT` can execute on different backends: the unit is no longer atomic
and a `ROLLBACK` may silently leave writes in place. Session pooling keeps one backend for
the client's lifetime, which is what the transaction handling depends on.

The direct string is unsuitable for a hosted runtime because each instance opens several
connections without a pooler to multiplex them.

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
