# Operations, deployment and maintenance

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
3. Run migrations once: `npm run db:migrate`.
4. Create the Head Pastor's account and every other administrator **with real addresses** —
   do not ship the demo seed to production.
5. Set `NEXT_PUBLIC_SITE_URL` to the final domain.
6. `npm run build` then `npm start` (or the host's Next.js preset).
7. Point the domain at the deployment, confirm TLS, and check `/`, `/login`, `/admin`.
8. Schedule the backup job before announcing the site.

## Demo data

`npm run db:seed` creates demonstrable content and three demo accounts
(`pastor@`, `quiz@`, `ama@`, all `Overcomer#2026`). **Never run the seed against production.**
Production starts from migrations plus real administrator accounts.

## Backups

* Enable the provider's automated daily backups with point-in-time recovery if available.
* Take a manual encrypted dump before any schema migration and store it outside the server.
* Perform a restore drill into a scratch database once a quarter and record the result;
  an untested backup is not a backup.

## Migrations

Migrations live in `src/lib/db/schema.ts` and run automatically on boot
(`ensureMigrated`). They are additive and idempotent (`CREATE TABLE IF NOT EXISTS`,
`ADD COLUMN IF NOT EXISTS`). Add a new named step to `MIGRATIONS` for each change; never edit
an applied step.

## Health checks before every release

```bash
npm run typecheck     # TypeScript must be clean
npm test              # marking, scoring, period and password logic
npm run build         # production build must succeed
npm run smoke         # every public/member/admin route answers without a 5xx
```

`npm run smoke` needs a running server and a development database; it signs in using the
dev-only helper, so it must never be pointed at production.

## Known operational notes

* PGlite is a single-process embedded database. Only one process may open `data/pglite` at a
  time — do not run scripts against it while the dev server is running.
* After editing `next.config.ts` the first request may 500 once; retry before investigating.
* Deleting `.next` while a dev server is running breaks that server; stop it first.

## Documentation to keep current

| Document | Audience |
| --- | --- |
| `docs/ADMIN-GUIDE.md` | Church administrators (non-technical) |
| `docs/ARCHITECTURE.md` | Developers and the church's technical steward |
| `docs/OPERATIONS.md` | Whoever holds hosting and database access |
| `docs/CONTENT-CHECKLIST.md` | The information still owed by the church |
