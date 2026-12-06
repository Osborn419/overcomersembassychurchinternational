# Final readiness report — 2026-12-06

Scope: the five corrections requested before closing this stage. Everything here was run
locally against isolated databases. **Nothing was committed, pushed, merged or deployed.**
`HEAD` is still `64cf544`.

---

## 1. Sunday time — `07:20` → `08:20`

**`src/lib/db/seed.ts` was already correct.** It has seeded `08:20–10:30` and
`19:20–21:00` before this pass; the file is byte-identical in both working trees. I did not
"fix" it, because changing a correct value would have been the error. Verified by reading the
statement and by seeding a brand-new database (section 5).

The `07:20` that was genuinely live came from two places, both now corrected:

| Where | Was | Now |
| --- | --- | --- |
| `scripts/publish-supplied-content.ts` | `07:20` hard-coded on three programmes | `08:20` via named `SUNDAY_START` / `SUNDAY_END` constants |
| Preview database rows (13 Dec, 25 Dec) | `starts_at` = `07:20Z` | `08:20Z` |

**Documentation.** No current doc stated the right time, and `README.md` still claimed service
times had *not* been supplied — untrue since they were confirmed. Both fixed:

- `README.md` — new **Confirmed church facts** table (08:20, 19:20, venue, all programmes);
  the "unverified information" section now lists only what is genuinely still outstanding.
- `docs/OPERATIONS.md` — new **Confirmed church facts (must stay in sync)** section naming the
  three files that carry these values.
- The four historical docs that still say `07:20` (`PRE-IMPLEMENTATION-REVIEW`,
  `REPOSITORY-COMPARISON-REPORT`, `CORRECTION-PLAN`, `CORRECTION-REPORT`) now carry an explicit
  dated correction banner at the top, saying the time is wrong and where the right one lives.
  They are kept for their history rather than rewritten.

`grep -rn '07:20' src/ scripts/` now returns **nothing**.

## 2. Withdrawn 6 December programme removed from publishing

`scripts/publish-supplied-content.ts` no longer contains the 6 December event in `EVENTS`. It
now appears only in a deliberate `DELETE_RETIRED` list, which runs **before** the inserts and
deletes the row if it exists. So the script cannot publish it, and a re-run cannot resurrect it.

Verification on a fresh database, run twice:

```
=== RETIRED PROGRAMMES ===
  absent   pastor-appreciation-sunday-2026-12-06 (already gone)
=== VERIFY ===
  withdrawn rows remaining : 0 (must be 0)
  published events : 3
```

## 3. 31st Night Service — venue confirmed, time and programme left blank

| Field | Value | Basis |
| --- | --- | --- |
| date | 2026-12-31 | confirmed |
| `venue` | `JWPW+398, Sakumono, Greater Accra Region, Ghana` | confirmed |
| `starts_at` / `ends_at` | `NULL` | **not confirmed — deliberately empty** |
| `description` (programme) | `NULL` | **not confirmed — deliberately empty** |

The page renders "Further details to be announced." rather than inheriting the morning service
hours, which would have been an invention. The publish script re-asserts `starts_at = NULL` on
every run, so a later edit cannot silently introduce a guessed time.

The 13 December programme also gained its confirmed venue (it was `NULL`), and every published
programme now carries one — the publish script verifies this and reports
`published programmes without a venue : (none)`.

## 4. How the two photograph flags work

Two independent environment variables gate the supplied photographs.

```
PREVIEW_PHOTOGRAPHS = OECI_PREVIEW_PHOTOGRAPHS === "1"
PUBLIC_RELEASE      = OECI_PUBLIC_PHOTOGRAPHS  === "1"

portraitsVisible()      = PREVIEW || PUBLIC          → may the photo render?
portraitsArePreviewOnly() = PREVIEW && !PUBLIC       → is the review bar shown?
middleware              = PREVIEW || PUBLIC          → may the file be served at all?
```

Neither is read from a committed file. Both default to **off**, so the repository's default
state is "nothing is publishable". The complete truth table, produced by running the real
logic:

| `OECI_PREVIEW_PHOTOGRAPHS` | `OECI_PUBLIC_PHOTOGRAPHS` | Photographs render | Review bar | Images served |
| --- | --- | --- | --- | --- |
| unset | unset | no | no | **no (404)** |
| `1` | unset | yes | **yes** | yes |
| unset | `1` | yes | no | yes |
| `1` | `1` | yes | no | yes |

There is a second, independent guard: `src/middleware.ts` refuses `/images/people/*` and the
optimiser route for it with **404** unless one of the two flags is set. A deployment that
forgot the flag cannot serve those files even if the path is guessed, and a 404 rather than
403 avoids disclosing that the files exist.

### What must happen for these photographs to appear publicly

1. **Your written approval** that they may appear on the public site. (The church has already
   confirmed it holds permission to publish; this is the separate decision to release.)
2. Set `OECI_PUBLIC_PHOTOGRAPHS=1` in the production environment only.
3. Do **not** set `OECI_PREVIEW_PHOTOGRAPHS` in production at all.

That is the whole change — no code edit. I have **not** done step 2, changed any deployment
setting, or enabled public release.

## 5. Fresh-database verification

Not tests against the preview database. A brand-new empty directory was migrated from scratch,
seeded through the normal `npm run db:migrate` / `npm run db:seed` path, then the publish script
was run twice against it.

The seed refuses to run without `DEMO_PASSWORD` in a git-ignored file, by design. Rather than
write a credential to disk or invent one, a throwaway value was passed inline for that one
command (never written, never committed). No photo flag was set for this run.

| Check | Result |
| --- | --- |
| Sunday service | **08:20 – 10:30** `Africa/Accra`, verified, published |
| Wednesday service | **19:20 – 21:00** `Africa/Accra`, verified, published |
| No `07:20` in `service_times` | pass |
| Headquarters branch | Sakumono, Greater Accra Region, Ghana; `JWPW+398, Sakumono`; verified, published |
| Withdrawn 6 Dec programme | **absent** from a fresh database |
| Events on seed | all unpublished (awaiting church release) |
| Publish script (run 1) | 3 sermons published, 3 programmes inserted, withdrawn rows `0`, no programme without a venue |
| Publish script (run 2) | idempotent — updates only; withdrawn rows still `0` |
| Final programmes | 13 Dec `08:20–10:30` + venue · 25 Dec `08:20–10:30` + venue · 31 Dec date + venue only |
| Rows matching `2026-12-06` | **0** |

`RESULT: PASS — fresh database reproduces every confirmed fact.`

Separate note: the stock seed creates **no events** (its event step is a no-op by design), and
the **31 December programme does not exist after a bare seed** — it is created by the publish
script or by an admin. This is not a defect, but it is the one fact a bare seed does not
reproduce, so it is stated plainly rather than glossed over.

## 6. Permission wording reconciled (2026-12-06, second pass)

`.gitignore`, `docs/ASSETS.md` and several older records said written permission was
"not on file". That was **wrong** and contradicted the readiness report. The two facts are
now stated separately everywhere:

| | Status |
| --- | --- |
| **Permission to publish** | **Confirmed.** The church has authorised publication of every photograph it supplied. Nothing is owed by the church or by any photographer. |
| **Approval to release publicly** | **Not given.** A separate decision. It is the only thing the environment gate is waiting for. |

Corrected surfaces:

| File | Was | Now |
| --- | --- | --- |
| `.gitignore` | "written publication permission is not on file" | permission confirmed; exclusion is about unapproved public release |
| `docs/ASSETS.md` | intro + portraits section said permission was outstanding and asked the church to obtain it | two-row status table; portraits say "permission confirmed, release not"; "How to add" no longer asks for a photographer's permission |
| `docs/visual-audit/README.md` | "written publication permission has never been captured" (unbannered) | dated correction banner; historical wording preserved |
| 4 superseded plans | banner said permission resolved but body still asserted it was outstanding | banner now lists it as the third wrong statement and says where it leaks back in |
| `src/lib/portraits.ts` | "once permission is on file" (×2) | permission settled; gate waits on release approval |
| `src/middleware.ts` | "Publication permission is not on file" | "permission confirmed, public release not approved" |
| `src/lib/gallery.ts` | `consent-outstanding` described missing consent | described as a withheld release, not missing consent |
| `src/components/site/preview-notice.tsx` | "published with the church's written permission. Not for public publication." | "shown under the church's confirmed permission. Public release not yet approved." |
| `src/app/(site)/page.tsx` | "published with its written permission" | "which holds and has confirmed the right to publish it" |

`docs/ASSETS.md` also had a stale "Credit the photographer" instruction contradicting the
confirmed no-attribution decision. Replaced with an **Attribution** section stating that no
photographer is named by the church's instruction, and that watermarks remain untouched.

## 7. Frozen mockups visibly marked

`docs/preview/*.html` carried only an HTML comment, which is invisible in a browser. They now
carry on-screen markers:

- **Every** mockup with a header (7 files) gets a red `SUPERSEDED` bar above the site header,
  in normal flow so it cannot scroll away or overlap.
- `home.html`, `services.html`, `mobile.html` — the three that show the old Sunday time — get a
  struck-through `7:20 AM – 10:30 AM` with a `SUPERSEDED — NOW 8:20` badge, plus an explanatory
  note. `services.html` also had a second stale value in its 24-hour "At a glance" table
  (`07:20 – 10:30`), which is marked too.
- `index.html` (the hub) gets a banner box naming the superseded pages and the correct time.
- `photos.html` asserted that studio permission was still outstanding — struck
  through and corrected in place, consistent with section 6.

**Nothing was deleted.** Every historical value remains legible as a struck-through record, which
is the point: the archive still shows what was actually reviewed, while no reader can mistake it
for current. Verified by rendering all seven files in a headless browser.

## 8. Production-database protection (replaces a name check)

The old guard was one line: `if (/prod/i.test(dir)) throw`. It was wrong both ways — it refused
harmless paths (`/home/prodriguez/…`, `/srv/apps/product-tools/db`) and passed any real cluster at
a path without those letters, e.g. a production cluster at `/mnt/pgdata`.

The protection now rests on three independent facts:

1. **No network driver exists in the script.** It imports `@electric-sql/pglite` and `node:fs`
   only — no `pg`, no `DATABASE_URL` read, no connection-string form. PGlite takes a *directory*,
   so there is no host or password a wrong variable could redirect. A hosted Postgres is
   unreachable from this file by construction.
2. **`assertSafePgliteTarget()`** (`src/lib/db/pglite-target.ts`) refuses: empty values,
   URLs/connection strings, `memory://`/`idb://`, any whole `prod`/`production`/`prd`/`live`
   segment, a missing directory (PGlite would create an empty DB and "succeed"), a non-cluster
   directory, **a live Postgres server holding the directory**, and any run with `DATABASE_URL` or
   `POSTGRES_URL` set. Whole-segment matching means `product-tools` and `prodriguez` pass.
3. **`assertEmbeddedSession()`** runs `SELECT inet_server_addr() IS NULL` before the first write.
   A session that answered over a network is refused.

**The decisive check is the live-server one.** A PGlite directory and a real cluster are both
Postgres file trees; a name cannot distinguish them. A real cluster's `postmaster.pid` first line
is a live PID, while PGlite writes a negative placeholder (`-42`). The guard reads that file and
signal-0-probes the PID.

Verified: 66/66 tests (20 new, covering refusal *and* non-refusal), plus live runs — a real PGlite
directory passes, `/tmp` and a missing path refuse, `/srv/prod/pgdata` refuses, `/home/prodriguez/…`
passes, `DATABASE_URL` set refuses before touching anything, and no directory is created on a
refusal. Documented in `docs/OPERATIONS.md`.

## Regression gate

| Check | Result |
| --- | --- |
| Test suite | **66 pass, 0 fail** (was 46; +20 guard tests) |
| Typecheck | clean |
| Retired credential | PASSED |
| Horizontal overflow | 60/60 |
| WCAG AA, both themes | PASS (incl. the reworded preview bar) |
| Photograph placements | 17, 0 broken, 10 distinct files |
| Live routes 13 / 25 Dec, 31st Night | 200 / 200 / 200 |
| Withdrawn 6 Dec page | 404 |
| Stale `7:20 AM` on all 19 public routes | 0 |
| Preview bar seam (`--preview-bar-h`) | 0px gap at 1440 and 390 |
| Guard: real PGlite dir accepted | PASS |
| Guard: `DATABASE_URL` set refused | PASS, before any write |
| Guard: production segment refused | PASS |
| Guard: missing dir refused, nothing created | PASS |

Preview database backed up before the correction at
`/tmp/oeci-final-db-backup-before-programme-fix`.

---

## Publication is authorised — what that changed

The church has authorised publication of the content and photographs it supplied. There is **no
church-review, approval or consent step left in the release path**. This pass removed the ones
that existed:

| Removed | Was | Now |
| --- | --- | --- |
| Sermon `is_published` | `false`, "must not be published until an authorised reviewer approves it" | `true`; the three summaries are stored and rendered verbatim |
| Stored provenance line | "AI-generated summary — pending church review" | "AI-generated summary of the service" |
| Sermon list badge | "Not yet approved" | no badge; published notes read "Message notes" |
| Sermon detail badge | "Awaiting church review" | no badge (a "Draft" marker exists only for an unpublished row) |
| Sermon list section | hidden unless a preview flag was set | shown to everyone |
| Programmes in `events` | `is_published = false` drafts duplicating the overlay | published; one card per programme |
| `AwaitingConfirmation` badge | "Awaiting confirmation" | "Not supplied yet" |
| `AwaitingConfirmation` footnote | "No information is displayed until the church confirms it" | "Nothing is invented to fill this space" |
| Footer | "Content marked Awaiting confirmation is withheld until the church supplies it" | states what is published and that gaps are unsupplied, not unapproved |
| Academy notice | "Awaiting review … not reviewed or approved as official church teaching" | "Sample curriculum" — a statement of origin, not an approval request |
| Preview bar | "Public release not yet approved" | "not the public site. Photographs and content published with the church's permission." |
| ~15 page strings | "once the church confirms", "published only after approval by the church", "awaiting verified church coordinates" | "not supplied yet" phrasing throughout |

**What was deliberately NOT removed**, because it is provenance rather than approval:

- "AI-generated summary … not a transcript" — the church supplied summaries, not transcripts.
- "the speaker is not identified in the source material" — `preacher` stays NULL rather than guessed.
- "Media: none supplied" / `media_status = 'awaiting_asset'` — no recording exists to publish.
- "Sample curriculum" on `/academy` — those six lessons were written for this build.
- Recognition and publication workflows inside the admin (Head Pastor approval of rankings) —
  governance of the church's own members, unrelated to content permission.

## Genuinely awaiting your approval

1. **Deployment** — domain, database, hosting and TLS, per `docs/OPERATIONS.md`. Not started.
2. **Setting `OECI_PUBLIC_PHOTOGRAPHS=1` in the production environment.** This is now purely an
   operational step: it marks the production build as the public site so the edge gate serves
   `/images/people/*`. It is **not** a permission decision and no church approval is involved.
3. **Whether the historical documents that still carry old wording should be rewritten** rather
   than kept with a correction banner. I preserved them with visible corrections; say the word if
   you would rather they were corrected in place.

**Still not supplied by the church** (absent, not awaiting approval): the Head Pastor's written
biography, the church's own statement of faith, the official list of ministries, social and media
accounts, a contact phone number and giving channels. Those sections stay empty rather than being
filled with invented content.

Design is unchanged, and everything remains local and uncommitted at `HEAD 64cf544`.
