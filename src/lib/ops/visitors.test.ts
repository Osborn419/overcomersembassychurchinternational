/**
 * Visitor register and follow-up rules.
 *
 * The store is injected, so these are behavioural tests over the real functions:
 * the SQL they build, the rows they accept, and the arithmetic the dashboard
 * shows. No database is needed and none is touched.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import type { SqlValue } from "@/lib/db";
import {
  createFollowUp,
  createVisit,
  createVisitorRecord,
  findDuplicateVisitor,
  followUpState,
  listVisitors,
  normalisePhone,
  recordFollowUpOutcome,
  validateFollowUpInput,
  validateOutcome,
  validateVisitInput,
  visitorDashboard,
  visitorKind,
  type Visitor,
  type VisitorFollowUp,
  type VisitorStore,
} from "./visitors";

type Call = { sql: string; params: readonly SqlValue[] };

function fakeStore(rows: Record<string, unknown[]> = {}): VisitorStore & { calls: Call[] } {
  const calls: Call[] = [];
  return {
    calls,
    async query<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
      calls.push({ sql, params });
      for (const [needle, value] of Object.entries(rows)) {
        if (sql.includes(needle)) return value as T[];
      }
      return [] as T[];
    },
  };
}

function visitor(overrides: Partial<Visitor> = {}): Visitor {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    fullName: "Ama Mensah",
    phone: "+233 24 123 4567",
    email: "ama@example.com",
    firstVisitOn: "2026-12-06",
    gathering: "Sunday Morning Service",
    invitedBy: null,
    heardAbout: null,
    contactPreference: "either",
    consentFollowUp: true,
    followUpOwner: null,
    followUpOwnerName: null,
    followUpStatus: "new",
    followUpNote: null,
    followUpAt: null,
    convertedProfileId: null,
    createdAt: "2026-12-06T09:00:00Z",
    visitCount: 0,
    lastVisitOn: null,
    nextFollowUpOn: null,
    openFollowUps: 0,
    ...overrides,
  };
}

function followUp(overrides: Partial<VisitorFollowUp> = {}): VisitorFollowUp {
  return {
    id: "22222222-2222-2222-2222-222222222222",
    visitorId: "11111111-1111-1111-1111-111111111111",
    ownerId: null,
    ownerName: null,
    channel: "call",
    status: "pending",
    dueOn: "2026-12-10",
    completedAt: null,
    outcome: null,
    createdAt: "2026-12-06T09:00:00Z",
    ...overrides,
  };
}

/* --------------------------------------------------------- duplicate rules */

test("the same email, written differently, is the same person", async () => {
  const store = fakeStore({
    visitor_records: [{ id: "existing", fullName: "Ama Mensah", firstVisitOn: "2026-11-01" }],
  });
  const match = await findDuplicateVisitor(
    { fullName: "A. Mensah", email: "  AMA@Example.com ", phone: null, firstVisitOn: "2026-12-06" },
    store,
  );
  assert.equal(match?.id, "existing");
  assert.equal(store.calls[0].params[0], "ama@example.com", "the email is normalised before comparison");
});

test("a phone number without its country code is the same number", async () => {
  const store = fakeStore({
    visitor_records: [{ id: "existing", fullName: "Ama Mensah", firstVisitOn: "2026-11-01" }],
  });
  await findDuplicateVisitor(
    { fullName: "Ama Mensah", email: null, phone: "024 123 4567", firstVisitOn: "2026-12-06" },
    store,
  );
  assert.equal(store.calls[0].params[1], "241234567");
  assert.match(store.calls[0].sql, /regexp_replace/, "formatting is stripped before the last nine digits are compared");
});

test("with no contact details, the name and the date decide", async () => {
  const store = fakeStore({ visitor_records: [] });
  await findDuplicateVisitor(
    { fullName: "Kofi Boateng", email: null, phone: null, firstVisitOn: "2026-12-06" },
    store,
  );
  assert.match(store.calls[0].sql, /lower\(full_name\) = lower\(\$1\)/);
  assert.match(store.calls[0].sql, /first_visit_on = \$2::date/);
});

test("normalisePhone keeps the last nine digits and nothing else", () => {
  assert.equal(normalisePhone("+233 24 123 4567"), "241234567");
  assert.equal(normalisePhone("024-123-4567"), "241234567");
  assert.equal(normalisePhone(null), "");
});

/* ------------------------------------------------------------ record writes */

test("a new visitor stores the preference, the source and the consent as given", async () => {
  const store = fakeStore({ "INSERT INTO visitor_records": [{ id: "new-id" }] });
  await createVisitorRecord(
    {
      fullName: "  Ama Mensah  ",
      phone: " +233 24 123 4567 ",
      email: "ama@example.com",
      firstVisitOn: "2026-12-06",
      gathering: "Sunday Morning Service",
      invitedBy: "Esi",
      heardAbout: "A friend",
      contactPreference: "whatsapp",
      consentFollowUp: true,
      createdBy: "staff-1",
    },
    store,
  );
  assert.deepEqual(store.calls[0].params, [
    "Ama Mensah",
    "+233 24 123 4567",
    "ama@example.com",
    "2026-12-06",
    "Sunday Morning Service",
    "Esi",
    "A friend",
    "whatsapp",
    true,
    "staff-1",
  ]);
});

test("an unknown preference falls back to 'either' rather than failing the insert", async () => {
  const store = fakeStore({ "INSERT INTO visitor_records": [{ id: "new-id" }] });
  await createVisitorRecord(
    {
      fullName: "Kofi Boateng",
      firstVisitOn: "2026-12-06",
      consentFollowUp: false,
      contactPreference: "carrier-pigeon",
      createdBy: null,
    },
    store,
  );
  assert.equal(store.calls[0].params[7], "either");
  assert.equal(store.calls[0].params[9], null);
});

test("logging the same visit twice creates one row, and says so", async () => {
  const first = fakeStore({ "INSERT INTO visitor_visits": [{ id: "visit-1" }] });
  assert.deepEqual(await createVisit({ visitorId: "v1", visitedOn: "2026-12-13", createdBy: "staff-1" }, first), {
    created: true,
    id: "visit-1",
  });
  assert.match(first.calls[0].sql, /ON CONFLICT \(visitor_id, visited_on\) DO NOTHING/);

  const second = fakeStore({ "INSERT INTO visitor_visits": [] });
  assert.deepEqual(await createVisit({ visitorId: "v1", visitedOn: "2026-12-13", createdBy: "staff-1" }, second), {
    created: false,
    id: null,
  });
});

/* ---------------------------------------------------------- follow-up rules */

test("a follow-up is created pending, with its owner, channel and due date", async () => {
  const store = fakeStore({ "INSERT INTO visitor_follow_ups": [{ id: "fu-1" }] });
  await createFollowUp(
    { visitorId: "v1", ownerId: "staff-2", channel: "whatsapp", dueOn: "2026-12-10", note: "Call after church", createdBy: "staff-1" },
    store,
  );
  assert.deepEqual(store.calls[0].params, ["v1", "staff-2", "whatsapp", "2026-12-10", "Call after church", "staff-1"]);
});

test("completing stamps the time once; reopening clears it", async () => {
  const store = fakeStore({ "UPDATE visitor_follow_ups": [{ id: "fu-1" }] });
  await recordFollowUpOutcome({ id: "fu-1", status: "completed", outcome: "Prayed with her; coming again" }, store);
  assert.match(store.calls[0].sql, /CASE WHEN \$2 = 'completed' THEN COALESCE\(completed_at, now\(\)\) ELSE NULL END/);
  assert.equal(store.calls[0].params[1], "completed");
});

test("an outcome that does not exist is reported, not silently accepted", async () => {
  const store = fakeStore({ "UPDATE visitor_follow_ups": [] });
  assert.equal(await recordFollowUpOutcome({ id: "missing", status: "completed", outcome: "x" }, store), false);
});

test("overdue, due today, upcoming, undated and done are distinguished", () => {
  const today = "2026-12-10";
  assert.equal(followUpState(followUp({ dueOn: "2026-12-09" }), today), "overdue");
  assert.equal(followUpState(followUp({ dueOn: "2026-12-10" }), today), "due-today");
  assert.equal(followUpState(followUp({ dueOn: "2026-12-11" }), today), "upcoming");
  assert.equal(followUpState(followUp({ dueOn: null }), today), "undated");
  assert.equal(followUpState(followUp({ dueOn: "2026-12-01", status: "completed" }), today), "done");
  assert.equal(followUpState(followUp({ dueOn: null, status: "completed" }), today), "done");
});

test("a completed follow-up is never counted as overdue", () => {
  const dash = visitorDashboard([visitor()], [followUp({ dueOn: "2020-01-01", status: "completed" })], "2026-12-10");
  assert.equal(dash.overdueFollowUps, 0);
  assert.equal(dash.completedFollowUps, 1);
});

/* ------------------------------------------------------------------ input */

test("a visit date must be a real calendar date, not just eight digits", () => {
  assert.deepEqual(validateVisitInput({ visitedOn: "2026-12-13" }), {});
  assert.ok(validateVisitInput({ visitedOn: "2026-02-30" }).visitedOn, "February has no 30th");
  assert.ok(validateVisitInput({ visitedOn: "13/12/2026" }).visitedOn);
  assert.ok(validateVisitInput({ visitedOn: "2026-12-13", note: "x".repeat(501) }).note);
});

test("a follow-up needs a known channel and a real date", () => {
  assert.deepEqual(validateFollowUpInput({ channel: "call", dueOn: "2026-12-10" }), {});
  assert.ok(validateFollowUpInput({ channel: "telepathy" }).channel);
  assert.ok(validateFollowUpInput({ channel: "call", dueOn: "2026-13-01" }).dueOn);
  assert.deepEqual(validateFollowUpInput({ channel: "email", dueOn: null }), {}, "a date is optional");
});

test("completing without an outcome is refused", () => {
  assert.ok(validateOutcome({ status: "completed", outcome: "  " }).outcome);
  assert.deepEqual(validateOutcome({ status: "completed", outcome: "Reached her" }), {});
  assert.deepEqual(validateOutcome({ status: "contacted", outcome: null }), {}, "contacted needs no outcome");
  assert.ok(validateOutcome({ status: "finished" }).status);
});

/* -------------------------------------------------------------- dashboard */

test("first-time and returning are decided by logged visits", () => {
  assert.equal(visitorKind(visitor({ visitCount: 0 })), "first-time");
  assert.equal(visitorKind(visitor({ visitCount: 2 })), "returning");
});

test("the dashboard counts what the lists underneath it contain", () => {
  const rows = [
    visitor({ id: "a", firstVisitOn: "2026-12-06", visitCount: 0, consentFollowUp: true }),
    visitor({ id: "b", firstVisitOn: "2026-09-01", visitCount: 3, lastVisitOn: "2026-12-07", consentFollowUp: true }),
    visitor({ id: "c", firstVisitOn: "2026-03-02", visitCount: 0, consentFollowUp: false }),
  ];
  const tasks = [
    followUp({ id: "f1", status: "pending", dueOn: "2026-12-01" }),
    followUp({ id: "f2", status: "contacted", dueOn: "2026-12-12" }),
    followUp({ id: "f3", status: "completed", dueOn: "2026-11-20" }),
    followUp({ id: "f4", status: "pending", dueOn: null }),
  ];
  const dash = visitorDashboard(rows, tasks, "2026-12-10");

  assert.equal(dash.total, 3);
  assert.equal(dash.firstTime, 2);
  assert.equal(dash.returning, 1);
  assert.equal(dash.recent, 2, "12-06 and the 12-07 return visit are inside 30 days");
  assert.equal(dash.pendingFollowUps, 3, "pending and contacted are both still open");
  assert.equal(dash.contactedFollowUps, 1);
  assert.equal(dash.overdueFollowUps, 1, "only the dated, unfinished one counts");
  assert.equal(dash.completedFollowUps, 1);
  assert.equal(dash.completionRate, 25);
  assert.equal(dash.withoutConsent, 1);
});

test("an empty register is all zeroes, not NaN", () => {
  const dash = visitorDashboard([], [], "2026-12-10");
  assert.equal(dash.completionRate, 0);
  assert.equal(dash.recent, 0);
  assert.equal(dash.total, 0);
});

/* ------------------------------------------------------------------ lists */

test("search covers the name, the phone and the email", async () => {
  const store = fakeStore({ "FROM visitor_records v": [] });
  await listVisitors({ search: "ama", limit: 20 }, store);
  const sql = store.calls[0].sql;
  assert.match(sql, /full_name ILIKE \$1/);
  assert.match(sql, /COALESCE\(v\.phone, ''\) ILIKE \$1/);
  assert.match(sql, /COALESCE\(v\.email, ''\) ILIKE \$1/);
  assert.deepEqual(store.calls[0].params, ["%ama%", 20]);
});

test("the overdue filter compares against the date given, not the clock", async () => {
  const store = fakeStore({ "FROM visitor_records v": [] });
  await listVisitors({ filter: "overdue", overdueOn: "2026-12-10" }, store);
  assert.match(store.calls[0].sql, /f\.due_on < \$1::date/);
  assert.match(store.calls[0].sql, /f\.status <> 'completed'/);
  assert.deepEqual(store.calls[0].params, ["2026-12-10", 100]);
});

test("returning and first-time are sub-queries on the visits table", async () => {
  const returning = fakeStore({ "FROM visitor_records v": [] });
  await listVisitors({ filter: "returning" }, returning);
  assert.match(returning.calls[0].sql, /EXISTS \(SELECT 1 FROM visitor_visits/);

  const firstTime = fakeStore({ "FROM visitor_records v": [] });
  await listVisitors({ filter: "first-time" }, firstTime);
  assert.match(firstTime.calls[0].sql, /NOT EXISTS \(SELECT 1 FROM visitor_visits/);
});

test("the page size is clamped, so one request cannot ask for the whole table", async () => {
  const big = fakeStore({ "FROM visitor_records v": [] });
  await listVisitors({ limit: 5000 }, big);
  assert.equal(big.calls[0].params.at(-1), 500);

  const tiny = fakeStore({ "FROM visitor_records v": [] });
  await listVisitors({ limit: 0 }, tiny);
  assert.equal(tiny.calls[0].params.at(-1), 1);
});

test("an unknown status is ignored rather than injected into the query", async () => {
  const store = fakeStore({ "FROM visitor_records v": [] });
  await listVisitors({ status: "'; DROP TABLE visitor_records; --" }, store);
  assert.doesNotMatch(store.calls[0].sql, /DROP/i);
  assert.doesNotMatch(store.calls[0].sql, /follow_up_status = \$1/);
});
