import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { testDatabases } from "@/lib/media/test-pglite";
import { q } from "@/lib/db";
import { migrateExplicitly } from "@/lib/db/migrate";
import { permissionsForRole, type Actor, type RoleKey } from "@/lib/rbac";
import {
  buildLeadershipReport,
  leadershipReportAccess,
  reportCsv,
  resolveRange,
  type LeadershipReport,
} from "./reports";

function actor(role: RoleKey): Actor {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    email: `${role}@example.test`,
    fullName: "Report Test Actor",
    role,
    status: "active",
    permissions: permissionsForRole(role),
    leaderboardConsent: false,
    mfaEnabled: true,
  };
}

function emptyReport(range = resolveRange({}, new Date("2026-12-28T00:00:00Z"))): LeadershipReport {
  return {
    range,
    membership: null,
    academy: null,
    programmes: null,
    communication: null,
    prayer: null,
    attendance: null,
    visitors: null,
    giving: null,
  };
}

test("report blocks use their own permissions, not reports.view as a blanket grant", () => {
  assert.deepEqual(leadershipReportAccess(actor("quiz_admin")), {
    membership: false, academy: true, programmes: false, communication: false,
    prayer: false, attendance: false, visitors: false, giving: false,
  });
  assert.deepEqual(leadershipReportAccess(actor("events_admin")), {
    membership: false, academy: false, programmes: true, communication: true,
    prayer: false, attendance: true, visitors: false, giving: false,
  });
  assert.deepEqual(leadershipReportAccess(actor("finance_admin")), {
    membership: false, academy: false, programmes: false, communication: false,
    prayer: false, attendance: false, visitors: false, giving: true,
  });
  assert.equal(leadershipReportAccess(actor("pastoral_team")).visitors, true);
  assert.equal(leadershipReportAccess(actor("pastoral_team")).attendance, false);
  assert.ok(Object.values(leadershipReportAccess(actor("super_admin"))).every(Boolean));
  assert.ok(Object.values(leadershipReportAccess(null)).every((value) => value === false));
});

test("report ranges reject impossible dates and never remain backwards", () => {
  const today = new Date("2026-12-28T12:00:00Z");
  assert.deepEqual(resolveRange({ from: "2026-02-30", to: "also-bad" }, today), {
    from: "2026-12-01", to: "2026-12-28", label: "2026-12-01 → 2026-12-28",
  });
  assert.deepEqual(resolveRange({ from: "2026-12-30", to: "2026-12-20" }, today), {
    from: "2026-12-20", to: "2026-12-20", label: "2026-12-20 → 2026-12-20",
  });
});

test("CSV omits unauthorised blocks and leaves an unavailable average blank", () => {
  const report = {
    ...emptyReport(),
    academy: { participants: 2, attempts: 3, average: null, passed: 1 },
  };
  const csv = reportCsv(report);
  assert.doesNotMatch(csv, /Membership|Visitors|Giving|Prayer/);
  assert.match(csv, /Academy,Best-score average \(%\),,2026-12-01 → 2026-12-28/);
  assert.match(csv, /Academy,Marked attempts,3/);
});

test("the aggregate report never reads donor-detail columns", () => {
  const source = readFileSync(new URL("./reports.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /listGiving|donor_name|donor_phone|donor_profile_id/);
});

test("report queries return only the actor's blocks and privacy-safe aggregates", async () => {
  const originalEnv = process.env;
  process.env = { ...originalEnv, DB_DRIVER: "pglite", NODE_ENV: "test" };
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  try {
    await testDatabases.using("leadership-reports", async () => {
      await migrateExplicitly();
      const range = resolveRange({}, new Date());
      // The current-month window can include legitimate programmes seeded by
      // a migration (for example, a year-end service). Capture the baseline so
      // this test checks the report's read scope without assuming an empty DB.
      const existingProgrammes = await q<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM events
          WHERE is_published = true AND starts_at::date BETWEEN $1::date AND $2::date`,
        [range.from, range.to],
      );
      const existingRegistrations = await q<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM event_registrations
          WHERE created_at::date BETWEEN $1::date AND $2::date`,
        [range.from, range.to],
      );
      const profiles = await q<{ id: string }>(
        `INSERT INTO profiles (email, password_hash, full_name) VALUES
          ('member-one@example.test', 'unused', 'Member One'),
          ('member-two@example.test', 'unused', 'Member Two') RETURNING id`,
      );
      await q(
        `INSERT INTO giving_records
           (donor_name, donor_phone, method, amount_pesewas, category, paid_on, status)
         VALUES
          ('Private Donor One', '+233200000001', 'momo', 10000, 'tithe', $1, 'verified'),
          ('Private Donor Two', '+233200000002', 'cash', 20000, 'offering', $1, 'recorded')`,
        [range.from],
      );
      await q(
        `INSERT INTO visitor_records
           (full_name, first_visit_on, consent_follow_up, follow_up_status, converted_profile_id)
         VALUES
          ('No Consent Guest', $1, false, 'new', NULL),
          ('Consent Guest', $1, true, 'new', NULL),
          ('Existing Member Guest', $1, true, 'converted', $2)`,
        [range.from, profiles[0]!.id],
      );
      await q(
        `INSERT INTO prayer_requests (body, visibility, status, created_at) VALUES
          ('Visible aggregate fixture', 'pastoral_team', 'open', $1::timestamptz),
          ('Private fixture', 'private', 'open', $1::timestamptz),
          ('Owner fixture', 'head_pastor', 'open', $1::timestamptz)`,
        [`${range.from}T12:00:00Z`],
      );

      const finance = await buildLeadershipReport(range, actor("finance_admin"));
      assert.deepEqual(finance.giving, { total: 30000, verified: 10000, entries: 2 });
      assert.equal(finance.membership, null);
      assert.equal(finance.academy, null);
      assert.equal(finance.visitors, null);
      assert.equal(finance.prayer, null);
      const financeCsv = reportCsv(finance);
      assert.doesNotMatch(financeCsv, /Private Donor|Membership|Visitors|Prayer/);
      assert.match(financeCsv, /Giving,Recorded total \(GHS\),300.00/);

      const pastoral = await buildLeadershipReport(range, actor("pastoral_team"));
      assert.deepEqual(pastoral.prayer, { received: 1, open: 1 });
      assert.deepEqual(pastoral.visitors, { firstVisits: 3, awaitingContact: 1, converted: 1 });
      assert.equal(pastoral.membership?.active, 2);
      assert.equal(pastoral.attendance, null);
      assert.equal(pastoral.giving, null);

      const events = await buildLeadershipReport(range, actor("events_admin"));
      assert.deepEqual(events.programmes, {
        published: existingProgrammes[0]?.n ?? 0,
        registrations: existingRegistrations[0]?.n ?? 0,
      });
      assert.equal(events.attendance?.sessions, 0);
      assert.equal(events.visitors, null, "attendance permission does not expose the visitor register");
      assert.equal(events.membership, null);
    });
  } finally {
    process.env = originalEnv;
  }
});
