# Incident containment: the client-role exposure on production

**Status: recommended, not performed.** Nothing in this document has been done to
production. No setting, grant, policy, schema or key was changed, and no SQL was run
against production beyond the read-only queries recorded in
`docs/reviews/production/database-audit.md`.

## 1. What is exposed

All **37 public relations** carry `anon=arwdDxtm` and `authenticated=arwdDxtm`, and
**no table has row level security**. Inside a read-only transaction, `SET LOCAL ROLE
anon` successfully read `profiles` (3 rows), `sessions` (13), `owner_recovery_codes`
(10), `contact_messages` (2) and `prayer_requests` (2).

That is the Supabase **Data API** (PostgREST) surface. It is reachable by anyone who
holds the project's `anon` key, from anywhere on the internet, with no session.


## 0. The order to do this in

This is the only sequence in this document; if any later section appears to disagree,
this list wins.

1. **Preserve pre-change evidence** — API gateway logs if they still exist, and
   `npm run security:exposure -- --out exposure-before.json`.
2. **Check external consumers** — repository, environment variables, Edge Functions,
   webhooks, cron, and a direct question to the office about spreadsheets and forms.
3. **Disable the Data API** if that check is clean (section 1c).
4. **Migrate any consumer** onto the publishable/secret keys.
5. **Retire the legacy `anon`/`service_role` keys** only once their dependencies are
   resolved (section 1b). Reversible until step 6.
6. **Consider rotating the JWT signing secret last**, with the consequences understood:
   it invalidates every legacy key and every GoTrue-issued JWT at once.
7. **Apply migration 014** as the permanent database fix, after a verified backup.

Steps 3 and 5 are containment; step 7 is the fix. None of them is a substitute for the
others, and none has been performed.

## 1a. Verified inventory (supabase and vercel connectors, 2026-12-03)

Read-only. No SQL was executed, no setting changed, no key value is reproduced here.

| API | Does this application use it? | Evidence |
|---|---|---|
| REST / PostgREST (`/rest/v1`) | **No** | no client library, no call, no `NEXT_PUBLIC_SUPABASE_*` or key variable in `src/`, `public/`, `config/`, `.env.example` or any client bundle; CSP `connect-src 'self'` forbids the browser |
| GraphQL (`pg_graphql`, `/graphql`) | **No** | no GraphQL client, no endpoint, no schema query anywhere in the repository |
| Auth / GoTrue (`/auth/v1`) | **No** | the app's sessions are its own cookies and `sessions` table; GoTrue is configured with `site_url: http://localhost:3000`, no SMTP host, no OAuth provider and an empty redirect allow-list, so nothing depends on it |
| Storage (`/storage/v1`) | **No** | media bytes are stored in `media_assets.bytes` (`bytea`) and served by the app; the CSP `media-src` host is a permissive leftover, not a dependency |
| Edge Functions | **None exist** | `list_edge_functions` returned an empty list |
| Vercel cron jobs | **None defined** | cron is enabled with `definitions: []` |
| Vercel webhooks | **None** | `list_webhooks` returned `[]` |
| Vercel environment variables (names only) | `DATABASE_URL`, `DB_SSL_CA`, `IP_HASH_SALT`, `PG_POOL_MAX`, `NEXT_PUBLIC_SITE_URL`, `OECI_PUBLIC_PHOTOGRAPHS`, `OECI_PREVIEW_PHOTOGRAPHS`, `DB_DRIVER` | **no** `SUPABASE_*`, `ANON_KEY`, `SERVICE_ROLE_KEY` or publishable/secret key variable exists in any environment |
| External consumers of the Data API | **None found** | no webhook, no cron, no Edge Function, no repository code, no environment variable points at `/rest/v1` |

Consequence: disabling the Data API breaks nothing this platform owns, and nothing
found elsewhere indicates a consumer. Two facts still stop me short of "no legitimate
consumer exists anywhere": a consumer outside this account (a form tool, a spreadsheet
add-on, a script on someone's laptop) would leave no trace here, and **the dashboard
logs are the only place that question can be answered**. The API gateway retention on
this project is plan-dependent and may already have rolled over; if it has, the correct
record is **"historical access unknown"**, not "no access".

**Auth audit logging is off on this project** (`audit_log_disable_postgres: true`), so
`auth.audit_log_entries` is not a usable evidence source. PostgREST request logs, the
API gateway log and `pg_stat_statements` remain.

## 1b. Key strategy — correction to the earlier recommendation

The first version of this document recommended rotating the JWT signing secret. That was
too blunt, and it is withdrawn. What the project actually has:

| Key | Type | Who may see it | What it can do |
|---|---|---|---|
| `anon` | legacy JWT | anyone; it is designed to be public | whatever the `anon` role is granted — which today is every table |
| `service_role` | legacy JWT | nobody outside the server | everything; it bypasses RLS by design |
| `sb_publishable_…` | publishable | anyone; it replaces `anon` | the same RLS-governed access, and it is a rotatable handle rather than a signed token |
| `sb_secret_…` | secret | nobody outside the server | everything; replaces `service_role` |

Both new-format keys already exist on this project (`type: publishable` and
`type: secret`), next to the two legacy ones. That changes the correct sequence:

1. **Do not rotate the JWT secret first.** Rotation invalidates both legacy keys, every
   JWT GoTrue has ever issued and any consumer you have not found — a single lever with
   an unbounded blast radius.
2. **Coexistence.** Publishable and secret keys already coexist with the legacy pair, so
   a consumer can move without a flag day. Nothing in this repository needs either.
3. **Confirm consumers.** The table above is the evidence: none in code, none in Vercel,
   none in Edge Functions, none in webhooks, none in cron. Ask the church office about
   any spreadsheet, form builder or automation before retiring anything.
4. **Retire the legacy keys** in the dashboard (Project Settings → API → JWT Keys →
   disable the legacy `anon` and `service_role` keys). This is reversible until you
   rotate; it removes the key that is worth stealing without invalidating GoTrue users.
5. **Rotate the JWT secret last**, only after the legacy keys have been disabled without
   incident for a while and a verified backup exists. Rotation is permanent.
6. **Never store the secret key anywhere.** If one has been pasted into a chat, a
   screenshot or a repository, recreate it and delete the old one — the secret key is
   not protected by RLS.

The permanent fix remains `014`: even the publishable key is harmless once no table is
granted to `anon` or `authenticated` and RLS is on everywhere.

## 1c. Exact dashboard steps for the Data API

1. *Project Settings → API → Data API settings*: record the current state first
   (screenshot the toggle and the exposed-schema list into the incident record).
2. Turn **Enable Data API** off. If the toggle is absent, set *Exposed schemas* to an
   empty schema instead (see Option B).
3. Verify from outside, with the **old** key and no session:
   `curl -o /dev/null -s -w '%{http_code}' "https://<project>.supabase.co/rest/v1/profiles?select=id&limit=1" -H "apikey: <old anon key>"`.
   Expected: `401`/`404`. A `200` means the API is still serving; stop and re-check.
4. Verify the site: `/`, `/login`, `/admin`, `/portal`, the contact form and the prayer
   form all use the app's own connection and must be unaffected. Media must still play.
5. Take the after-snapshot: `npm run security:exposure -- --out exposure-after.json`.
6. **Recovery:** turn the toggle back on (or restore `public` to the exposed list). The
   grants are untouched by this step, so the exposure returns with it — which is exactly
   why `014` is still required.

## 2. Does the application need the Data API? No — established, not assumed

| Check | Result |
|---|---|
| `@supabase/supabase-js`, `postgrest`, `gotrue` in `package.json` | **none** |
| `/rest/v1/` calls in `src/` | **none** |
| `NEXT_PUBLIC_SUPABASE_*`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` in any source file or tracked env file | **none** |
| How the app reaches the database | `pg` over TLS as the table-owning role (`DATABASE_URL`) |
| How the app authenticates people | its own session table, cookies and server actions — not GoTrue |
| Browser policy | CSP `connect-src 'self'` — the browser is **forbidden** from calling the Data API at all |
| Only Supabase host in the CSP | `media-src https://<project>.supabase.co` (Storage for audio/video, not PostgREST) |
| Anon key in the built client bundles (`.next/static`) | **absent** — no JWT-shaped string, no project ref, no `supabase` occurrence |
| Anon key in `src/`, `public/`, `config/`, `.env.example` | **absent** |
| JWT-shaped string anywhere in tracked files | **none** |

`src/lib/security/data-api-free.test.ts` now holds all of this as a standing test: if
somebody adds the client library, a `rest/v1` call, a `NEXT_PUBLIC_SUPABASE_*` variable,
a JWT in any file, or widens `connect-src` to include the project host, the suite fails.

**Conclusion:** the Data API is a surface the application never uses, and the anon key
is not published by this codebase. Disabling the API or restricting its schema cannot
break the website, the admin area, the member portal, the offline queue, media playback
or any integration in this repository.

## 3. Containment options, in the order they should be considered

Every option below is a **dashboard or SQL action for the owner**. Impact, risk and
recovery are stated exactly.

### Option A — disable the Data API (fastest, reversible, no SQL)

Supabase dashboard → *Project Settings → API → Data API* → turn the REST API off (or,
where the toggle is not present, *Exposed schemas* → remove `public`).

- **Impact on the app:** none. The app connects over the Postgres protocol, never
  PostgREST. `/rest/v1/*` starts returning an error for every caller.
- **Impact on Storage/Auth:** Storage (`/storage/v1`) and GoTrue (`/auth/v1`) are
  separate services and keep working. Media URLs in `media-src` are unaffected.
- **Risk:** an unknown external tool (a form, a Zapier step, a script) that someone
  built against the Data API would stop working. Nothing in this repository does that.
  Check for such tools before flipping the switch.
- **Recovery:** flip the toggle back. The grants are untouched, so the exposure returns
  with it — this is containment, not a fix.
- **Does it close the hole?** Yes, for the Data API route. It does not change the
  grants, so anything else that speaks PostgREST with a key (self-hosted tooling,
  another project) would still reach the data.

### Option B — restrict the exposed schema (no app impact, one SQL step)

Create an empty schema and expose only that, so PostgREST has no table to serve:

```sql
-- NOT RUN. For the owner, in the SQL editor.
CREATE SCHEMA IF NOT EXISTS api_empty;
-- then: Project Settings -> API -> Exposed schemas -> api_empty only
```

- **Impact:** identical to A, and it survives a Data API toggle being switched back on
  by accident.
- **Risk:** a dashboard step is required as well; the schema alone changes nothing until
  the exposed list is updated. Reverting means adding `public` back, which restores the
  exposure.
- **Recovery:** set the exposed schemas back to `public`, or drop `api_empty`.

### Option C — retire the legacy keys (SUPERSEDED — see section 1b; do not rotate the JWT secret first)

Dashboard → *Project Settings → API → JWT Settings → Generate new secret* (this
regenerates both keys).

- **Impact on the app:** none — it holds no such key. Every previously issued key stops
  working immediately.
- **Risk:** irreversible for the old keys, and anything legitimate that used them must be
  updated. It also signs out nothing in this app (sessions are its own).
- **Recovery:** none needed; new keys are issued. Old keys cannot be restored.
- **Why do it:** if the anon key has ever been in a screenshot, a ticket, a public
  repository or a browser bookmark, rotation is the only thing that makes those copies
  worthless. **Rotating the JWT secret also invalidates a leaked `service_role` key**,
  which RLS cannot contain — the service role bypasses it by design.

### Option D — apply `014_client_role_lockdown` (the permanent fix)

The corrected migration revokes application-owned tables, sequences and functions from
`anon`, `authenticated` and `PUBLIC`, withdraws the application `postgres` defaults so
new objects are born closed, and enables RLS on every `public` table. Hosted Supabase
reserves `supabase_admin`: the release gate blocks if that role owns any object in
`public`, rather than pretending its protected defaults can be changed. A fresh
rehearsal of the corrected branch is required before production release.

- **Impact on the app:** none. It connects as the owner.
- **Risk:** it is a schema change in production; it requires a verified backup first, and
  it must be applied with the other three migrations in one controlled run
  (`docs/runbooks/migration-release-010-014.md`).
- **Recovery:** restore the pre-release backup, or apply a forward fix migration. There
  are no down-migrations by design.
- **Important:** 014 closes the data. It does **not** un-leak a key. A and C are still
  worth doing.

### Option E — Network Restrictions / IP allow-list

Supabase's network restrictions are a paid add-on on most plans. Because it would be a
charge, it needs the owner's approval and is **not** recommended as the primary
containment. The repository's own backups connect from the owner's machine and would
need that IP allowed.

### Recommendation

1. **Now, in the dashboard, without waiting for a release:** **C** (rotate the JWT
   secret and both keys) and then **A** (disable the Data API) or **B** (expose an empty
   schema). These are reversible except for the rotation, which is the point.
2. **In the next release window, with a verified backup:** **D** — apply `010`, `012`,
   `013`, `014`. That is the fix that does not depend on a dashboard setting staying
   switched off.
3. Keep `service_role` out of every browser, script and repository. 014 does not protect
   anybody from it.

## 4. Evidence to collect, and what it can and cannot prove

**Nothing here supports a claim that no one accessed the data.** The honest position is
that the exposure existed from the moment those grants existed, and whether it was used
is a question for logs.

Collect, in this order:

1. **Supabase API gateway logs** — *Logs → API Gateway* (or *Reports → API*). Look for
   `/rest/v1/` requests with `200`, especially `GET /rest/v1/profiles`,
   `/owner_recovery_codes`, `/sessions`, `/contact_messages`, `/prayer_requests`.
   *Limit:* retention depends on the plan (Free is short — hours to a day). If the log
   has already rolled over, the answer is **unknown**, not "no access".
2. **PostgREST request logs** — the same events with the request id, status and user
   agent; user agent distinguishes a browser from a script.
3. **Database logs** — `log_statement` is usually off. If it was on, the `SET ROLE anon`
   statements are the ones to count.
4. **`pg_stat_statements`**, if enabled — call counts per statement since the last reset.
   A count above zero for `SELECT ... FROM profiles` is evidence of *some* access; it
   cannot say by whom.
5. **Key exposure history** — search: the repository and its history (done: no JWT in
   any tracked file), screenshots, chat threads, support tickets, browser bookmarks,
   any other tool's configuration. Record what was found and where, never the value.
6. **A snapshot that can be reproduced** — `npm run security:exposure` writes a JSON
   document with the grants, RLS flags, policies, roles, row counts (never row content)
   and a SHA-256 of its own body. Take one **now**, before any change, and one after:
   the pair is the evidence that the fix landed.

What the evidence can establish: whether requests were made, how many, from which
addresses, in which window, and whether the exposure was still present at a given time.
What it cannot establish: what a determined attacker saw if the logs have expired.

## 5. Containment checklist

Copy this into the incident record and date each line.

- [ ] Take the pre-change snapshot: `npm run security:exposure -- --out exposure-before.json` (read-only).
- [ ] Record whether API gateway logs still cover the window; if not, write **"historical access unknown"** in the record.
- [ ] Rotate the JWT secret and the anon/service_role keys in the dashboard.
- [ ] Disable the Data API, or expose only an empty schema.
- [ ] Confirm from outside: a request to `https://<project>.supabase.co/rest/v1/profiles`
      with the old key must now fail. Record the status code, not the key.
- [ ] Confirm the website still works: `/`, `/login`, `/admin`, `/portal`, and a form
      submission (contact and prayer request) — these use the app's own database
      connection.
- [ ] Confirm media still plays (Storage is a separate API).
- [ ] Take the post-change snapshot and store both with the incident record.
- [ ] Record which strings were searched for the key (repositories, tickets, screenshots)
      and the outcome, without ever writing the key.
- [ ] Schedule the release that applies `014`, with a verified backup, and record the
      date. Containment without 014 is a setting someone can switch back.

## 6. What must not be done

- Do not run `REVOKE` by hand on production: a partial revoke leaves an unknown schema
  state and no ledger entry. `014` is the reviewed, rehearsed version of that change.
- Do not delete rows or truncate tables to "reduce what was exposed": that destroys the
  evidence and the church's records.
- Do not put the `service_role` key anywhere new while containing this.
- Do not disable TLS or use the transaction pooler (6543) to make a tool connect.
- Do not claim the incident is closed by rotating a key alone: the grants are still
  there.
