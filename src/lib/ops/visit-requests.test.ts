import { test } from "node:test";
import assert from "node:assert/strict";
import type { SqlValue } from "@/lib/db";
import {
  getVisitRequest,
  listVisitRequests,
  validateVisitRequestInput,
  visitorInputFromRequest,
  type VisitRequest,
  type VisitRequestStore,
} from "./visit-requests";

function store(rows: Record<string, unknown[]> = {}) {
  const calls: { sql: string; params: readonly SqlValue[] }[] = [];
  const api: VisitRequestStore & { calls: typeof calls } = {
    calls,
    async query<T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
      calls.push({ sql, params });
      for (const [needle, value] of Object.entries(rows)) {
        if (sql.includes(needle)) return value as T[];
      }
      return [] as T[];
    },
  };
  return api;
}

const request: VisitRequest = {
  id: "11111111-1111-4111-8111-111111111111",
  fullName: "Ama Mensah",
  email: "ama@example.test",
  phone: "+233 24 123 4567",
  branchId: null,
  branchName: null,
  serviceLabel: "Sunday Morning Service",
  visitDate: "2026-12-30",
  partySize: 2,
  needsPrayer: false,
  notes: null,
  status: "new",
  consentFollowUp: true,
  contactPreference: "whatsapp",
  visitorRecordId: null,
  createdAt: "2026-12-28T09:00:00Z",
};

test("public visit validation accepts a real request and rejects malformed values", () => {
  assert.deepEqual(validateVisitRequestInput({
    fullName: "Ama Mensah",
    email: "ama@example.test",
    visitDate: "2026-12-30",
    partySize: 2,
    contactPreference: "whatsapp",
  }), {});

  const errors = validateVisitRequestInput({
    fullName: "A",
    email: "not-an-email",
    visitDate: "2026-02-30",
    partySize: 0,
    branchId: "not-a-branch",
    contactPreference: "carrier-pigeon",
  });
  for (const key of ["fullName", "email", "visitDate", "partySize", "branchId", "contactPreference"]) {
    assert.ok(errors[key], key);
  }
});

test("a request without contact details cannot promise follow-up", () => {
  const errors = validateVisitRequestInput({ fullName: "Ama Mensah", consentFollowUp: true });
  assert.ok(errors.contact);
});

test("consented follow-up requires an actual contact method", () => {
  const errors = validateVisitRequestInput({
    fullName: "Ama Mensah",
    email: "ama@example.test",
    consentFollowUp: true,
    contactPreference: "none",
  });
  assert.match(errors.contactPreference ?? "", /Choose a contact method/);
});

test("a prayer contact request requires explicit follow-up consent", () => {
  const errors = validateVisitRequestInput({
    fullName: "Ama Mensah",
    email: "ama@example.test",
    needsPrayer: true,
    consentFollowUp: false,
  });
  assert.match(errors.consentFollowUp ?? "", /agree to follow-up/);
});

test("the handoff preserves consent and never turns an expected visit into attendance", () => {
  const input = visitorInputFromRequest(request, "2026-12-28");
  assert.equal(input.firstVisitOn, "2026-12-28");
  assert.equal(input.consentFollowUp, true);
  assert.equal(input.contactPreference, "whatsapp");
  assert.equal(input.gathering, "Sunday Morning Service");

  const noConsent = visitorInputFromRequest({ ...request, consentFollowUp: false }, "2026-12-28");
  assert.equal(noConsent.consentFollowUp, false);
  assert.equal(noConsent.contactPreference, "none");
});

test("request reads are scoped by status and bounded", async () => {
  const db = store({ "FROM visit_requests r": [request] });
  const rows = await listVisitRequests({ status: "new", limit: 10 }, db);
  assert.equal(rows[0]?.fullName, "Ama Mensah");
  assert.match(db.calls[0]?.sql ?? "", /r\.status = \$1/);
  assert.deepEqual(db.calls[0]?.params, ["new", 10]);

  const one = store({ "WHERE r.id = $1": [request] });
  assert.equal((await getVisitRequest(request.id, one))?.id, request.id);
  assert.deepEqual(one.calls[0]?.params, [request.id]);
});
