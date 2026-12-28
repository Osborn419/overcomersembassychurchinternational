/**
 * Google account-resolution plan tests — the no-takeover matrix.
 *
 * The core property: an email match alone NEVER produces a session or a
 * link. Existing password accounts must sign in with their password first;
 * Google linking happens from the signed-in session. Roles are never part
 * of a plan outcome.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { planGoogleSignIn, type GooglePlanInput } from "./google-plan";

function input(overrides: Partial<GooglePlanInput> = {}): GooglePlanInput {
  return {
    mode: "sign_in",
    actorProfileId: null,
    linkedProfileId: null,
    previouslyUnlinked: false,
    emailProfileId: null,
    emailVerified: true,
    targetProfileStatus: null,
    registrationsOpen: true,
    ...overrides,
  };
}

test("an already-linked subject signs its own profile in", () => {
  const plan = planGoogleSignIn(input({ linkedProfileId: "p1", targetProfileStatus: "active" }));
  assert.deepEqual(plan, { action: "sign_in", profileId: "p1", via: "linked_subject" });
});

test("an inactive linked profile is refused", () => {
  const plan = planGoogleSignIn(input({ linkedProfileId: "p1", targetProfileStatus: "suspended" }));
  assert.deepEqual(plan, { action: "refuse", reason: "inactive_profile" });
});

test("an email match with an existing account requires password sign-in first — even when verified", () => {
  const plan = planGoogleSignIn(input({ emailProfileId: "p2", targetProfileStatus: "active" }));
  assert.deepEqual(plan, {
    action: "require_password_then_link",
    profileId: "p2",
    reason: "email_matches_existing_account",
  });
});

test("a previously unlinked identity also requires password-then-link", () => {
  const plan = planGoogleSignIn(input({ previouslyUnlinked: true, emailProfileId: "p2" }));
  assert.equal(plan.action, "require_password_then_link");
});

test("brand-new Google users become members only when registration is open and email verified", () => {
  assert.deepEqual(planGoogleSignIn(input()), { action: "create_member" });
  assert.deepEqual(planGoogleSignIn(input({ registrationsOpen: false })), {
    action: "refuse",
    reason: "registration_closed",
  });
  assert.deepEqual(planGoogleSignIn(input({ emailVerified: false })), {
    action: "refuse",
    reason: "email_not_verified",
  });
});

test("linking while signed in binds to the session profile, never another account", () => {
  const linked = planGoogleSignIn(
    input({ mode: "link", actorProfileId: "me", emailProfileId: "someone-else" }),
  );
  assert.deepEqual(linked, { action: "link_and_sign_in", profileId: "me", via: "signed_in_session" });

  const conflict = planGoogleSignIn(
    input({ mode: "link", actorProfileId: "me", linkedProfileId: "someone-else" }),
  );
  assert.deepEqual(conflict, { action: "refuse", reason: "identity_conflict" });

  const same = planGoogleSignIn(
    input({ mode: "link", actorProfileId: "me", linkedProfileId: "me" }),
  );
  assert.deepEqual(same, { action: "link_and_sign_in", profileId: "me", via: "already_linked" });
});

test("link mode without a session actor is refused", () => {
  assert.deepEqual(planGoogleSignIn(input({ mode: "link", actorProfileId: null })), {
    action: "refuse",
    reason: "identity_conflict",
  });
});

test("no plan ever carries a role — Google cannot grant administrator or Head Pastor", () => {
  const plans = [
    planGoogleSignIn(input({ linkedProfileId: "p1", targetProfileStatus: "active" })),
    planGoogleSignIn(input()),
    planGoogleSignIn(input({ mode: "link", actorProfileId: "p1" })),
  ];
  for (const plan of plans) {
    assert.equal("role" in plan, false, JSON.stringify(plan));
  }
});
