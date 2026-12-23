# Release patches

Two patches, because the release went out in two verified steps. Both are mailbox patches: apply them
with `git am --3way`, in this order, and each becomes one commit.

| Patch | Base | What it is |
|---|---|---|
| `programme-publishing.patch` | `c3660de` (production) | The focused programme release: one read model, the calendar, the homepage spotlight, the detail page, the sitemap, the assistant briefing, and their proofs. No migration. |
| `programme-confirmation.patch` | `d6c8c00` = `main` (the squash merge of pull request #23; same tree as `f03172f`) | Programme confirmation: only the Super Admin publishes, everyone else submits for a queue; media has its own permission. Adds migration **011**. |

## `programme-publishing.patch`

The focused, programme-only release, verified as its own tree on the production baseline
`c3660de` — no contact-inbox work, no backup tooling, no migration, no schema change.

* **Base:** `c3660de` (`main`, and what production runs)
* **Source branch:** `arena/db6a8615-overcomersembassychurchinterna` at
  `d7ab2fe01ac91c9a411fb9d17037ac36b910663f`
* **Patch commit:** `4136478` (detached worktree, never pushed)
* **Files:** 22 — 14 application files, 2 proof scripts, 1 workflow, 3 documents, plus `package.json` and `.gitignore`
* **Verified in that tree:** `npx tsc --noEmit` clean · `npm test` 361/361 · `npm run proof:programmes`
  17/17 · `npm run build` succeeds

Apply it on a branch cut from the baseline:

```bash
git fetch origin
git switch --detach c3660de
git switch -c release/programme-publishing
git am --3way release/programme-publishing.patch
git push -u origin release/programme-publishing
gh pr create --base main --head release/programme-publishing \
  --title "Programme publishing, end to end: one read model, proven" \
  --body-file docs/PROGRAMME-PUBLISHING-RELEASE.md
```

## `programme-confirmation.patch`

The second step: the confirmation queue, the approval rules, the media permission, and migration 011.

* **Base:** `main` at `d6c8c00` — the squash merge of pull request #23, whose tree is identical to
  `f03172fd402ef9e994649feef03dc60b2b410278`
* **Patch commit:** `f55f50a` in a detached worktree on `d6c8c00`, and re-applied to a clean
  `f03172f` as well: same tree, same results (never pushed; the agent session cannot create the branch)
* **Files:** 23 — 16 application files, 2 scripts, 1 workflow, 4 documents (the release note, the
  pipeline description, the evidence, and the migration 011 runbook)
* **Verified in that tree:** `npx tsc --noEmit` clean · `npm test` 373/373 · `npm run proof:programmes`
  23/23 · `npm run build` succeeds · CI run `51335710703` green (23/23 data checks, 41/41 browser checks)
* **Needs:** migration `011_programme_confirmation`, applied **before** the deploy —
  `docs/runbooks/migration-011-programme-confirmation.md`

Open it as a follow-up pull request against `main` (pull request #23 is already merged — this is a new
branch, one commit, nothing rewritten):

```bash
git fetch origin
git switch --detach origin/main                  # d6c8c00
git switch -c release/programme-confirmation
git am --3way release/programme-confirmation.patch
git push -u origin release/programme-confirmation
gh pr create --base main --head release/programme-confirmation \
  --title "Programme confirmation: only the Super Admin publishes" \
  --body-file docs/PROGRAMME-CONFIRMATION-RELEASE.md
```

Do **not** add the branch's whole `src/lib/db/schema.ts` by hand: that file on the source branch also
carries migration 010 (the contact inbox). The patch carries the version of that file built on
`f03172f` — migration 011 and nothing else.

Why the session did not push these branches itself, and what has to be approved before the deploy, is in
[`docs/PROGRAMME-PUBLISHING-RELEASE.md`](../docs/PROGRAMME-PUBLISHING-RELEASE.md) and
[`docs/PROGRAMME-CONFIRMATION-RELEASE.md`](../docs/PROGRAMME-CONFIRMATION-RELEASE.md).
