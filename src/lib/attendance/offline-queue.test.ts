/**
 * The offline queue earns its place only if it never loses a check-in and never
 * reports success it did not get. These tests hold it to that.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OfflineQueue,
  browserStorage,
  checkInKey,
  memoryStorage,
  type SubmitBatch,
  type SubmitOutcome,
} from "@/lib/attendance/offline-queue";

const at = (iso: string) => () => new Date(iso);

test("a check-in is queued once and a second attempt is refused as a duplicate", async () => {
  const queue = new OfflineQueue(memoryStorage(), { now: at("2026-12-25T09:00:00Z") });

  const first = await queue.enqueue({ sessionId: "session-a" });
  assert.equal(first.queued, true);

  const second = await queue.enqueue({ sessionId: "session-a" });
  assert.equal(second.queued, false);
  if (!second.queued) assert.equal(second.reason, "duplicate");

  assert.equal(await queue.size(), 1);
});

test("the idempotency key is the session, so a reload cannot create a second key", async () => {
  const storage = memoryStorage();
  const queue = new OfflineQueue(storage);

  await queue.enqueue({ sessionId: "session-a" });
  const items = await queue.pending();

  assert.equal(items[0]?.id, checkInKey("session-a"));
  assert.equal(items[0]?.id, "session:session-a");
});

test("a full queue refuses new items instead of dropping old ones", async () => {
  const queue = new OfflineQueue(memoryStorage(), { limit: 2, now: at("2026-12-25T09:00:00Z") });

  assert.equal((await queue.enqueue({ sessionId: "s1" })).queued, true);
  assert.equal((await queue.enqueue({ sessionId: "s2" })).queued, true);
  const third = await queue.enqueue({ sessionId: "s3" });

  assert.equal(third.queued, false);
  if (!third.queued) assert.equal(third.reason, "full");

  const items = await queue.pending();
  assert.deepEqual(items.map((item) => item.sessionId), ["s1", "s2"]);
});

test("malformed input is refused, not stored", async () => {
  const queue = new OfflineQueue(memoryStorage());

  assert.equal((await queue.enqueue({ sessionId: "" })).queued, false);
  assert.equal((await queue.enqueue({ sessionId: "s1", checkedInAt: "yesterday" })).queued, false);
  assert.equal(
    (await queue.enqueue({ sessionId: "s1", status: "absent" as never })).queued,
    false,
  );
  assert.equal(await queue.size(), 0);
});

test("a successful sync empties the queue and counts the records", async () => {
  const queue = new OfflineQueue(memoryStorage(), { now: at("2026-12-25T09:00:00Z") });
  await queue.enqueue({ sessionId: "s1" });
  await queue.enqueue({ sessionId: "s2", status: "late" });

  const submit: SubmitBatch = async (items) =>
    items.map((item) => ({ id: item.id, outcome: "recorded" }));

  const summary = await queue.sync(submit);

  assert.deepEqual(
    { recorded: summary.recorded, pending: summary.pending, stoppedBy: summary.stoppedBy },
    { recorded: 2, pending: 0, stoppedBy: "none" },
  );
});

test("a duplicate outcome clears the item without being counted as recorded", async () => {
  const queue = new OfflineQueue(memoryStorage(), { now: at("2026-12-25T09:00:00Z") });
  await queue.enqueue({ sessionId: "s1" });

  const submit: SubmitBatch = async (items) =>
    items.map((item) => ({ id: item.id, outcome: "duplicate" }));

  const summary = await queue.sync(submit);

  assert.equal(summary.recorded, 0);
  assert.equal(summary.duplicates, 1);
  assert.equal(summary.pending, 0);
});

test("a rejection leaves the queue and is reported with its reason", async () => {
  const queue = new OfflineQueue(memoryStorage(), { now: at("2026-12-25T09:00:00Z") });
  await queue.enqueue({ sessionId: "s1" });

  const submit: SubmitBatch = async (items): Promise<SubmitOutcome[]> =>
    items.map((item) => ({
      id: item.id,
      outcome: "rejected",
      message: "That gathering is not in the register.",
    }));

  const summary = await queue.sync(submit);

  assert.equal(summary.pending, 1, "a rejected check-in is retained for review");
  assert.equal((await queue.pending())[0]?.needsAttention, true);
  assert.equal(summary.rejected.length, 1);
  assert.match(summary.rejected[0]?.message ?? "", /not in the register/);

  await queue.discard(checkInKey("s1"));
  assert.equal(await queue.pending().then((items) => items.length), 0);
});

test("a network failure keeps every item, counts the attempt and stops", async () => {
  const queue = new OfflineQueue(memoryStorage(), {
    now: at("2026-12-25T09:00:00Z"),
    batchSize: 2,
  });
  await queue.enqueue({ sessionId: "s1" });
  await queue.enqueue({ sessionId: "s2" });
  await queue.enqueue({ sessionId: "s3" });

  let calls = 0;
  const submit: SubmitBatch = async () => {
    calls += 1;
    throw new Error("offline");
  };

  const summary = await queue.sync(submit);

  assert.equal(calls, 1, "the sync stops after the first failed batch");
  assert.equal(summary.stoppedBy, "network");
  assert.equal(summary.recorded, 0);

  const items = await queue.pending();
  assert.equal(items.length, 3);

  /*
   * Only the batch that was actually sent carries an attempt. The third item was
   * never transmitted, so marking it would misreport a failure it did not have.
   */
  const attempted = items.filter((item) => item.attempts === 1);
  const untouched = items.filter((item) => item.attempts === 0);
  assert.equal(attempted.length, 2);
  assert.equal(untouched.length, 1);
  assert.equal(untouched[0]?.sessionId, "s3");
  assert.ok(attempted.every((item) => item.lastError === "offline"));
});

test("after maxAttempts an item is kept, marked for attention, and no longer retried", async () => {
  const queue = new OfflineQueue(memoryStorage(), {
    now: at("2026-12-25T09:00:00Z"),
    maxAttempts: 2,
  });
  await queue.enqueue({ sessionId: "s1" });

  const failing: SubmitBatch = async () => {
    throw new Error("offline");
  };

  await queue.sync(failing);
  await queue.sync(failing);

  let called = false;
  const summary = await queue.sync(async () => {
    called = true;
    return [];
  });

  assert.equal(called, false, "an item needing attention is not sent again");
  assert.equal(summary.needsAttention, 1);
  assert.equal(summary.pending, 1, "and it is not thrown away");
});

test("a partial answer keeps the items the server did not speak about", async () => {
  const queue = new OfflineQueue(memoryStorage(), { now: at("2026-12-25T09:00:00Z") });
  await queue.enqueue({ sessionId: "s1" });
  await queue.enqueue({ sessionId: "s2" });

  const submit: SubmitBatch = async (items) => [
    { id: items[0]!.id, outcome: "recorded" },
    /* nothing said about the second */
  ];

  const summary = await queue.sync(submit);
  const remaining = await queue.pending();

  assert.equal(summary.recorded, 1);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0]?.sessionId, "s2");
  assert.equal(remaining[0]?.attempts, 1);
});

test("the queue survives a reload because it is the storage that holds it", async () => {
  const storage = memoryStorage();
  const first = new OfflineQueue(storage, { now: at("2026-12-25T09:00:00Z") });
  await first.enqueue({ sessionId: "s1" });

  const afterReload = new OfflineQueue(storage);
  const items = await afterReload.pending();

  assert.equal(items.length, 1);
  assert.equal(items[0]?.sessionId, "s1");
});

test("discard removes exactly one item", async () => {
  const queue = new OfflineQueue(memoryStorage(), { now: at("2026-12-25T09:00:00Z") });
  await queue.enqueue({ sessionId: "s1" });
  await queue.enqueue({ sessionId: "s2" });

  await queue.discard(checkInKey("s1"));

  const items = await queue.pending();
  assert.deepEqual(items.map((item) => item.sessionId), ["s2"]);
});


test("a failed sync is retained with retry state rather than silently forgotten", async () => {
  const queue = new OfflineQueue(memoryStorage());
  assert.equal((await queue.enqueue({ sessionId: "s1" })).queued, true);
  const result = await queue.sync(async () => {
    throw new Error("offline");
  });
  assert.equal(result.recorded, 0);
  assert.equal(result.stoppedBy, "network");
  assert.equal(result.pending, 1);
  assert.equal((await queue.pending())[0]?.lastError, "offline");
});

test("a rejected check-in can be explicitly retried and discarded", async () => {
  const queue = new OfflineQueue(memoryStorage());
  await queue.enqueue({ sessionId: "s1" });
  const result = await queue.sync(async () => [
    { id: "session:s1", outcome: "rejected", message: "The register is closed." },
  ]);
  assert.equal(result.rejected.length, 1);
  assert.equal(result.pending, 1);
  assert.equal(await queue.retry("session:s1"), true);
  assert.equal((await queue.pending())[0]?.needsAttention, false);
  await queue.discard("session:s1");
  assert.equal(await queue.pending().then((items) => items.length), 0);
});

test("malformed saved data is an error and remains untouched", async () => {
  const values = new Map<string, string>([["test-queue", "not json"]]);
  await withLocalStorage(
    { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    async () => {
      const storage = browserStorage("test-queue");
      await assert.rejects(storage.load(), /could not be read/);
      assert.equal(values.get("test-queue"), "not json");
      values.set("test-queue", JSON.stringify([{ id: "broken" }]));
      await assert.rejects(storage.load(), /damaged/);
      assert.match(values.get("test-queue") ?? "", /broken/);
    },
  );
});

test("an unavailable or full browser store does not look like an empty queue", async () => {
  await withLocalStorage(
    {
      getItem() { throw new Error("denied"); },
      setItem() { throw new Error("full"); },
    },
    async () => {
      const storage = browserStorage();
      await assert.rejects(storage.load(), /could not read/);
      await assert.rejects(storage.save([]), /could not save/);
    },
  );
});

async function withLocalStorage(
  value: { getItem(key: string): string | null; setItem(key: string, value: string): unknown },
  run: () => Promise<void>,
) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value });
  try {
    await run();
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
}
