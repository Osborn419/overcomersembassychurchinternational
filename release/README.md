# `programme-publishing.patch`

The focused, programme-only release, verified as its own tree on the production baseline
`c3660de` — no contact-inbox work, no backup tooling, no migration, no schema change.

* **Base:** `c3660de` (`main`, and what production runs)
* **Source branch:** `arena/db6a8615-overcomersembassychurchinterna` at
  `d7ab2fe01ac91c9a411fb9d17037ac36b910663f`
***Patch commit:** `e079691` (detached worktree, never pushed)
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

Regenerate the patch from the source commit if the documents change; the code it carries does not.

Why the session did not push that branch itself, and what has to be approved before the deploy, is in
[`docs/PROGRAMME-PUBLISHING-RELEASE.md`](../docs/PROGRAMME-PUBLISHING-RELEASE.md).
