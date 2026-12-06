# Deployment checklist

A step-by-step guide for taking this site live. It assumes no prior deployment
experience. Every command is written to be pasted as-is; where a value must be
chosen by you, it is shown in `ANGLE_BRACKETS`.

> **Read this first.** The site is currently a *review build*. It runs on an
> embedded database, keeps its photographs behind a switch, and shows a
> "Preview only" bar. Going live means changing four things: the database, the
> site URL, the photograph switch, and the environment variables. Nothing else
> about the design or content changes.

Work through the sections in order. Do not skip ahead: each section assumes the
previous one succeeded.

---

## 0. What you will need

| Thing | Why | Where it comes from |
| --- | --- | --- |
| A domain name | The site's public address | Your registrar (e.g. Namecheap, GoDaddy) |
| A host | Runs the site | Vercel is the documented path |
| A managed Postgres database | Stores content and members | Supabase (see step 3) |
| The repository | The code to deploy | GitHub |
| About 45 minutes | | |

You do **not** need to prepare any passwords for ordinary content. The church's
content is already written into the code and migrations.

---

## 1. Domain configuration

1. Buy or confirm the domain. **Buy it in the church's name**, with an email
   address the church controls. A domain registered to a volunteer's personal
   account is the most common way churches lose their website.
2. Add the domain to your host (in Vercel: *Project → Settings → Domains → Add*).
3. At your registrar, create the DNS records the host shows you. Vercel will
   give you either:
   - an `A` record pointing to an IP address (for the bare domain), and
   - a `CNAME` record pointing to something like `cname.vercel-dns.com` (for `www`).
4. Wait for DNS to propagate. This can take minutes or up to a few hours.
5. **Confirm HTTPS works before going further.** Open `https://YOUR-DOMAIN` — you
   should get a padlock. If you get a certificate warning, stop and fix it: the
   next step pins HTTPS in visitors' browsers.

> **Why the order matters.** Section 6 turns on HSTS. If HTTPS is broken at that
> moment, visitors' browsers will refuse to load the site for 180 days and you
> cannot undo it by deploying a fix.

---

## 2. Environment variables

These are set in your host's dashboard (Vercel: *Settings → Environment
Variables*), **not** in a file in the repository. Never put real secrets in a
file that git tracks.

| Variable | Value | Notes |
| --- | --- | --- |
| `DATABASE_URL` | From step 3 | The full Postgres connection string |
| `DB_DRIVER` | `postgres` | Optional; inferred from `DATABASE_URL` |
| `NEXT_PUBLIC_SITE_URL` | `https://YOUR-DOMAIN` | **No trailing slash.** Used by sitemap, robots, canonical URLs |
| `OECI_PUBLIC_PHOTOGRAPHS` | `1` | Marks the build as the public site and opens the photograph gate |
| `IP_HASH_SALT` | A long random string | Salt for IP hashing in security logs |
| `NODE_ENV` | `production` | Your host normally sets this itself |

**Generate the salt** on your own machine:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Copy the output into `IP_HASH_SALT`. Do not reuse it anywhere else.

### Variables you must NOT set in production

| Variable | Why not |
| --- | --- |
| `OECI_PREVIEW_PHOTOGRAPHS` | Shows the internal review bar to the public |
| `OECI_PREVIEW_NOTES` | Surfaces unpublished draft notes |
| `OECI_ALLOW_PGLITE` | Refused on a deployment anyway — deployment evidence vetoes it, and in production mode it additionally requires a **loopback** `NEXT_PUBLIC_SITE_URL`. Do not set it, and do not rely on the guard as a substitute for setting `DATABASE_URL` |
| `DB_SSL_NO_VERIFY` | Certificate verification is mandatory in production and this value is ignored |
| `DEMO_PASSWORD` | Only for local development fixtures |
| `OECI_FRAME_ANCESTORS` | Leave unset. It exists so the hosted preview can embed the site |

---

## 3. Database setup (Supabase)

1. Create a Supabase account and a new project. Choose the region closest to
   Ghana — `eu-west` or `eu-central` will be far faster than `us-east`.
2. When Supabase finishes provisioning, open *Project Settings → Database*.
3. Copy the **connection string** under *Connection pooling → URI*. Supabase
   offers three strings, and they are not interchangeable:

   | Supabase calls it | Port | What it does | Use it? |
   | --- | --- | --- | --- |
   | Direct connection | `5432` on `db.PROJECTREF.supabase.co` | One session per client, no pooler in front | **No** — exhausts connections on a hosted runtime |
   | **Session pooler** | **`5432`** on `...pooler.supabase.com` | Pinholes a session to a backend connection for the client's lifetime | **Yes — use this one** |
   | Transaction pooler | `6543` on `...pooler.supabase.com` | Hands out a backend connection per *transaction*, then reclaims it | No |

   It looks like:

   ```
   postgresql://postgres.PROJECTREF:PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres
   ```

   **Choose the session pooler on port 5432.** This application opens explicit
   transactions — `BEGIN` … `COMMIT` / `ROLLBACK` in `withTransaction()` — and
   keeps each one on a single reserved client. The transaction pooler on `6543`
   reassigns the backend connection between statements, so a `BEGIN` and its
   `COMMIT` can land on **different** connections; the transaction is then not
   atomic and a rollback can silently do nothing. Session pooling keeps one
   backend for the client's lifetime, which is what this application's
   transaction handling requires.

   The `6543` string is fine for short stateless queries. It is the wrong choice
   here, and the symptom (intermittent "transaction already closed" errors, or a
   rollback that leaves rows behind) is easy to miss until it matters.
4. **Append `?sslmode=require`** if it is not already there. The site will refuse
   to run without TLS on a deployment.
5. Replace `PASSWORD` in the string with the database password. If you do not
   know it, reset it in Supabase first.
6. Put the finished string into `DATABASE_URL` in your host, and set
   `DB_DRIVER=postgres`.

> **Never** paste this string into a chat, an email, a commit, or a file in the
> repository.

---

## 4. Migrations (creating the tables)

The database starts empty. Migrations create the tables and load the church's
content.

Run these **from your own machine**, with the production `DATABASE_URL` exported
in that terminal only:

```bash
export DATABASE_URL="postgresql://...your pooled string..."
export DB_DRIVER=postgres

# 1. Check the connection before writing anything. This is read-only.
npm run db:preflight

# 2. Create the tables. Safe to re-run; each step runs once.
npm run db:migrate
```

`db:preflight` is **strictly read-only**. It confirms the connection works,
certificate verification is on, and which migrations are still pending. It never
writes. Run it any time you want to check the database without touching it.

Expected output ends with `READY — the configuration looks deployable.` and
`Nothing was written to the database.` If it prints `NOT READY`, fix the listed
problem before continuing.

After `db:migrate`, you should see each migration reported as `applied` and
finally `[db] migrations complete`.

> Do **not** run `npm run db:seed` against production. It is refused in
> production by design: it creates demonstration accounts with sample data.

---

## 5. The Head Pastor's owner account

The first administrator must be created explicitly. There is no default account
and no default password.

```bash
export DATABASE_URL="postgresql://...your pooled string..."
npm run owner:create
```

It asks for four things, in order:

1. **Full name** — the Head Pastor's name as it should appear.
2. **Church email address** — the account's sign-in identity.
3. **Password** — typed invisibly. It must not contain the person's name or the
   email prefix. There is no default; if you cannot see what you type, that is
   correct.
4. **Typing `CREATE`** — the final confirmation.

The password is never printed, logged or transmitted. Give it to the Head Pastor
through a channel you trust, and ask them to change it at first sign-in.

**This account cannot be demoted or deleted.** That is deliberate: it prevents a
mistaken click from locking the church out of its own platform. Transfer of
ownership is a separate, audited procedure.

If the command refuses, it says why. A refusal writes nothing.

---

## 6. Photographs

The ten photographs are in `public/images/people/` and are tracked in git, so
they deploy with the code. They are served only when
`OECI_PUBLIC_PHOTOGRAPHS=1` is set (step 2).

You do not need to upload anything. After the first deploy, confirm they appear
(step 8). If they do not, the switch is missing.

---

## 7. Security headers

These are configured in code and need no dashboard changes:

| Header | Behaviour |
| --- | --- |
| `Content-Security-Policy` | Set per request in `src/middleware.ts` |
| `X-Frame-Options` | `SAMEORIGIN` |
| `Strict-Transport-Security` | `max-age=15552000` (180 days), **no** `includeSubDomains` |

> **Build-time detail.** `next.config.ts` is evaluated once, when the site is
> **built**, not when it starts. HSTS therefore appears only if
> `OECI_PUBLIC_PHOTOGRAPHS=1` and `NODE_ENV=production` are present at **build**
> time. Every mainstream host (Vercel included) sets production environment
> variables for the build, so this is automatic — but if you build on your own
> machine and upload the output, set those two variables in the build shell as
> well, or the header will silently be missing. Verify with step 8.1.
| `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` | Set in `next.config.ts` |

**About HSTS.** It is deliberately conservative. `includeSubDomains` would force
every subdomain — mail, cdn, staging, anything — to serve valid HTTPS for six
months with no way to retract it. That is only safe once you have confirmed TLS
on *every* subdomain. When you have:

```bash
OECI_HSTS_INCLUDE_SUBDOMAINS=1
OECI_HSTS_MAX_AGE=31536000   # optional; 180 days is the default
```

Do not enable HSTS `preload`. It is a permanent, one-way submission to a browser
vendor list and should be a deliberate decision, not a deploy setting.

---

## 8. Post-deployment verification

Run each check. Every one should produce the stated result.

### 8.1 The site loads over HTTPS

```bash
curl -I https://YOUR-DOMAIN/
```

- `HTTP/2 200`
- a `strict-transport-security` header is present

### 8.2 Photographs are served

```bash
curl -o /dev/null -s -w "%{http_code}\n" https://YOUR-DOMAIN/images/people/head-pastor-portrait.webp
```

- `200`. A `404` means `OECI_PUBLIC_PHOTOGRAPHS` is not set.

In a browser, open the home page. The Head Pastor's portrait should appear and
nothing should say "Preview only".

### 8.3 Content is present

Open each in a browser and confirm it is not empty:

- `/sermons` — three messages with written summaries
- `/events` — three programmes: Pastor Appreciation (13 Dec), Christmas Day (25 Dec), 31st Night (31 Dec)
- `/legal/privacy` and `/legal/terms`

### 8.4 Nothing sensitive is public

```bash
for p in /portal /admin /account; do
  curl -o /dev/null -s -w "$p -> %{http_code}\n" https://YOUR-DOMAIN$p
done
```

- each should print `307` (a redirect to sign-in), **never** `200`.

```bash
curl -o /dev/null -s -w "%{http_code}\n" https://YOUR-DOMAIN/api/dev/session
```

- `404`.

### 8.5 Crawling is configured for the real domain

```bash
curl -s https://YOUR-DOMAIN/robots.txt
curl -s https://YOUR-DOMAIN/sitemap.xml | head -20
```

- `robots.txt` must show `Sitemap: https://YOUR-DOMAIN/sitemap.xml`
- the sitemap's `<loc>` entries must start with `https://YOUR-DOMAIN`
- if either says `localhost`, `NEXT_PUBLIC_SITE_URL` is wrong. Fix it and redeploy.

### 8.6 Frame protection is correct

```bash
curl -sI https://YOUR-DOMAIN/ | grep -i "frame-ancestors"
```

- must read `frame-ancestors 'self'` and mention **no** `e2b.app` or `arena.ai`.

### 8.7 Sign in works

Open `https://YOUR-DOMAIN/login` and sign in as the Head Pastor. If the password
is rejected, use the password-reset flow rather than creating a second owner. A
second `owner:create` is refused by design.

### 8.8 Check the host's logs

Open your host's log view and confirm there is no repeating
`Database not configured` or `Postgres connection failed` message. Either would
mean the environment variables are wrong.

---

## 9. After launch

| Task | When |
| --- | --- |
| Submit `https://YOUR-DOMAIN/sitemap.xml` to Google Search Console | Within a week |
| Confirm the church email on the domain is monitored | Before announcing the site |
| Have the privacy notice and terms reviewed by a legal adviser | Before announcing the site |
| Re-check `npm run db:preflight` after any database change | As needed |
| Widen HSTS once all subdomains serve HTTPS | Optional, later |

---

## 10. If something goes wrong

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Database not configured` on every page | `DATABASE_URL` missing | Set it in the host, redeploy |
| `Database unavailable: ... connection failed` | Wrong string, or database asleep | Re-run `npm run db:preflight` |
| `The database schema is missing or out of date` | Migrations not run | `npm run db:migrate` |
| Portraits are broken images | `OECI_PUBLIC_PHOTOGRAPHS` unset | Set it to `1`, redeploy |
| "Preview only" bar is visible | A preview variable is set | Remove `OECI_PREVIEW_*` and redeploy |
| Sitemap says `localhost` | `NEXT_PUBLIC_SITE_URL` unset | Set it to the real domain |
| `certificate` errors connecting to the database | CA verification failing | Do not disable it. Check the pooled connection string and that `sslmode=require` is present |
| Cannot sign in as owner | Password lost | Use the reset flow, not `owner:create` again |

---

## A note on the two databases

The project can store data in two ways, and it is worth knowing which you are
using:

- **PGlite** — a miniature database that lives in a folder on disk. It needs no
  setup, which is why development and the review preview use it. It cannot work
  on a real host: it allows only one writer, and the folder disappears when a
  server restarts.
- **PostgreSQL** — a real database server. This is what you create in Supabase in
  step 3, and it is the only one that may run in production.

You will meet PGlite in two places: local development (`npm run dev`, where it is
the intended default) and the local production preview (`next start` with
`OECI_ALLOW_PGLITE=1` **and** a loopback `NEXT_PUBLIC_SITE_URL`, e.g.
`http://localhost:4500`). In production mode both are required; either one alone is
refused. **Neither belongs on the live site.** The code refuses to
use PGlite whenever it can tell it is on a real deployment, and that refusal is
deliberate — a site running on PGlite would lose data the first time it restarted.

If you ever see an error mentioning PGlite or `DATABASE_URL` on the live site, it
means `DATABASE_URL` is missing or wrong. Go back to step 2.

---

## Things that are deliberately not automated

- **Nothing migrates on its own.** A deploy never changes schema. This is why a
  bad deploy cannot corrupt the database.
- **Nothing seeds on its own.** Demo data never reaches production.
- **The embedded database is refused in production.** A deploy with a missing
  `DATABASE_URL` fails visibly instead of quietly running on a throwaway database.
- **There is no default password anywhere.** Not in the code, not in the docs,
  not in a commit history you would need to scrub.
