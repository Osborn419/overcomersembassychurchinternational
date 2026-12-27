/**
 * The database half of the offline queue.
 *
 * The queue in the browser can be replayed any number of times — after a timeout
 * that actually succeeded, after a reload, after the member taps twice. The promise
 * that this is safe rests on one index:
 *
 *   attendance_records_member_once  UNIQUE (session_id, profile_id)
 *                                   WHERE profile_id IS NOT NULL
 *
 * These tests apply the real migrations and prove the index does what the action
 * relies on: the second insert of the same member for the same gathering adds no
 * row, and guests (who have no profile) are not constrained by it, because several
 * visitors can be recorded with a null profile.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "@/lib/db/schema";

async function openDatabase(): Promise<PGlite> {
  const pg = await PGlite.create();
  for (const migration of MIGRATIONS) {
    await pg.exec(migration.sql);
  }
  return pg;
}

async function seed(pg: PGlite) {
  await pg.query(
    `INSERT INTO profiles (id, email, password_hash, full_name, role)
     VALUES ('11111111-1111-4111-8111-111111111111', 'member@example.invalid', 'x', 'Synthetic Member', 'member')`,
  );
  await pg.query(
    `INSERT INTO attendance_sessions (id, kind, title, occurs_on)
     VALUES ('22222222-2222-4222-8222-222222222222', 'service', 'Sunday service', '2026-12-20')`,
  );
}

const insertCheckIn = `INSERT INTO attendance_records
    (session_id, profile_id, display_name, status, is_guest, checked_in_at, recorded_by, note)
  VALUES ($1, $2, $3, 'present', false, '2026-12-20T08:30:00Z', $2, 'Self check-in')
  ON CONFLICT DO NOTHING
  RETURNING id`;

test("replaying a check-in adds no second record", async (t) => {
  const pg = await openDatabase();
  t.after(() => pg.close());
  await seed(pg);

  const sessionId = "22222222-2222-4222-8222-222222222222";
  const profileId = "11111111-1111-4111-8111-111111111111";

  const first = await pg.query(insertCheckIn, [sessionId, profileId, "Synthetic Member"]);
  const second = await pg.query(insertCheckIn, [sessionId, profileId, "Synthetic Member"]);

  assert.equal(first.rows.length, 1, "the first insert records the member");
  assert.equal(second.rows.length, 0, "the second is a no-op, which the action reports as duplicate");

  const count = await pg.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM attendance_records WHERE session_id = $1",
    [sessionId],
  );
  assert.equal(count.rows[0]?.n, 1);
});

test("guests are not deduplicated against each other", async (t) => {
  const pg = await openDatabase();
  t.after(() => pg.close());
  await seed(pg);

  const sessionId = "22222222-2222-4222-8222-222222222222";
  for (const name of ["First Visitor", "Second Visitor"]) {
    await pg.query(
      `INSERT INTO attendance_records (session_id, profile_id, display_name, status, is_guest)
       VALUES ($1, NULL, $2, 'present', true)`,
      [sessionId, name],
    );
  }

  const count = await pg.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM attendance_records WHERE session_id = $1",
    [sessionId],
  );
  assert.equal(count.rows[0]?.n, 2, "two visitors with no profile are two records");
});

test("a different session for the same member is a different record", async (t) => {
  const pg = await openDatabase();
  t.after(() => pg.close());
  await seed(pg);

  const profileId = "11111111-1111-4111-8111-111111111111";
  await pg.query(
    `INSERT INTO attendance_sessions (id, kind, title, occurs_on)
     VALUES ('33333333-3333-4333-8333-333333333333', 'service', 'Wednesday service', '2026-12-23')`,
  );

  await pg.query(insertCheckIn, ["22222222-2222-4222-8222-222222222222", profileId, "Synthetic Member"]);
  await pg.query(insertCheckIn, ["33333333-3333-4333-8333-333333333333", profileId, "Synthetic Member"]);

  const count = await pg.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM attendance_records WHERE profile_id = $1",
    [profileId],
  );
  assert.equal(count.rows[0]?.n, 2);
});

test("an unknown session is refused by the foreign key, not stored", async (t) => {
  const pg = await openDatabase();
  t.after(() => pg.close());
  await seed(pg);

  await assert.rejects(
    pg.query(insertCheckIn, [
      "99999999-9999-4999-8999-999999999999",
      "11111111-1111-4111-8111-111111111111",
      "Synthetic Member",
    ]),
    /foreign key|violates/i,
  );
});

test("the status set the action allows is the set the database allows", async (t) => {
  const pg = await openDatabase();
  t.after(() => pg.close());
  await seed(pg);

  await assert.rejects(
    pg.query(
      `INSERT INTO attendance_records (session_id, profile_id, display_name, status)
       VALUES ('22222222-2222-4222-8222-222222222222', NULL, 'Someone', 'maybe')`,
    ),
    /check constraint|violates/i,
  );
});
