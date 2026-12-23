# Programme confirmation — the second commit

**Status:** built, proven against a real database and in a browser in CI (run `51335710703`: 23/23
data checks, 41/41 browser checks), and ready to open as its own pull request against `main`.
Nothing is deployed, and no production record was touched.
**On top of:** `main` at `d6c8c00` — the squash merge of pull request #23, whose tree is identical to
`f03172fd402ef9e994649feef03dc60b2b410278`. This change does not rewrite, replace or amend anything
that is already on `main`; the patch applies to `d6c8c00` and to `f03172f` alike.
**Needs:** migration `011_programme_confirmation`, applied **before** the code goes live. This is the
one thing this commit asks of the database, and it is additive.

## What the church asked for

> All administrator programme submissions except the Super Admin's own must require Super Admin
> confirmation before public publication. Pending programmes must be invisible publicly. A change to
> an already published programme needs review, not a silent edit.

So there are two ways to publish, and one of them is a queue:

```
Events Administrator                        Super Admin
──────────────────                          ───────────
create / edit the programme                 create / edit the programme
banner, photographs, video                  banner, photographs, video
       │                                            │
       ├── submit ──► pending ──► /admin/approvals ──┤── approve ──► public (once, on every surface)
       │                │                           └── reject (reason kept) ──► private, author told
       └── save draft   └── invisible: list, calendar, homepage, detail, sitemap, assistant
```

## The rules, and where they are enforced

| Rule | Where it lives | What a direct request gets |
|---|---|---|
| Only the Super Admin may publish | `saveProgrammeRecord` (`src/lib/admin/programmes.ts`) checks `events.approve` **and** refuses — it does not quietly downgrade | `403 {"message": "Only the Super Admin can publish a programme. Submit it for confirmation instead."}`; the record stays pending |
| Only the Super Admin may approve or reject | `approveProgramme` / `rejectProgramme` (`src/lib/admin/approvals.ts`) | `403 {"message": "You do not have permission to perform this action."}`; the state does not change |
| A waiting programme is invisible | `programmeFromEvent` (`src/lib/programmes.ts`) requires `approval_status = 'approved'` | Not found, not listed, not in the sitemap, not in the assistant's briefing |
| A published programme is reviewed before it changes | Saving an approved programme as anyone but the approver sets `approval_status = 'pending'` and `is_published = false` in one statement | The programme comes down and waits; the Super Admin's approval puts the **same** record back (same slug, no duplicate) |
| Media is its own permission | `authoriseMediaActor()` (`src/lib/media/guard.ts`) gates upload, chunk, complete, abort and delete; `saveEvent` gates the form | `401` with no session, `403 {"message": "You do not have permission to manage programme media."}` without `event.media.manage` |

The three layers are independent on purpose: the form shows the right control, the write path refuses
the wrong caller, and the read model would hide the record even if the first two were both bypassed.

### Who holds what

| Role | `events.manage` | `event.media.manage` | `events.approve` (sensitive) |
|---|---|---|---|
| Super Admin | yes | yes (needs MFA) | **yes** |
| Events Administrator | yes | yes | no |
| Media Administrator | yes (to reach the editor the media lives in) | yes | no |
| Everyone else | no | no | no |

This reverses the earlier "Super Admin only" media rule: the Events and Media Administrators now
prepare media themselves, and the approver reviews it.

## Migration 011 — additive, and numbered 011 for a reason

```sql
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS submitted_by    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS submitted_at    timestamptz,
  ADD COLUMN IF NOT EXISTS reviewed_by     uuid REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at     timestamptz,
  ADD COLUMN IF NOT EXISTS review_note     text,
  ADD COLUMN IF NOT EXISTS published_by    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS published_at    timestamptz;

UPDATE events
   SET approval_status = 'approved',
       published_by    = COALESCE(published_by, created_by),
       published_at    = COALESCE(published_at, updated_at, created_at)
 WHERE is_published = true
   AND approval_status = 'draft';

CREATE INDEX IF NOT EXISTS events_approval_idx
  ON events (approval_status, submitted_at DESC);
```

* **Nothing is dropped, renamed or rewritten.** The `UPDATE` only fills the new columns for rows that
  are already public, so every programme the church can see today stays visible, and is recorded as
  having been approved (it was).
* **It creates no table**, so the RLS hardening of migration 010 still covers the whole schema — the
  security test now asserts exactly that ("no migration after the RLS step creates a table") instead
  of "010 is last".
* **It is numbered 011, not 010,** because 010 is the contact-message migration on the other
  workstream, and reusing that number would collide the day both are applied.
* **Order matters:** the code reads these columns, so 011 runs first, then the deploy. Rolling the code
  back leaves harmless extra columns; there is no need to reverse the migration.

## What changed

| File | | Why |
|---|---|---|
| `src/lib/db/schema.ts` | edit | Migration `011_programme_confirmation` (above) |
| `src/lib/rbac.ts` | edit | `events.approve` (Super Admin, sensitive) and `event.media.manage` (Events, Media, Super Admin); Media Administrator gains `events.manage` |
| `src/lib/admin/programmes.ts` | edit | Submission, publication, withdrawal and re-queue rules; actor columns; `event.submit` audit |
| `src/lib/admin/approvals.ts` | new | The queue and the approve/reject statements, each guarded by `AND approval_status = 'pending'` |
| `src/lib/admin/approval-policy.test.ts` | new | 12 tests: permission matrix, media permission, and that pending/rejected records are hidden |
| `src/lib/actions/admin-approvals.ts` | new | `approveProgrammeAction` / `rejectProgrammeAction` (reason, 500 characters) |
| `src/lib/actions/admin-extras.ts` | edit | Media permission checked in the save action; `submit` recorded |
| `src/lib/content.ts` | edit | `getEvents()` also reads the approval columns and who submitted |
| `src/lib/programmes.ts` | edit | The one visibility rule gains `approval_status = 'approved'` (legacy rows still show) |
| `src/app/admin/approvals/page.tsx` | new | Pending programmes, full details, media as the public will see it, approve or reject |
| `src/app/admin/events/page.tsx` | edit | Passes the submission state and the rejection reason to the editor |
| `src/app/admin/layout.tsx` | edit | "Confirm programmes" in the admin navigation, only for holders of `events.approve` |
| `src/components/admin/content-forms.tsx` | edit | "Publish" for the approver, "Submit to the Super Admin for confirmation" for everyone else; says so when a change will be reviewed; shows the rejection reason back to the author |
| `src/components/admin/event-media.tsx` | edit | Permission-neutral wording (no "Super Admin only"); `data-testid="event-media-editor"` |
| `src/components/admin/approval-forms.tsx` | new | Approve / reject controls with a reason |
| `src/lib/media/guard.ts` | new | One gate for every media endpoint, with the plain refusal messages |
| `scripts/prove-programme-publishing.ts` | edit | 23 checks (was 17); `--seed-browser` and `--leave-published` modes |
| `scripts/shoot-confirmation-workflow.mjs` | new | 40 browser checks across three roles, including the API bypass attempts |
| `.github/workflows/programme-publishing.yml` | edit | Seeds the browser accounts, starts a dev server, runs the confirmation workflow, keeps the screenshots |
| `docs/runbooks/migration-011-programme-confirmation.md` | new | The migration, the counts to record before and after, and the rollback |

## The proof

| What | Result |
|---|---|
| `scripts/prove-programme-publishing.ts` (real database) | **23/23** — submit, invisible everywhere, direct publish refused, self-approval refused, approve, audit trail, reject with reason, correct-and-re-queue, edit-of-published withdrawn then approved (venue updated, same slug), media attached and preserved, duplicate suppressed, overlay intact, every synthetic row removed |
| **CI run `51335710703`** | both jobs green at the same commit — `Admin to public, against a real database` 23/23 and `Administrator, Super Admin and public, in a browser` 41/41; screenshots and logs in the `programme-publishing-evidence` artifact |
| `scripts/shoot-confirmation-workflow.mjs` (Chromium, three roles) | The event administrator's whole journey, the invisible check on list/home/sitemap, the Super Admin's queue with media, a rejection with a reason, an approval, every public surface, direct-API attempts (super `200`, events admin `200`, pastor `403`, anonymous `401`, pastor delete `403`, pastor queue redirect), the edit → withdraw → approve → new venue path, 1440 px and 390 px screenshots with sideways-scroll checks |
| `npm test` | 437 pass, 0 fail on the branch behind #22 (361 in the focused tree — #22's own suites are not there); 12 of them are the new `approval-policy.test.ts` |
| `npx tsc --noEmit`, `npm run build` | clean |
| The patch, re-applied to a clean `main` (`d6c8c00`) | `git am --3way` applies without a conflict; in that tree `tsc` is clean, `npm test` is 373/373, the proof is 23/23 and `npm run build` succeeds. The same patch was also applied to `f03172f` — identical tree, identical results |

Local `curl` walkthrough against the same dev server confirmed the same refusals outside the browser:
the events administrator reaching `/admin/approvals` is sent to `/admin?denied=1`, and the media
endpoints answer `403` for a pastor and `401` for an anonymous request with the plain message shown
above.

## How to open it

Pull request #23 was merged into `main` as `d6c8c00`, so this is a follow-up pull request against
`main`, not another commit on the branch that was merged. The agent session that produced this is
restricted to its own branch, so it could not create that branch itself. The change is frozen as a
patch and is also reachable as files.

**Route A — the patch (what was verified):**

```bash
git fetch origin
git switch --detach origin/main                  # d6c8c00
git switch -c release/programme-confirmation
git am --3way release/programme-confirmation.patch   # one commit, nothing rewritten
git push -u origin release/programme-confirmation
gh pr create --base main --head release/programme-confirmation \
  --title "Programme confirmation: only the Super Admin publishes" \
  --body-file docs/PROGRAMME-CONFIRMATION-RELEASE.md
```

**Route B — the same files from the branch:**

```bash
git switch --detach origin/main && git switch -c release/programme-confirmation
git checkout origin/arena/db6a8615-overcomersembassychurchinterna -- \
  src/lib/rbac.ts src/lib/media/guard.ts src/lib/admin \
  src/lib/actions/admin-extras.ts src/lib/actions/admin-approvals.ts \
  src/lib/content.ts src/lib/programmes.ts src/app/admin src/components/admin \
  scripts/prove-programme-publishing.ts scripts/shoot-confirmation-workflow.mjs \
  .github/workflows/programme-publishing.yml docs/PROGRAMMES-PIPELINE.md \
  docs/PROGRAMME-CONFIRMATION-RELEASE.md docs/PROGRAMME-DELIVERY-EVIDENCE.md \
  docs/runbooks/migration-011-programme-confirmation.md
```

Two things route B deliberately leaves out:

* **`src/lib/db/schema.ts`** must not be copied whole. On the source branch that file also carries
  migration 010 (the contact inbox), which is not part of this release. The patch carries the file
  built on `f03172f` — migration 011 and nothing else; with route B, add the `PROGRAMME_CONFIRMATION`
  block and its `MIGRATIONS` entry by hand, from
  `docs/runbooks/migration-011-programme-confirmation.md`.
* **`src/lib/db/rls.test.ts`** belongs to #22's security suite. On `main` there is no migration 010,
  so the release patch leaves that file alone; the branch's own version of it changes when #22 is
  eventually rebased onto `main`.

## Release steps

1. Open the pull request against `main` and wait for **Programme publishing proof** (both jobs),
   **Mobile layout check**, **Windows regression tests** and **PowerShell 5.1**.
2. Back up the production database (`scripts/backup-*`), then apply migration 011 with the church's
   approval. It is additive; the site keeps working on the old code until the deploy.
3. Merge the pull request; Vercel promotes `main` to `overcomers-embassy-church.vercel.app`.
4. Check on production: `/events` lists the same programmes as before, each once; the programme pages,
   the calendar, the homepage spotlight and `/sitemap.xml` agree; `/admin/approvals` shows an empty
   queue; `/admin/events` shows the same programmes as drafts/published as before.
5. Tell the Events Administrator that saving now means submitting, and that the Super Admin approves.

**Rollback:** revert the merge commit. The columns stay, unused, and the previous code ignores them.

## Known limits, stated plainly

| Item | State |
|---|---|
| Nobody is emailed when something is submitted or rejected | Not built. The queue is a page a person opens; the rejection reason is shown in the editor. Notification needs a mail provider decision. |
| An edit to a published programme takes the old wording down while it waits | Deliberate. Keeping the published version live until the change is approved needs a revision copy per programme (second table, second read path). |
| Media Administrator gains `events.manage` | They need to open the programme editor the media lives in. It does not let them publish: that needs `events.approve`. |
| Assistant answers | Still blocked on a provider key (`AI-2`); the briefing is proven, the answers are not. |
| Migration 010, the backup rehearsal and the inbox | Separate workstreams, untouched here. 010 remains NO-GO. |
| Production data | Untouched. Every synthetic programme and media asset was created and deleted in a throwaway PGlite directory. |
