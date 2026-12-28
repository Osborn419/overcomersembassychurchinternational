import { test, after } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { testDatabases } from "@/lib/media/test-pglite";
import { getDriver, q } from "@/lib/db";
import { migrateExplicitly } from "@/lib/db/migrate";
import { permissionsForRole, type Actor, type RoleKey } from "@/lib/rbac";

process.env = { ...process.env, DB_DRIVER: "pglite", NODE_ENV: "test" };
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
delete process.env.VERCEL;
delete process.env.VERCEL_ENV;

const authStub = new URL("./test-support/auth-session-stub.mjs", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/auth/session") return { url: authStub, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const { GET } = await import("@/app/media/[id]/[name]/route");
const actorGlobal = globalThis as typeof globalThis & {
  __oeciMediaRouteActor?: Actor | null;
};

function actor(role: RoleKey, permissions?: Actor["permissions"], overrides: Partial<Actor> = {}): Actor {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    email: `${role}@local.test`,
    fullName: "Route test administrator",
    role,
    status: "active",
    branchId: null,
    leaderboardConsent: false,
    mfaEnabled: true,
    mustChangePassword: false,
    permissions: permissions ?? permissionsForRole(role),
    ...overrides,
  };
}

function setActor(value: Actor | null): void {
  actorGlobal.__oeciMediaRouteActor = value;
}

async function request(id: string, headers: HeadersInit = {}): Promise<Response> {
  return GET(
    new Request(`https://example.test/media/${id}/artwork.jpg`, { headers }),
    { params: Promise.resolve({ id, name: "artwork.jpg" }) },
  );
}

async function asset(kind: "image" | "audio" | "video", filename: string, uploadedBy: string | null = null): Promise<string> {
  const rows = await q<{ id: string }>(
    `INSERT INTO media_assets (filename, mime_type, kind, byte_size, checksum, bytes, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [
      filename,
      kind === "image" ? "image/jpeg" : kind === "audio" ? "audio/mpeg" : "video/mp4",
      kind,
      4,
      `route-${filename}`,
      Buffer.from([1, 2, 3, 4]),
      uploadedBy,
    ],
  );
  return rows[0]!.id;
}

async function recording(assetId: string, slug: string, published: boolean): Promise<void> {
  await q(
    `INSERT INTO audio_recordings (slug, title, asset_id, is_published)
     VALUES ($1, $2, $3, $4)`,
    [slug, slug, assetId, published],
  );
}

async function campaign(
  assetId: string,
  slug: string,
  status: "draft" | "pending" | "approved" | "rejected",
  schedule: { startsAt?: string | null; endsAt?: string | null; archived?: boolean } = {},
): Promise<string> {
  const rows = await q<{ id: string }>(
    `INSERT INTO promotion_campaigns
       (slug, title, destination_url, media_asset_id, approval_status, starts_at, ends_at, archived_at)
     VALUES ($1, $2, '/events', $3, $4, $5, $6, $7) RETURNING id`,
    [
      slug,
      slug,
      assetId,
      status,
      schedule.startsAt ?? null,
      schedule.endsAt ?? null,
      schedule.archived ? new Date().toISOString() : null,
    ],
  );
  return rows[0]!.id;
}

const ready = testDatabases.using("media-route", async () => {
  await migrateExplicitly();
  const ownerId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  await q(
    `INSERT INTO profiles (id, email, password_hash, full_name, role, status)
     VALUES ($1, 'route-owner@local.test', 'unused', 'Route Owner', 'media_admin', 'active')`,
    [ownerId],
  );
  const privateAudio = await asset("audio", "private.mp3");
  await recording(privateAudio, "route-private-audio", false);
  const publishedAudio = await asset("audio", "published.mp3");
  await recording(publishedAudio, "route-published-audio", true);
  const privateArtwork = await asset("image", "private-campaign.jpg");
  const futureArtwork = await asset("image", "future-campaign.jpg");
  const activeArtwork = await asset("image", "active-campaign.jpg");
  const sharedArtwork = await asset("image", "shared-campaign.jpg");
  const eventArtwork = await asset("image", "draft-event.jpg");
  const ownedUnlinked = await asset("image", "owned-unlinked.jpg", ownerId);
  const ownedUnlinkedVideo = await asset("video", "owned-unlinked.mp4", ownerId);
  await campaign(privateArtwork, "route-private-campaign", "pending");
  await campaign(futureArtwork, "route-future-campaign", "approved", {
    startsAt: "2099-01-01T00:00:00.000Z",
    endsAt: "2099-01-02T00:00:00.000Z",
  });
  await campaign(activeArtwork, "route-active-campaign", "approved");
  await campaign(sharedArtwork, "route-shared-campaign", "pending");
  await recording(sharedArtwork, "route-shared-private-audio", false);
  const draftEvent = await q<{ id: string }>(
    `INSERT INTO events (slug, title, is_published, content_status, approval_status, starts_at)
     VALUES ('route-draft-event', 'Draft event', false, 'placeholder', 'draft', now()) RETURNING id`,
  );
  await q(
    `INSERT INTO event_media (event_id, asset_id, kind, is_primary)
     VALUES ($1, $2, 'poster', true)`,
    [draftEvent[0]!.id, eventArtwork],
  );
  return { privateAudio, publishedAudio, privateArtwork, futureArtwork, activeArtwork, sharedArtwork, eventArtwork, ownedUnlinked, ownedUnlinkedVideo };
});

after(async () => {
  await ready;
  await (await getDriver()).close();
  testDatabases.close();
  setActor(null);
});

test("the media route enforces linkage-aware privacy and safe caching", async (t) => {
  const fixtures = await ready;

  await t.test("anonymous visitors cannot read unpublished audio, but published audio remains available", async () => {
    setActor(null);
    assert.equal((await request(fixtures.privateAudio)).status, 404);
    const published = await request(fixtures.publishedAudio);
    assert.equal(published.status, 200);
    assert.equal(published.headers.get("cache-control"), "public, no-cache");
    assert.deepEqual(new Uint8Array(await published.arrayBuffer()), new Uint8Array([1, 2, 3, 4]));
  });

  await t.test("audio managers can preview private audio without exposing it to other roles", async () => {
    setActor(actor("media_admin"));
    const preview = await request(fixtures.privateAudio);
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get("cache-control"), "private, no-store");
    setActor(actor("member"));
    assert.equal((await request(fixtures.privateAudio)).status, 404);
  });

  await t.test("private campaign artwork requires the promotions permission", async () => {
    setActor(null);
    assert.equal((await request(fixtures.privateArtwork)).status, 404);
    setActor(actor("media_admin", ["audio.manage"]));
    assert.equal((await request(fixtures.privateArtwork)).status, 404);
    setActor(actor("media_admin", ["promotions.manage"]));
    const preview = await request(fixtures.privateArtwork);
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get("cache-control"), "private, no-store");
  });

  await t.test("an owned upload cannot become public merely by being unlinked", async () => {
    setActor(null);
    assert.equal((await request(fixtures.ownedUnlinked)).status, 404);
    setActor(actor("media_admin", ["promotions.manage"]));
    const preview = await request(fixtures.ownedUnlinked);
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get("cache-control"), "private, no-store");
    setActor(null);
    assert.equal((await request(fixtures.ownedUnlinkedVideo)).status, 404);
    setActor(actor("media_admin", ["promotions.manage"]));
    const videoPreview = await request(fixtures.ownedUnlinkedVideo);
    assert.equal(videoPreview.status, 200);
    assert.equal(videoPreview.headers.get("cache-control"), "private, no-store");
  });

  await t.test("scheduled, expired, rejected and archived artwork is private until eligible", async () => {
    setActor(null);
    assert.equal((await request(fixtures.futureArtwork)).status, 404);
    assert.equal((await request(fixtures.activeArtwork)).status, 200);
    const id = (await q<{ id: string }>("SELECT id FROM promotion_campaigns WHERE slug = 'route-active-campaign'"))[0]!.id;
    await q("UPDATE promotion_campaigns SET starts_at = now() - interval '2 days', ends_at = now() - interval '1 day' WHERE id = $1", [id]);
    assert.equal((await request(fixtures.activeArtwork)).status, 404);
    await q("UPDATE promotion_campaigns SET starts_at = NULL, ends_at = NULL, approval_status = 'rejected' WHERE id = $1", [id]);
    assert.equal((await request(fixtures.activeArtwork)).status, 404);
    await q("UPDATE promotion_campaigns SET approval_status = 'approved', archived_at = now() WHERE id = $1", [id]);
    assert.equal((await request(fixtures.activeArtwork)).status, 404);
  });

  await t.test("a shared asset needs permission for every private kind of link", async () => {
    setActor(null);
    assert.equal((await request(fixtures.sharedArtwork)).status, 404);
    setActor(actor("media_admin", ["promotions.manage"]));
    assert.equal((await request(fixtures.sharedArtwork)).status, 404);
    setActor(actor("media_admin", ["audio.manage", "promotions.manage"]));
    assert.equal((await request(fixtures.sharedArtwork)).status, 200);
  });

  await t.test("a draft event cannot make artwork public or bypass campaign privacy", async () => {
    setActor(null);
    assert.equal((await request(fixtures.eventArtwork)).status, 404);
    setActor(actor("events_admin"));
    const preview = await request(fixtures.eventArtwork);
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get("cache-control"), "private, no-store");
  });

  await t.test("a Super Admin still needs MFA for a private preview", async () => {
    setActor(actor("super_admin", undefined, { mfaEnabled: false }));
    assert.equal((await request(fixtures.privateArtwork)).status, 404);
    setActor(actor("super_admin"));
    assert.equal((await request(fixtures.privateArtwork)).status, 200);
  });
});
