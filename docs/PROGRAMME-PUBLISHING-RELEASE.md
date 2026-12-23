# Programme publishing — the focused release

**Status:** verified and ready to open as its own pull request. Not opened yet, and nothing is deployed.
**Base:** production baseline `c3660de` — the commit `main` and production
(`overcomers-embassy-church.vercel.app`) both stand on.
**Source:** `d7ab2fe01ac91c9a411fb9d17037ac36b910663f` on
`arena/db6a8615-overcomersembassychurchinterna` (the branch behind pull request #22).
**Frozen tree:** `release/programme-publishing.patch` on the review branch (not part of this change) —
the twenty-two files, verified below, ready for `git am`.

## Why a separate pull request

Pull request #22 carries three workstreams at once: the contact-inbox delivery work (MSG1–MSG10, with
its migration and its evidence pages), the backup rehearsal tooling and security notes, and the
programme publishing work. Only one of those is a public website improvement that visitors can feel.
Keeping the programme work behind the contact-inbox migration is exactly what the church asked not to
happen, so the programme change was cut back to the commit production is actually on, and proved there.

Nothing in pull request #22 was rewritten, force-pushed or merged to produce this. The branch still
stands at its own head.

## What the focused change contains

Twenty-two files. Every one of them is programme publishing or the proof of it.

| File | | Why it is here |
|---|---|---|
| `src/lib/programmes.ts` | new | The canonical read model: `mergeProgrammes`, `findProgramme`, `programmesOnDate`, `monthsWithProgrammes`, `programmePaths`, `nextProgramme`, `assistantProgrammeLines` |
| `src/lib/programmes.test.ts` | new | 13 unit tests for the visibility, dedup and ordering rules |
| `src/lib/confirmed-programmes.ts` | edit | Exports `todayInChurchTime()`; one word, no behaviour change |
| `src/components/site/programme-strip.tsx` | edit | Homepage spotlight reads the merged list, shows date, time and venue |
| `src/components/site/programme-calendar.tsx` | new | Monday-first month grid, days taken from `monthsWithProgrammes`/`programmesOnDate` |
| `src/app/(site)/events/page.tsx` | edit | List + calendar from the merged list; one card per programme |
| `src/app/(site)/events/[slug]/page.tsx` | edit | Metadata and page both resolve through `findProgramme`; unpublished, unverified or duplicate records `notFound()` |
| `src/app/sitemap.ts` | edit | Programme URLs from the merged list, so the sitemap cannot advertise a hidden page |
| `src/lib/admin/programmes.ts` | new | The admin write path (`saveProgrammeRecord`) extracted from `saveEvent`, unchanged SQL |
| `src/lib/actions/admin-extras.ts` | edit | `saveEvent` validates the form and delegates to `saveProgrammeRecord` |
| `src/lib/assistant/policy.ts` | edit | `buildSystemPrompt(list)` appends the programme briefing |
| `src/lib/assistant/knowledge.ts` | edit | Programme lines come from the merged list |
| `src/app/api/assistant/route.ts` | edit | Reads the merged list, falls back to the overlay if the database is unreachable |
| `src/lib/assistant/programmes-briefing.test.ts` | new | 5 tests: the briefing carries title, date, time, venue; never an unpublished record |
| `scripts/prove-programme-publishing.ts` | new | The 17-check data proof |
| `scripts/shoot-programmes.mjs` | new | The 18-check browser proof |
| `.github/workflows/programme-publishing.yml` | new | Runs both proofs on programme pull requests |
| `package.json` | edit | One script: `proof:programmes` |
| `.gitignore` | edit | Ignores the proof's throwaway database and screenshots |
| `docs/PROGRAMMES-PIPELINE.md` | new | How a programme travels from the admin form to every surface |
| `docs/PROGRAMME-DELIVERY-EVIDENCE.md` | new | The rendered evidence and the automated results |
| `docs/PROGRAMME-PUBLISHING-RELEASE.md` | new | This document |

Deliberately **not** in it: `src/lib/messages/**`, `src/app/admin/messages/**`,
`src/components/forms/contact-form.tsx`, `src/lib/actions/messages.ts`, `src/lib/actions/public.ts`,
`src/lib/db/schema.ts`, `scripts/backup-*.ps1`, `scripts/tests/backup-*.ps1`, `scripts/sql/**`,
`docs/runbooks/migration-010-stage6a.md`, `docs/security/contact-message-rls.md`, the theme-bootstrap
files, `src/middleware.ts`, and the tracker.

## Dependency analysis — why this can ship without the rest of #22

The question that decides whether separation is safe is whether the programme code needs anything that
only pull request #22 brings: a column, a migration, a component, a package.

| Dependency asked of the focused tree | Answer | Evidence |
|---|---|---|
| New database columns for publishing | **No** | The `events` table at `c3660de` already has `starts_at`, `ends_at`, `venue`, `is_published`, `content_status`, `requires_registration`, `capacity`, `created_by`. `git show c3660de:src/lib/db/schema.ts` |
| A migration | **No** | `src/lib/db/schema.ts` is untouched by the focused change; the only schema addition on #22 is the contact-message block, which the programmes never read |
| Shared UI components added on #22 | **No** | `src/components/ui/index.tsx` is identical at `c3660de` and at the branch head; `Badge`, `AwaitingConfirmation` and `EmptyState` all exist at the baseline |
| A new runtime package | **No** | `package.json` gains one npm script and no dependency; `puppeteer` is installed with `--no-save` inside CI, as the existing layout workflow already does |
| `src/lib/content.ts` (`getEvents`) | **Unchanged** | Not in the diff between `c3660de` and the branch head |
| The theme bootstrap / middleware work | **No** | The programme pages do not import either; the focused tree type-checks and builds without them |

Then the whole thing was built as a real tree on the baseline rather than argued about. A detached
worktree at `c3660de` received those twenty files and nothing else:

```
npx tsc --noEmit                     clean
npm test                             361/361 pass
npm run proof:programmes             17/17 checks pass, exit 0
DB_DRIVER=pglite PGLITE_DATA_DIR=… npm run build   succeeds
```

(361 rather than the 425 on the branch, because #22's own suites — messages, backup, RLS, theme — are
not in this tree. The programme suites all pass.)

## How to open it

The agent session that produced this work is restricted to its own branch, so it did not create or
push the release branch itself. The verified change is frozen as a patch; either route below produces
exactly the tree that was tested.

**Route A — the patch (byte-for-byte what was verified):**

```bash
git fetch origin
git switch --detach c3660de
git switch -c release/programme-publishing
git am --3way release/programme-publishing.patch   # from this branch, path adjusted
git push -u origin release/programme-publishing
gh pr create --base main --head release/programme-publishing \
  --title "Programme publishing, end to end: one read model, proven" \
  --body-file docs/PROGRAMME-PUBLISHING-RELEASE.md
```

**Route B — copy the same files from the branch:**

```bash
git fetch origin arena/db6a8615-overcomersembassychurchinterna
git switch --detach c3660de && git switch -c release/programme-publishing
git checkout origin/arena/db6a8615-overcomersembassychurchinterna -- \
  src/lib/programmes.ts src/lib/programmes.test.ts src/lib/confirmed-programmes.ts \
  src/components/site/programme-strip.tsx src/components/site/programme-calendar.tsx \
  "src/app/(site)/events" src/app/sitemap.ts src/lib/admin/programmes.ts \
  src/lib/actions/admin-extras.ts src/lib/assistant src/app/api/assistant \
  scripts/prove-programme-publishing.ts scripts/shoot-programmes.mjs \
  .github/workflows/programme-publishing.yml docs/PROGRAMMES-PIPELINE.md \
  docs/PROGRAMME-DELIVERY-EVIDENCE.md docs/PROGRAMME-PUBLISHING-RELEASE.md \
  package.json .gitignore
npm ci && npx tsc --noEmit && npm test && npm run proof:programmes
```

Note on route B: `package.json` and `.gitignore` are taken whole from the branch on purpose. Their
only differences from `c3660de` are the `proof:programmes` script and the two ignore lines — verified
with `git diff c3660de HEAD -- package.json .gitignore`.

## Production release steps

No migration, no data change, no environment variable. The programme the church has already confirmed
in code (`CONFIRMED_PROGRAMMES`) is untouched and keeps rendering if the database is unreachable.

1. Open the focused pull request; wait for **Programme publishing proof** (both jobs), **Mobile layout
   check**, **Windows regression tests** and **PowerShell 5.1** to pass.
2. Get the release approved. This document is the record that separation from #22 is safe; the
   approvals for migration 010, the contact inbox and the backup rehearsal are separate and not
   granted by it.
3. Merge the focused pull request into `main`. Vercel builds `main` and promotes it to
   `overcomers-embassy-church.vercel.app` — that is the deploy, and it needs the owner's approval
   because it is production.
4. After the deploy, confirm on production:
   - `/events` lists the same programmes as before, each once (the church's confirmed overlay is the
     whole list on production today);
   - `/events#calendar` marks the same days;
   - a programme page renders, e.g. `/events/christmas-day-programme-2026-12-25`;
   - `/sitemap.xml` lists those programme URLs.
5. Publish one real programme in `/admin/events` **only with the church's approval and its exact
   wording**, then check `/`, `/events`, the calendar and the programme page. That is the acceptance
   test the church itself signs off.
6. Roll back by reverting the merge commit if anything disagrees. No database state is involved, so a
   revert is complete; the published `events` rows are untouched either way.

## Known dependencies and defects

| Item | State |
|---|---|
| Assistant answering visitors | **Blocked on a provider key.** The briefing the model would receive is proven; the model is not configured, so the assistant reports itself unavailable. It must not be described as answering programme questions until the key is set. |
| Production data | **Untouched.** No record was created, published or removed in production by this work. The proof only writes to a throwaway PGlite directory and deletes what it wrote. |
| Migration 010 | **Not in this release and still NO-GO** (`docs/runbooks/migration-010-stage6a.md`). No privilege changes: `getEvents()` reads the same `events` columns at `c3660de` as it does here (`WHERE is_published = true`, ordered by `starts_at`), so the release asks the database for nothing it is not already answering. |
| Real programme wording | **Church approval needed.** Nothing was invented. The synthetic programme exists only in test databases. |
