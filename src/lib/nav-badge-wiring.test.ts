/**
 * Wiring contract for the unread-message badge in the admin navigation.
 *
 * The count comes from one place — `messageCounts(appStore)` in the admin layout,
 * the same call the inbox page already makes — and is handed to the shell, which
 * formats it. This file pins that: one query, permission-gated, never computed a
 * second time, and always fresh enough to fall when a message is read.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const LAYOUT = "src/app/admin/layout.tsx";
const SHELL = "src/components/portal/shell.tsx";
const DETAIL = "src/app/admin/messages/[id]/page.tsx";

function source(path: string): string {
  return readFileSync(join(ROOT, path), "utf8");
}

test("the badge count is read from the existing messageCounts, exactly once", () => {
  const layout = source(LAYOUT);
  const calls = layout.split("messageCounts(").length - 1;
  assert.equal(calls, 1, "one query per admin request — not one per nav item and not a second source");
  assert.match(layout, /import \{ messageCounts \} from "@\/lib\/messages\/store"/);
});

test("the count is best-effort and permission-gated", () => {
  const layout = source(LAYOUT);
  assert.match(layout, /canMessages\s*\n?\s*\? await messageCounts\(appStore\)/, "only a messages-capable admin");
  assert.match(layout, /\.catch\(\(\) => 0\)/, "a failing count must never take the admin area down");
});

test("the badge is attached to the contact messages item only", () => {
  const layout = source(LAYOUT);
  const badgeLines = layout.split("badge:").length - 1;
  assert.equal(badgeLines, 1, "exactly one nav item carries a badge");
  const block = layout.slice(layout.indexOf('href: "/admin/messages"'));
  assert.match(block.slice(0, 220), /badge: unreadMessages > 0 \? unreadMessages : undefined/);
});

test("the badge falls to nothing after a message is read, on the next request", () => {
  assert.match(source(LAYOUT), /export const dynamic = "force-dynamic"/, "the count is recomputed per request");
  assert.match(source(DETAIL), /await markRead\(appStore, id, actor\)/, "opening a message clears its unread state");
});

test("the shell formats through the shared rules and labels the badge", () => {
  const shell = source(SHELL);
  assert.match(shell, /import \{ badgeLabel, badgeText \} from "@\/lib\/nav-badge"/);
  assert.match(shell, /\{badgeText\(item\.badge\) \? \(/, "zero draws nothing");
  assert.match(shell, /aria-label=\{badgeLabel\(item\.badge\) \?\? undefined\}/);
  assert.match(shell, /tabular-nums/, "the number does not jitter the label");
});

test("the badge keeps the gold palette in both themes", () => {
  const shell = source(SHELL);
  const block = shell.slice(shell.indexOf("{badgeText(item.badge) ?"), shell.indexOf(") : null}", shell.indexOf("{badgeText(item.badge) ?")));
  assert.match(block, /bg-gold\/20 text-gold-deep/);
  // On the active accent pill the badge tints from the theme tokens, so it
  // stays readable in Light and Dark instead of assuming a navy background.
  assert.match(block, /text-accent-fg/, "readable on the active accent item");
});
