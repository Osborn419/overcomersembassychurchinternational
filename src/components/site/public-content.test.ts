import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(process.cwd(), "src/app/(site)");

function pages(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return pages(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });
}

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

test("public routes contain no internal development-status wording", () => {
  const banned = [
    /AwaitingConfirmation/,
    /PendingBadge/,
    /Not supplied|not supplied/i,
    /Outstanding|Not implemented|Awaiting completion/i,
    /Awaiting Confirmation|awaiting confirmation|Time pending/i,
    /To be supplied|Date to be confirmed|Date not recorded/i,
    /Draft content|>Draft<|supplied yet|has not supplied|have not been supplied|none has been supplied/i,
    /being prepared|in preparation/i,
  ];
  const failures: string[] = [];
  for (const file of pages(root)) {
    const source = withoutComments(readFileSync(file, "utf8"));
    for (const pattern of banned) {
      if (pattern.test(source)) failures.push(`${relative(process.cwd(), file)}: ${pattern}`);
    }
  }
  assert.deepEqual(failures, []);
});
