import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "./schema";
import type { SqlValue } from "./index";
import {
  registerVisitRequestRecord,
  type VisitRequestRegistrationStore,
} from "../ops/visit-request-registration";

async function openBeforeIntegration(): Promise<PGlite> {
  const pg = await PGlite.create();
  await pg.exec("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;");
  for (const migration of MIGRATIONS) {
    if (migration.name === "019_service_and_visitor_integration") continue;
    await pg.exec(migration.sql);
  }
  return pg;
}

test("019 normalises only the two approved legacy services and preserves their times", async (t) => {
  const pg = await openBeforeIntegration();
  t.after(() => pg.close());
  const branch = await pg.query<{ id: string }>(
    "INSERT INTO branches (slug, name) VALUES ('schedule-test', 'Schedule Test') RETURNING id",
  );
  const branchId = branch.rows[0]!.id;
  await pg.query(
    `INSERT INTO service_times
       (branch_id, label, day_of_week, start_time, end_time, timezone, is_published, content_status)
     VALUES
       ($1, 'Sunday Service', 0, '08:20', '10:30', 'Africa/Accra', true, 'verified'),
       ($1, 'Midweek Service', 3, '19:20', '21:00', 'Africa/Accra', true, 'verified'),
       ($1, 'Custom gathering', 0, '08:20', '10:30', 'Africa/Accra', true, 'verified')`,
    [branchId],
  );

  const integration = MIGRATIONS.find((migration) => migration.name === "019_service_and_visitor_integration");
  assert.ok(integration);
  await pg.exec(integration.sql);
  // The migration is deliberately safe to retry.
  await pg.exec(integration.sql);

  const rows = await pg.query<{ label: string; day: number; start: string; end: string }>(
    `SELECT label, day_of_week AS day,
            to_char(start_time, 'HH24:MI') AS start, to_char(end_time, 'HH24:MI') AS end
       FROM service_times WHERE branch_id = $1 ORDER BY label`,
    [branchId],
  );
  assert.deepEqual(rows.rows, [
    { label: "Custom gathering", day: 0, start: "08:20", end: "10:30" },
    { label: "Midweek Service", day: 4, start: "19:20", end: "21:00" },
    { label: "Sunday Service", day: 1, start: "08:20", end: "10:30" },
  ]);
});

function registrationStore(pg: PGlite): VisitRequestRegistrationStore {
  return {
    query: async <T,>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> => {
      const result = await pg.query(sql, [...params]);
      return result.rows as T[];
    },
  };
}

async function applyIntegration(pg: PGlite): Promise<void> {
  const integration = MIGRATIONS.find((migration) => migration.name === "019_service_and_visitor_integration");
  assert.ok(integration);
  await pg.exec(integration.sql);
}

test("staff registration records actual attendance without creating a member account", async (t) => {
  const pg = await openBeforeIntegration();
  t.after(() => pg.close());
  await applyIntegration(pg);
  const staff = await pg.query<{ id: string }>(
    `INSERT INTO profiles (email, password_hash, full_name, role)
     VALUES ('staff@example.test', 'not-a-password', 'Staff Reviewer', 'membership_admin') RETURNING id`,
  );
  const request = await pg.query<{ id: string }>(
    `INSERT INTO visit_requests
       (full_name, email, consent_follow_up, contact_preference, service_label)
     VALUES ('Synthetic Visitor', 'visitor@example.test', false, 'none', 'Sunday Morning Service') RETURNING id`,
  );
  const store = registrationStore(pg);
  const input = {
    requestId: request.rows[0]!.id,
    actualFirstVisitOn: "2026-12-28",
    createdBy: staff.rows[0]!.id,
    today: "2026-12-28",
    store,
  };

  const first = await registerVisitRequestRecord(input);
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.returnVisitRecorded, false);
  const second = await registerVisitRequestRecord(input);
  assert.deepEqual(second, { ...first, alreadyLinked: true });

  const saved = await pg.query<{
    visitors: number;
    visits: number;
    profiles: number;
    linked: string | null;
    status: string;
    consent: boolean;
  }>(
    `SELECT (SELECT count(*)::int FROM visitor_records) AS visitors,
            (SELECT count(*)::int FROM visitor_visits) AS visits,
            (SELECT count(*)::int FROM profiles) AS profiles,
            r.visitor_record_id AS linked, r.status,
            v.consent_follow_up AS consent
       FROM visit_requests r LEFT JOIN visitor_records v ON v.id = r.visitor_record_id
      WHERE r.id = $1`,
    [request.rows[0]!.id],
  );
  assert.deepEqual(saved.rows[0], {
    visitors: 1,
    visits: 0,
    profiles: 1,
    linked: first.visitorId,
    status: "registered",
    consent: false,
  });
});

test("linking to an existing card records the supplied return visit", async (t) => {
  const pg = await openBeforeIntegration();
  t.after(() => pg.close());
  await applyIntegration(pg);
  const staff = await pg.query<{ id: string }>(
    `INSERT INTO profiles (email, password_hash, full_name)
     VALUES ('staff@example.test', 'not-a-password', 'Staff Reviewer') RETURNING id`,
  );
  const visitor = await pg.query<{ id: string }>(
    `INSERT INTO visitor_records (full_name, email, first_visit_on)
     VALUES ('Existing Visitor', 'existing@example.test', '2026-12-20') RETURNING id`,
  );
  const request = await pg.query<{ id: string }>(
    `INSERT INTO visit_requests (full_name, email, service_label)
     VALUES ('Existing Visitor', 'existing@example.test', 'Wednesday Midweek Service') RETURNING id`,
  );
  const result = await registerVisitRequestRecord({
    requestId: request.rows[0]!.id,
    actualFirstVisitOn: "2026-12-27",
    createdBy: staff.rows[0]!.id,
    today: "2026-12-28",
    store: registrationStore(pg),
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.visitorId, visitor.rows[0]!.id);
  assert.equal(result.returnVisitRecorded, true);
  const saved = await pg.query<{ visits: number; visitors: number; visitedOn: string }>(
    `SELECT (SELECT count(*)::int FROM visitor_visits WHERE visitor_id = $1) AS visits,
            (SELECT count(*)::int FROM visitor_records) AS visitors,
            to_char((SELECT visited_on FROM visitor_visits WHERE visitor_id = $1), 'YYYY-MM-DD') AS "visitedOn"`,
    [visitor.rows[0]!.id],
  );
  assert.deepEqual(saved.rows[0], { visits: 1, visitors: 1, visitedOn: "2026-12-27" });
});

test("an earlier date matching an existing card is refused without a write", async (t) => {
  const pg = await openBeforeIntegration();
  t.after(() => pg.close());
  await applyIntegration(pg);
  const staff = await pg.query<{ id: string }>(
    `INSERT INTO profiles (email, password_hash, full_name)
     VALUES ('staff@example.test', 'not-a-password', 'Staff Reviewer') RETURNING id`,
  );
  await pg.query(
    `INSERT INTO visitor_records (full_name, email, first_visit_on)
     VALUES ('Existing Visitor', 'existing@example.test', '2026-12-20')`,
  );
  const request = await pg.query<{ id: string }>(
    `INSERT INTO visit_requests (full_name, email) VALUES ('Existing Visitor', 'existing@example.test') RETURNING id`,
  );
  const result = await registerVisitRequestRecord({
    requestId: request.rows[0]!.id,
    actualFirstVisitOn: "2026-12-19",
    createdBy: staff.rows[0]!.id,
    today: "2026-12-28",
    store: registrationStore(pg),
  });
  assert.equal(result.ok, false);
  const saved = await pg.query<{ visits: number; linked: string | null }>(
    `SELECT (SELECT count(*)::int FROM visitor_visits) AS visits,
            (SELECT visitor_record_id FROM visit_requests WHERE id = $1) AS linked`,
    [request.rows[0]!.id],
  );
  assert.deepEqual(saved.rows[0], { visits: 0, linked: null });
});

test("019 enforces contact preference and follow-up consent together", async (t) => {
  const pg = await openBeforeIntegration();
  t.after(() => pg.close());
  await applyIntegration(pg);
  await assert.rejects(
    pg.query(
      `INSERT INTO visit_requests (full_name, consent_follow_up, contact_preference)
       VALUES ('No Consent Contact', false, 'whatsapp')`,
    ),
  );
  await assert.rejects(
    pg.query(
      `INSERT INTO visit_requests (full_name, consent_follow_up, contact_preference)
       VALUES ('Contradictory Consent', true, 'none')`,
    ),
  );
  await pg.query(
    `INSERT INTO visit_requests (full_name, consent_follow_up, contact_preference)
     VALUES ('Consented Contact', true, 'email')`,
  );
  const saved = await pg.query<{ count: number }>("SELECT count(*)::int AS count FROM visit_requests");
  assert.equal(saved.rows[0]?.count, 1);
});

test("019 adds consent and register-link fields without creating a member or attendance", async (t) => {
  const pg = await openBeforeIntegration();
  t.after(() => pg.close());
  const integration = MIGRATIONS.find((migration) => migration.name === "019_service_and_visitor_integration");
  assert.ok(integration);
  await pg.exec(integration.sql);

  const request = await pg.query<{ id: string }>(
    `INSERT INTO visit_requests (full_name, email, consent_follow_up, contact_preference)
     VALUES ('Synthetic Visitor', 'visitor@example.test', true, 'whatsapp') RETURNING id`,
  );
  const visitor = await pg.query<{ id: string }>(
    `INSERT INTO visitor_records (full_name, first_visit_on, consent_follow_up)
     VALUES ('Synthetic Visitor', '2026-12-28', true) RETURNING id`,
  );
  await pg.query(
    "UPDATE visit_requests SET visitor_record_id = $2, status = 'registered' WHERE id = $1",
    [request.rows[0]!.id, visitor.rows[0]!.id],
  );
  const saved = await pg.query<{ consent: boolean; preference: string; linked: string | null; profiles: number; attendance: number }>(
    `SELECT r.consent_follow_up AS consent, r.contact_preference AS preference,
            r.visitor_record_id AS linked,
            (SELECT count(*)::int FROM profiles) AS profiles,
            (SELECT count(*)::int FROM attendance_records) AS attendance
       FROM visit_requests r WHERE r.id = $1`,
    [request.rows[0]!.id],
  );
  assert.deepEqual(saved.rows[0], {
    consent: true,
    preference: "whatsapp",
    linked: visitor.rows[0]!.id,
    profiles: 0,
    attendance: 0,
  });
});
