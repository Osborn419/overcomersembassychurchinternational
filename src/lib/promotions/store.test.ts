import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { MIGRATIONS } from "@/lib/db/schema";
import type { Queryable, SqlValue } from "@/lib/db";
import {
  permissionsForRole,
  type Actor,
  type RoleKey,
} from "@/lib/rbac";
import {
  campaignState,
  placementConflicts,
  safePromotionDestination,
  scheduleDate,
  validateCampaignInput,
  type PromotionCampaignInput,
} from "@/lib/promotions/model";
import {
  archivePromotionCampaign,
  approvePromotionCampaign,
  listActivePromotions,
  listPromotionCampaigns,
  rejectPromotionCampaign,
  savePromotionCampaign,
} from "@/lib/promotions/store";

const EVENTS_ID = "11111111-1111-4111-8111-111111111111";
const SUPER_ID = "22222222-2222-4222-8222-222222222222";
const ASSET_ID = "33333333-3333-4333-8333-333333333333";

async function freshDb(): Promise<{ db: Queryable; close: () => Promise<void> }> {
  const pglite = await PGlite.create();
  const db: Queryable = {
    async query<T = Record<string, unknown>>(sql: string, params?: readonly SqlValue[]) {
      const result = await pglite.query<T>(sql, params as unknown[] | undefined);
      return result.rows as T[];
    },
    async exec(sql: string) {
      await pglite.exec(sql);
    },
  };
  for (const migration of MIGRATIONS) await db.exec(migration.sql);
  return { db, close: async () => pglite.close() };
}

function actor(role: RoleKey, id: string): Actor {
  return {
    id,
    email: `${role}@example.invalid`,
    fullName: `Test ${role}`,
    role,
    status: "active",
    branchId: null,
    leaderboardConsent: false,
    mfaEnabled: true,
    mustChangePassword: false,
    permissions: permissionsForRole(role),
  };
}

async function profile(db: Queryable, id: string, role: RoleKey): Promise<void> {
  await db.query(
    `INSERT INTO profiles (id, email, password_hash, full_name, role, status, mfa_enabled)
     VALUES ($1, $2, 'not-a-real-password', $3, $4, 'active', true)`,
    [id, `${role}@example.invalid`, `Test ${role}`, role],
  );
}

async function image(db: Queryable): Promise<void> {
  const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 1)]);
  await db.query(
    `INSERT INTO media_assets (id, filename, mime_type, kind, byte_size, checksum, bytes)
     VALUES ($1, 'campaign.jpg', 'image/jpeg', 'image', $2, 'campaign-checksum', $3)`,
    [ASSET_ID, bytes.length, bytes],
  );
}

function input(overrides: Partial<PromotionCampaignInput> = {}): PromotionCampaignInput {
  return {
    title: "Harvest Night",
    description: "A campaign for the harvest night programme.",
    destinationUrl: "/events/harvest-night",
    mediaAssetId: ASSET_ID,
    startsAt: "2026-12-28T10:00:00Z",
    endsAt: "2026-12-28T14:00:00Z",
    placements: [{ slot: "homepage_hero", position: 0 }],
    ...overrides,
  };
}

test("campaign validation keeps destinations, dates and slots safe", () => {
  assert.equal(safePromotionDestination("/events/harvest-night"), "/events/harvest-night");
  assert.equal(safePromotionDestination("https://example.org/visit"), "https://example.org/visit");
  assert.throws(() => safePromotionDestination("javascript:alert(1)"), /HTTPS/);
  assert.throws(() => safePromotionDestination("//example.org/phishing"), /same-site/);
  assert.equal(scheduleDate("2026-12-28T10:00"), "2026-12-28T10:00:00.000Z");
  assert.throws(
    () => validateCampaignInput(input({ startsAt: "2026-12-28T14:00:00Z", endsAt: "2026-12-28T10:00:00Z" })),
    /end must be after/,
  );
  assert.throws(() => validateCampaignInput(input({ placements: [] })), /at least one/);
});

test("placement overlap uses the campaign window and ignores disjoint schedules", () => {
  const campaign = input({ id: "campaign-a" });
  const existing = [{
    id: "campaign-b",
    title: "Existing campaign",
    startsAt: "2026-12-28T11:00:00Z",
    endsAt: "2026-12-28T12:00:00Z",
    placements: [{ slot: "homepage_hero" as const }],
  }];
  assert.deepEqual(placementConflicts(campaign, existing), ["Existing campaign"]);
  assert.deepEqual(placementConflicts(input({ id: "campaign-a", startsAt: "2026-12-28T15:00:00Z", endsAt: "2026-12-28T16:00:00Z" }), existing), []);
});

test("submission is private until Super Admin approval and the schedule controls visibility", async () => {
  const { db, close } = await freshDb();
  try {
    await profile(db, EVENTS_ID, "events_admin");
    await profile(db, SUPER_ID, "super_admin");
    await image(db);
    const events = actor("events_admin", EVENTS_ID);
    const superAdmin = actor("super_admin", SUPER_ID);
    const saved = await savePromotionCampaign(events, input(), db);
    assert.equal(saved.approvalStatus, "draft");
    assert.equal((await listPromotionCampaigns(db))[0]?.state, "draft");
    assert.equal((await listActivePromotions(null, db)).length, 0);

    await savePromotionCampaign(events, input({ id: saved.id, submit: true }), db);
    assert.equal((await listPromotionCampaigns(db))[0]?.approvalStatus, "pending");
    assert.equal((await listActivePromotions(null, db)).length, 0);
    await assert.rejects(() => approvePromotionCampaign(events, saved.id, db), /permission/i);

    const decision = await approvePromotionCampaign(superAdmin, saved.id, db);
    assert.equal(decision.ok, true);
    assert.equal((await listActivePromotions("homepage_hero", db, new Date("2026-12-28T09:00:00Z"))).length, 0);
    const live = await listActivePromotions("homepage_hero", db, new Date("2026-12-28T12:00:00Z"));
    assert.equal(live.length, 1);
    assert.equal(live[0]?.title, "Harvest Night");
    assert.match(live[0]?.mediaUrl ?? "", /^\/media\//);
    assert.equal((await listActivePromotions(null, db, new Date("2026-12-28T15:00:00Z"))).length, 0);
  } finally {
    await close();
  }
});

test("an approved slot cannot be double-booked, but a disjoint campaign can use it later", async () => {
  const { db, close } = await freshDb();
  try {
    await profile(db, EVENTS_ID, "events_admin");
    await profile(db, SUPER_ID, "super_admin");
    await image(db);
    const events = actor("events_admin", EVENTS_ID);
    const superAdmin = actor("super_admin", SUPER_ID);
    const first = await savePromotionCampaign(
      superAdmin,
      input({ publish: true }),
      db,
    );
    assert.equal(first.approvalStatus, "approved");
    const second = await savePromotionCampaign(
      events,
      input({ title: "Overlapping campaign", startsAt: "2026-12-28T11:00:00Z", endsAt: "2026-12-28T12:00:00Z" }),
      db,
    );
    await assert.rejects(
      () => savePromotionCampaign(events, input({ id: second.id, title: "Overlapping campaign", startsAt: "2026-12-28T11:00:00Z", endsAt: "2026-12-28T12:00:00Z", submit: true }), db),
      /overlaps an approved campaign/,
    );
    const later = await savePromotionCampaign(
      events,
      input({ id: second.id, title: "Later campaign", startsAt: "2026-12-28T15:00:00Z", endsAt: "2026-12-28T16:00:00Z", submit: true }),
      db,
    );
    assert.equal(later.approvalStatus, "pending");
    assert.equal((await approvePromotionCampaign(superAdmin, later.id, db)).ok, true);
    assert.equal((await listActivePromotions("homepage_hero", db, new Date("2026-12-28T12:00:00Z")))[0]?.title, "Harvest Night");
    assert.equal((await listActivePromotions("homepage_hero", db, new Date("2026-12-28T15:30:00Z")))[0]?.title, "Later campaign");
  } finally {
    await close();
  }
});

test("rejection and archiving keep a campaign out of every public placement", async () => {
  const { db, close } = await freshDb();
  try {
    await profile(db, EVENTS_ID, "events_admin");
    await profile(db, SUPER_ID, "super_admin");
    await image(db);
    const events = actor("events_admin", EVENTS_ID);
    const superAdmin = actor("super_admin", SUPER_ID);
    const saved = await savePromotionCampaign(events, input({ submit: true }), db);
    const rejected = await rejectPromotionCampaign(superAdmin, saved.id, "Please use a confirmed link.", db);
    assert.equal(rejected.ok, true);
    assert.equal((await listPromotionCampaigns(db))[0]?.state, "rejected");
    assert.equal((await listActivePromotions(null, db)).length, 0);

    await savePromotionCampaign(events, input({ id: saved.id, submit: true }), db);
    assert.equal((await approvePromotionCampaign(superAdmin, saved.id, db)).ok, true);
    assert.equal((await listActivePromotions(null, db, new Date("2026-12-28T12:00:00Z"))).length, 1);
    assert.equal((await archivePromotionCampaign(events, saved.id, db)).ok, true);
    assert.equal((await listPromotionCampaigns(db))[0]?.state, "archived");
    assert.equal((await listActivePromotions(null, db)).length, 0);
  } finally {
    await close();
  }
});

test("replacing or removing campaign artwork releases only an unshared old asset", async () => {
  const { db, close } = await freshDb();
  try {
    await profile(db, EVENTS_ID, "events_admin");
    await image(db);
    const replacement = "44444444-4444-4444-8444-444444444444";
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    await db.query(
      `INSERT INTO media_assets (id, filename, mime_type, kind, byte_size, checksum, bytes)
       VALUES ($1, 'replacement.jpg', 'image/jpeg', 'image', $2, 'replacement-checksum', $3)`,
      [replacement, bytes.length, bytes],
    );
    const events = actor("events_admin", EVENTS_ID);
    const first = await savePromotionCampaign(events, input(), db);
    const second = await savePromotionCampaign(events, input({ title: "Second campaign" }), db);

    await savePromotionCampaign(events, input({ id: first.id, mediaAssetId: replacement }), db);
    assert.equal((await db.query("SELECT id FROM media_assets WHERE id = $1", [ASSET_ID])).length, 1, "the second campaign still uses the old artwork");

    await savePromotionCampaign(events, input({ id: second.id, mediaAssetId: null }), db);
    assert.equal((await db.query("SELECT id FROM media_assets WHERE id = $1", [ASSET_ID])).length, 0, "the unused old artwork is released");
    assert.equal((await db.query("SELECT id FROM media_assets WHERE id = $1", [replacement])).length, 1, "the replacement remains stored");
  } finally {
    await close();
  }
});

test("derived campaign state distinguishes scheduled, live and expired", () => {
  const base = { approvalStatus: "approved" as const, archivedAt: null };
  assert.equal(campaignState({ ...base, startsAt: "2026-12-29T10:00:00Z", endsAt: null }, new Date("2026-12-28T10:00:00Z")), "scheduled");
  assert.equal(campaignState({ ...base, startsAt: null, endsAt: "2026-12-28T10:00:00Z" }, new Date("2026-12-28T10:00:00Z")), "expired");
  assert.equal(campaignState({ ...base, startsAt: null, endsAt: null }, new Date("2026-12-28T10:00:00Z")), "live");
});
