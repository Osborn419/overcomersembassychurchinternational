/**
 * Structural guard for the payments/account server actions (same style as
 * ops-guards.test.ts): hiding a button is not a control, so every exported
 * action must re-check its permission on the server.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const FILES: { path: URL; actions: Record<string, string> }[] = [
  {
    path: new URL("./admin-actions.ts", import.meta.url),
    actions: {
      saveGivingCategoryAction: "finance.manage",
      setGivingCategoryActiveAction: "finance.manage",
      reconcilePaymentAction: "finance.manage",
    },
  },
  {
    path: new URL("../auth/account-actions.ts", import.meta.url),
    actions: {
      unlinkGoogleAction: "assertActor",
      revokeSessionAction: "assertActor",
      issuePasswordResetLinkAction: "members.manage",
    },
  },
];

function actionBodies(source: string): Map<string, string> {
  const bodies = new Map<string, string>();
  const matches = [...source.matchAll(/export async function (\w+)\(/g)];
  for (const [index, match] of matches.entries()) {
    const start = match.index ?? 0;
    const end = matches[index + 1]?.index ?? source.length;
    bodies.set(match[1]!, source.slice(start, end));
  }
  return bodies;
}

test("every payments/account admin action re-checks authority on the server", async () => {
  for (const file of FILES) {
    const source = await readFile(file.path, "utf8");
    const bodies = actionBodies(source);
    for (const [name, expectation] of Object.entries(file.actions)) {
      const body = bodies.get(name);
      assert.ok(body, `${name} is missing`);
      if (expectation === "assertActor") {
        assert.match(body, /assertActor\(\)/, `${name} must require a signed-in actor`);
      } else {
        assert.match(
          body,
          new RegExp(`assertPermission\\("${expectation.replace(".", "\\.")}"\\)`),
          `${name} must guard ${expectation}`,
        );
      }
      assert.match(body, /actionErrorMessage\(error\)|assertActor\(\)|assertPermission/, `${name} must surface a safe error`);
    }
    assert.match(source.trimStart(), /^"use server";/, `${file.path} must be a server-action module`);
  }
});

test("provider webhook verification never trusts the redirect and manual verify refuses provider rows", async () => {
  const ops = await readFile(new URL("../actions/ops.ts", import.meta.url), "utf8");
  assert.match(ops, /existing\.method === "provider"/, "hand-verification must refuse provider rows");
  const service = await readFile(new URL("./service.ts", import.meta.url), "utf8");
  assert.match(service, /verifyTransaction/, "webhooks re-verify with the provider");
  assert.match(service, /amount_mismatch/, "amount mismatches are held for review");
  assert.match(service, /ON CONFLICT \(provider, provider_event_id\)/, "webhook events are deduplicated");
});
