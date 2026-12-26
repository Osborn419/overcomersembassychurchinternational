/**
 * The operations repository is the only place a production backup can run from.
 *
 * GitHub will not manually dispatch a workflow that does not exist on the default
 * branch, so a workflow on a feature branch is unrunnable until PR #22 merges — and the
 * backup has to exist before the merge, not after. The answer is a separate private
 * repository whose default branch holds the approved workflow, and which checks this
 * application out at a commit somebody has reviewed.
 *
 * The reviewed commits are listed in a file, and only those may execute with production
 * secrets available. An arbitrary commit of the application cannot become production
 * backup code just by being pushed.
 */

export type AllowListResult =
  | { ok: true; sha: string }
  | { ok: false; reason: string };

/** 40 lowercase hex characters: the only shape that can be an immutable commit id. */
export function isCommitSha(value: string): boolean {
  return /^[0-9a-f]{40}$/.test(value.trim());
}

/** Parses the allow-list file: one SHA per line, a comment after a `#`. */
export function parseAllowList(text: string): { shas: string[]; rejected: string[] } {
  const shas: string[] = [];
  const rejected: string[] = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.split("#")[0].trim();
    if (!line) continue;
    if (isCommitSha(line)) shas.push(line.toLowerCase());
    else rejected.push(line);
  }
  return { shas, rejected };
}

/**
 * A dispatch is only allowed to run when its requested commit is on the list. Branches,
 * tags, short SHAs and anything unlisted are refused.
 */
export function assertApprovedCommit(requested: string, allowList: string): AllowListResult {
  const value = (requested ?? "").trim();
  if (!value) return { ok: false, reason: "no commit was given; the workflow refuses to guess" };
  if (!isCommitSha(value)) {
    return { ok: false, reason: `"${value}" is not a full 40-character commit SHA; a branch or tag can move underneath a backup` };
  }
  const { shas, rejected } = parseAllowList(allowList);
  if (rejected.length > 0) {
    return { ok: false, reason: `the allow-list contains entries that are not commit SHAs: ${rejected.join(", ")}` };
  }
  if (shas.length === 0) return { ok: false, reason: "the allow-list is empty; no commit is approved to run against production" };
  if (!shas.includes(value.toLowerCase())) {
    return { ok: false, reason: `${value} is not on the reviewed-commit allow-list` };
  }
  return { ok: true, sha: value.toLowerCase() };
}

/**
 * Reads back the fact that matters about the checkout: the workflow must name the
 * commit it fetched, and the job must verify it against the allow-list before the
 * backup step runs.
 */
export function workflowPinsCommit(yaml: string): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const pinned = /ref:\s*\$\{\{\s*(inputs\.commit|needs\.guard\.outputs\.sha)\s*\}\}/.test(yaml);
  if (!pinned) reasons.push("the checkout does not use the dispatched commit, or the verified guard output");
  if (!/git rev-parse HEAD/.test(yaml)) reasons.push("the checkout is not verified against the approved SHA after fetching");
  if (!/approved-commits\.txt/.test(yaml)) reasons.push("the allow-list file is not consulted");
  if (!/assertApprovedCommit|approved_commit|approved-commits/.test(yaml)) reasons.push("no allow-list check is visible in the job");
  if (!/environment:\s*\n\s+name:\s*production-backup/.test(yaml)) reasons.push("the protected environment is missing");
  if (!/workflow_dispatch:/.test(yaml)) reasons.push("the workflow is not manually dispatched");
  return { ok: reasons.length === 0, reasons };
}
