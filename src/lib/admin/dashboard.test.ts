/**
 * Regression tests for administration-dashboard data separation.
 *
 * Two things are proved here, and the second is the one that matters:
 *
 *   1. **Positive** — an administrator holding a permission receives the figure.
 *   2. **Negative** — an administrator who lacks it receives `null`, *and the
 *      query is never executed*. The runner below records every SQL statement,
 *      so "not executed" is a measured fact rather than an inference from what
 *      the page happened to render.
 *
 * No database is opened. `loadDashboardData` takes an injected query function,
 * which is exactly why it is testable this way.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadDashboardData, DASHBOARD_PERMISSIONS } from "./dashboard";
import type { Actor, RoleKey } from "@/lib/rbac";
import { permissionsForRole } from "@/lib/rbac";

type Row = Record<string, unknown>;

/** Records every statement it is asked to run, and answers plausibly. */
function recorder(answers: Record<string, Row[]> = {}) {
  const executed: string[] = [];
  const run = async <T = Row>(sql: string, _params?: readonly (string | number | boolean | null)[]) => {
    executed.push(sql.replace(/\s+/g, " ").trim());
    for (const [needle, rows] of Object.entries(answers)) {
      if (sql.includes(needle)) return rows as T[];
    }
    return [{ total: 0 }] as T[];
  };
  return { run, executed };
}

function actorFor(role: RoleKey): Actor {
  return {
    id: `00000000-0000-0000-0000-00000000000${role.length % 10}`,
    email: `${role}@example.test`,
    fullName: role,
    role,
    status: "active",
    branchId: null,
    leaderboardConsent: false,
    mfaEnabled: true,
    mustChangePassword: false,
    permissions: permissionsForRole(role),
  } as Actor;
}

const ACTIVITY_ANSWER = {
  activity_log: [
    { id: "a1", action: "settings.manage", summary: "Giving account number changed", actor_email: "x@test", created_at: "2026-12-04T00:00:00Z" },
    { id: "a2", action: "members.export", summary: "Member roster exported", actor_email: "y@test", created_at: "2026-12-04T00:00:00Z" },
  ],
};

/* ------------------------------------------------------------ positive cases */

test("super admin receives every authorised dashboard statistic", async () => {
  const { run, executed } = recorder({
    "FROM profiles": [{ total: 214 }],
    "FROM attempts": [{ total: 41 }],
    "FROM prayer_requests": [{ total: 9 }],
    "FROM visit_requests": [{ total: 4 }],
    ...ACTIVITY_ANSWER,
  });
  const data = await loadDashboardData(actorFor("super_admin"), run);

  assert.deepEqual(data.members, { active: 214, joinedIn30Days: 214 });
  assert.deepEqual(data.assessments, { submittedIn30Days: 41 });
  assert.deepEqual(data.prayer, { open: 9 });
  assert.deepEqual(data.visits, { new: 4 });
  assert.equal(
    executed.some((sql) => sql.includes("visit_requests")),
    true,
    "the authorised visitor count is queried",
  );
  assert.equal(data.recentActivity.length, 2, "super admin holds activity.view");
  assert.ok(executed.length >= 6, "every authorised family of query ran");
});

test("membership admin receives membership and authorised visitor figures", async () => {
  const { run, executed } = recorder({ "FROM profiles": [{ total: 214 }], "FROM visit_requests": [{ total: 4 }] });
  const data = await loadDashboardData(actorFor("membership_admin"), run);

  assert.deepEqual(data.members, { active: 214, joinedIn30Days: 214 });
  assert.deepEqual(data.visits, { new: 4 });
  assert.equal(data.prayer, null, "no prayer.respond");
  assert.equal(data.assessments, null, "no results.view");
  assert.deepEqual(data.recentActivity, [], "no activity.view");
  assert.equal(
    executed.some((sql) => sql.includes("visit_requests")),
    true,
    "visitors.manage grants the aggregate and the register link",
  );
});

test("quiz admin receives assessment figures only", async () => {
  const { run } = recorder({ "FROM attempts": [{ total: 41 }] });
  const data = await loadDashboardData(actorFor("quiz_admin"), run);

  assert.deepEqual(data.assessments, { submittedIn30Days: 41 });
  assert.equal(data.members, null, "quiz_admin has no members.view");
  assert.equal(data.prayer, null);
  assert.equal(data.visits, null, "no visit permission exists, so no visitor figure");
  assert.deepEqual(data.recentActivity, []);
});

/* ------------------------------------------------------------ negative cases */

test("finance admin receives no membership, prayer, assessment or activity data", async () => {
  const { run, executed } = recorder({
    "FROM profiles": [{ total: 214 }],
    "FROM prayer_requests": [{ total: 9 }],
    ...ACTIVITY_ANSWER,
  });
  const data = await loadDashboardData(actorFor("finance_admin"), run);

  assert.equal(data.members, null);
  assert.equal(data.assessments, null);
  assert.equal(data.prayer, null);
  assert.equal(data.visits, null);
  assert.deepEqual(data.recentActivity, []);
  assert.equal(executed.length, 0, "finance admin executes no dashboard query at all");
});

test("content admin receives no prayer or activity data", async () => {
  const { run, executed } = recorder({
    "FROM prayer_requests": [{ total: 9 }],
    "FROM profiles": [{ total: 214 }],
    ...ACTIVITY_ANSWER,
  });
  const data = await loadDashboardData(actorFor("content_admin"), run);

  assert.equal(data.prayer, null);
  assert.equal(data.members, null);
  assert.deepEqual(data.recentActivity, []);
  assert.equal(executed.length, 0, "content admin executes no dashboard query");
});

test("activity-log statements are never executed without activity.view", async () => {
  // Every role except super_admin lacks activity.view in the catalogue.
  for (const role of ["member", "content_admin", "media_admin", "quiz_admin", "events_admin", "membership_admin", "finance_admin", "pastoral_team"] as RoleKey[]) {
    const { run, executed } = recorder(ACTIVITY_ANSWER);
    const data = await loadDashboardData(actorFor(role), run);
    assert.deepEqual(data.recentActivity, [], `${role} receives no activity records`);
    assert.ok(
      !executed.some((sql) => sql.includes("activity_log")),
      `${role} must not execute an activity_log query`,
    );
  }
});

test("unauthorised membership queries are never executed", async () => {
  for (const role of ["quiz_admin", "finance_admin", "content_admin", "media_admin", "events_admin"] as RoleKey[]) {
    const { run, executed } = recorder();
    await loadDashboardData(actorFor(role), run);
    assert.ok(
      !executed.some((sql) => sql.includes("FROM profiles")),
      `${role} must not execute a profiles query`,
    );
  }
});

test("visitor-request counts are limited to roles that can manage the guest register", async () => {
  for (const role of ["super_admin", "membership_admin", "pastoral_team"] as RoleKey[]) {
    const { run, executed } = recorder({ "visit_requests": [{ total: 4 }] });
    const data = await loadDashboardData(actorFor(role), run);
    assert.deepEqual(data.visits, { new: 4 }, `${role} receives the authorised count`);
    assert.equal(executed.some((sql) => sql.includes("visit_requests")), true);
  }

  for (const role of ["quiz_admin", "finance_admin", "content_admin", "media_admin", "events_admin", "member"] as RoleKey[]) {
    const { run, executed } = recorder({ "visit_requests": [{ total: 4 }] });
    const data = await loadDashboardData(actorFor(role), run);
    assert.equal(data.visits, null, `${role} receives no visitor count`);
    assert.equal(executed.some((sql) => sql.includes("visit_requests")), false);
  }
});

test("member-management permission is not treated as visitor permission", async () => {
  const { run, executed } = recorder({ "FROM profiles": [{ total: 214 }], "visit_requests": [{ total: 4 }] });
  const data = await loadDashboardData(actorFor("membership_admin"), run);
  // Membership administrators hold both permissions deliberately; a role with
  // only members.view must never inherit the visitor query.
  assert.deepEqual(data.visits, { new: 4 });
  const actor = actorFor("member");
  actor.permissions = ["members.view"];
  const restricted = recorder({ "visit_requests": [{ total: 4 }] });
  const restrictedData = await loadDashboardData(actor, restricted.run);
  assert.equal(restrictedData.visits, null);
  assert.equal(restricted.executed.some((sql) => sql.includes("visit_requests")), false);
  assert.equal(executed.some((sql) => sql.includes("visit_requests")), true);
});

test("unauthorised prayer queries are never executed", async () => {
  for (const role of ["membership_admin", "quiz_admin", "finance_admin", "content_admin"] as RoleKey[]) {
    const { run, executed } = recorder();
    await loadDashboardData(actorFor(role), run);
    assert.ok(
      !executed.some((sql) => sql.includes("prayer_requests")),
      `${role} must not execute a prayer query`,
    );
  }
});

/* --------------------------------------------------------- pastoral privacy */

test("prayer count applies the same clause as the prayer administration page", async () => {
  // A pastoral-team member must never see especially-private requests counted.
  const { run, executed } = recorder({ "prayer_requests": [{ total: 7 }] });
  const data = await loadDashboardData(actorFor("pastoral_team"), run);

  assert.deepEqual(data.prayer, { open: 7 });
  const prayerSql = executed.find((sql) => sql.includes("prayer_requests"));
  assert.ok(prayerSql, "the prayer query ran for a permitted role");
  assert.match(
    prayerSql!,
    /r\.visibility IS NULL OR r\.visibility NOT IN \('private', 'head_pastor'\)/,
    "restricted roles must exclude private and head_pastor rows in SQL, not in JavaScript",
  );
});

test("head pastor's prayer count is unfiltered; everyone else's is filtered", async () => {
  const superRun = recorder({ "prayer_requests": [{ total: 12 }] });
  await loadDashboardData(actorFor("super_admin"), superRun.run);
  const superSql = superRun.executed.find((sql) => sql.includes("prayer_requests"))!;
  assert.doesNotMatch(superSql, /visibility NOT IN/, "the Head Pastor sees all requests");

  const pastoralRun = recorder({ "prayer_requests": [{ total: 7 }] });
  await loadDashboardData(actorFor("pastoral_team"), pastoralRun.run);
  const pastoralSql = pastoralRun.executed.find((sql) => sql.includes("prayer_requests"))!;
  assert.match(pastoralSql, /visibility NOT IN/, "a pastoral-team member does not");
});

/* -------------------------------------------------------------- catalogue fit */

test("dashboard permissions all exist in the RBAC catalogue", async () => {
  const { PERMISSION_CATALOGUE } = await import("@/lib/rbac");
  const keys = PERMISSION_CATALOGUE.map((entry) => entry.key as string);
  for (const [figure, permission] of Object.entries(DASHBOARD_PERMISSIONS)) {
    assert.ok(
      keys.includes(permission),
      `${figure} maps to ${permission}, which must be a real catalogue key`,
    );
  }
});

test("a permitted administrator with no data sees zero, not null", async () => {
  const { run } = recorder();
  const data = await loadDashboardData(actorFor("membership_admin"), run);
  assert.deepEqual(data.members, { active: 0, joinedIn30Days: 0 }, "zero is a real answer");
  assert.equal(data.prayer, null, "null means not permitted — the two must not be confused");
});
