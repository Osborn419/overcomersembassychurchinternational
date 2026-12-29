import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSelfCheckIn, selfCheckInWindowError } from "./self-check-in";

const SESSION = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-12-28T09:00:00Z");

test("a valid self check-in keeps its status and arrival time", () => {
  const parsed = parseSelfCheckIn(
    { sessionId: SESSION, status: "late", checkedInAt: "2026-12-28T08:45:00Z" },
    NOW,
  );
  assert.deepEqual(parsed, {
    ok: true,
    value: { sessionId: SESSION, status: "late", checkedInAt: "2026-12-28T08:45:00.000Z" },
  });
});

test("malformed ids, statuses and timestamps are permanent validation errors", () => {
  for (const input of [
    { sessionId: "not-a-uuid", status: "present", checkedInAt: "2026-12-28T08:45:00Z" },
    { sessionId: SESSION, status: "absent", checkedInAt: "2026-12-28T08:45:00Z" },
    { sessionId: SESSION, status: "present", checkedInAt: "yesterday" },
    { sessionId: SESSION, status: "present" },
  ]) {
    const parsed = parseSelfCheckIn(input, NOW);
    assert.equal(parsed.ok, false);
  }
});

test("a future device clock is clamped rather than stored in the future", () => {
  const parsed = parseSelfCheckIn(
    { sessionId: SESSION, status: "present", checkedInAt: "2026-12-29T08:45:00Z" },
    NOW,
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.value.checkedInAt, NOW.toISOString());
});

test("self check-in accepts today and the fourteenth day, but not an older or future gathering", () => {
  assert.equal(selfCheckInWindowError("2026-12-28", NOW), null);
  assert.equal(selfCheckInWindowError("2026-12-14", NOW), null);
  assert.match(selfCheckInWindowError("2026-12-13", NOW) ?? "", /older/);
  assert.match(selfCheckInWindowError("2026-12-29", NOW) ?? "", /not started/);
  assert.match(selfCheckInWindowError("2026-02-30", NOW) ?? "", /not valid/);
});
