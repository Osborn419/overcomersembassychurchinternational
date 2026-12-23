/**
 * The rules that make "only the Super Admin may publish" real, tested without a
 * database: who holds which permission, and what the public read model does with
 * a record that is queued, rejected or approved.
 *
 * The database behaviour (a submission actually staying private, a direct publish
 * request actually being refused) is proved end to end by
 * `scripts/prove-programme-publishing.ts`, which runs against a real PostgreSQL.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  type Actor,
  type RoleKey,
  ROLES,
  can,
  permissionsForRole,
} from "@/lib/rbac";
import { canManageEventMedia } from "@/lib/media/guard";
import { programmeFromEvent } from "@/lib/programmes";
import type { EventRecord } from "@/lib/content";

/** Roles whose definition carries a permission. */
function rolesWithPermission(permission: Parameters<typeof can>[1]): RoleKey[] {
  return ROLES.filter((role) => role.permissions.includes(permission)).map((role) => role.key);
}

function actorFor(role: RoleKey, overrides: Partial<Actor> = {}): Actor {
  return {
    id: "00000000-0000-4000-8000-000000000000",
    email: `${role}@example.invalid`,
    fullName: `Synthetic ${role}`,
    role,
    status: "active",
    branchId: null,
    leaderboardConsent: false,
    mfaEnabled: role === "super_admin",
    mustChangePassword: false,
    permissions: permissionsForRole(role),
    ...overrides,
  };
}

function event(overrides: Partial<EventRecord> = {}): EventRecord {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "synthetic-programme",
    title: "Synthetic Programme",
    summary: "A synthetic programme for the approval tests.",
    description: null,
    category: "programme",
    startsAt: "2027-02-14T16:00:00.000Z",
    endsAt: null,
    timezone: "Africa/Accra",
    venue: "Synthetic Hall, Accra",
    requiresRegistration: false,
    capacity: null,
    contentStatus: "verified",
    registeredCount: 0,
    isPublished: true,
    approvalStatus: "approved",
    submittedAt: null,
    submittedByName: null,
    reviewedAt: null,
    reviewNote: null,
    ...overrides,
  };
}

describe("who may confirm a programme", () => {
  it("only the Super Admin holds events.approve", () => {
    assert.deepEqual(rolesWithPermission("events.approve"), ["super_admin"]);
    for (const role of ROLES) {
      assert.equal(
        can(actorFor(role.key), "events.approve"),
        role.key === "super_admin",
        `${role.key} should ${role.key === "super_admin" ? "" : "not "}be able to approve`,
      );
    }
  });

  it("programme media is a permission of its own, held by the events and media administrators", () => {
    assert.deepEqual(rolesWithPermission("event.media.manage").sort(), [
      "events_admin",
      "media_admin",
      "super_admin",
    ]);
    assert.equal(can(actorFor("events_admin"), "event.media.manage"), true);
    assert.equal(can(actorFor("media_admin"), "event.media.manage"), true);
    assert.equal(can(actorFor("content_admin"), "event.media.manage"), false);
    assert.equal(can(actorFor("pastoral_team"), "event.media.manage"), false);
  });

  it("preparing a programme does not include the right to publish it", () => {
    for (const role of ["events_admin", "media_admin", "content_admin"] as RoleKey[]) {
      const actor = actorFor(role);
      assert.equal(can(actor, "events.manage"), role !== "content_admin", `${role} may manage events`);
      assert.equal(can(actor, "events.approve"), false, `${role} may not approve`);
    }
  });
});

describe("the media guard", () => {
  it("allows the events administrator and refuses everyone without the permission", () => {
    assert.equal(canManageEventMedia(actorFor("events_admin")), true);
    assert.equal(canManageEventMedia(actorFor("media_admin")), true);
    assert.equal(canManageEventMedia(actorFor("pastoral_team")), false);
    assert.equal(canManageEventMedia(null), false);
  });

  it("keeps the Super Admin's two-step verification requirement", () => {
    assert.equal(canManageEventMedia(actorFor("super_admin", { mfaEnabled: false })), false);
    assert.equal(canManageEventMedia(actorFor("super_admin", { mfaEnabled: true })), true);
  });

  it("refuses an account that has not chosen its own password", () => {
    assert.equal(canManageEventMedia(actorFor("events_admin", { mustChangePassword: true })), false);
  });
});

describe("what the public read model will show", () => {
  it("shows an approved, published, verified programme", () => {
    const programme = programmeFromEvent(event());
    assert.ok(programme);
    assert.equal(programme.slug, "synthetic-programme");
  });

  it("hides a programme that is waiting for confirmation, even if it were marked published", () => {
    assert.equal(
      programmeFromEvent(event({ approvalStatus: "pending", isPublished: true, contentStatus: "verified" })),
      null,
    );
  });

  it("hides a rejected programme", () => {
    assert.equal(programmeFromEvent(event({ approvalStatus: "rejected" })), null);
  });

  it("hides a draft", () => {
    assert.equal(programmeFromEvent(event({ approvalStatus: "draft", isPublished: false, contentStatus: "placeholder" })), null);
  });

  it("still shows a record that predates the queue (no approvalStatus on hand-built data)", () => {
    assert.ok(programmeFromEvent(event({ approvalStatus: undefined })));
  });

  it("hides an approved programme with no date or no verification", () => {
    assert.equal(programmeFromEvent(event({ startsAt: null })), null);
    assert.equal(programmeFromEvent(event({ contentStatus: "placeholder" })), null);
  });
});
