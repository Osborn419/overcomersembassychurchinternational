/**
 * Media & Promotions persistence.
 *
 * Campaign writes and their placement rows share one transaction. Approval is
 * a separate, Super Admin-only operation, and the public query checks both the
 * approval state and the current clock. No browser-supplied status is trusted.
 */
import { q, transaction, type Queryable, type SqlValue } from "@/lib/db";
import { ensureMigrated } from "@/lib/db/migrate";
import { mediaUrl } from "@/lib/media/limits";
import { deleteAssetIfUnused } from "@/lib/media/store";
import {
  ForbiddenError,
  isSuperAdmin,
  requirePermission,
  type Actor,
} from "@/lib/rbac";
import {
  campaignState,
  placementConflicts,
  validateCampaignInput,
  type ActivePromotion,
  type PromotionApprovalStatus,
  type PromotionCampaign,
  type PromotionCampaignInput,
  type PromotionPlacement,
  type PromotionSlot,
} from "@/lib/promotions/model";

type DatabaseDate = string | Date | null;

function databaseDate(value: DatabaseDate): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : value;
}

type CampaignRow = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  destination_url: string;
  media_asset_id: string | null;
  media_filename: string | null;
  starts_at: DatabaseDate;
  ends_at: DatabaseDate;
  approval_status: PromotionApprovalStatus;
  submitted_at: DatabaseDate;
  reviewed_at: DatabaseDate;
  review_note: string | null;
  archived_at: DatabaseDate;
  placement_id: string | null;
  slot: PromotionSlot | null;
  position: number | null;
};

type CampaignDraft = Omit<PromotionCampaign, "state">;

type PromotionWriteResult = {
  id: string;
  approvalStatus: PromotionApprovalStatus;
};

type PromotionDecision = { ok: boolean; message: string; id?: string };

function rowsFor(db: Queryable | undefined) {
  return <T>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> =>
    db ? db.query<T>(sql, params) : q<T>(sql, params);
}

async function atomic<T>(db: Queryable | undefined, work: (tx: Queryable) => Promise<T>): Promise<T> {
  /* The production driver supplies a real transaction. An injected connection
     is used by the PGlite tests, which serialise their own fixture access. */
  return db ? work(db) : transaction(work);
}

const CAMPAIGN_SELECT = `
  SELECT c.id, c.slug, c.title, c.description, c.destination_url,
         c.media_asset_id, a.filename AS media_filename,
         c.starts_at, c.ends_at, c.approval_status, c.submitted_at,
         c.reviewed_at, c.review_note, c.archived_at,
         p.id AS placement_id, p.slot, p.position
    FROM promotion_campaigns c
    LEFT JOIN media_assets a ON a.id = c.media_asset_id
    LEFT JOIN promotion_placements p ON p.campaign_id = c.id
`;

function toCampaign(rows: CampaignRow[], now: Date): PromotionCampaign | null {
  const first = rows[0];
  if (!first) return null;
  const placements: PromotionPlacement[] = rows
    .filter((row) => row.placement_id && row.slot)
    .map((row) => ({
      id: row.placement_id!,
      campaignId: first.id,
      slot: row.slot!,
      position: Number(row.position ?? 0),
    }))
    .sort((a, b) => a.position - b.position || a.slot.localeCompare(b.slot));
  const campaign: CampaignDraft = {
    id: first.id,
    slug: first.slug,
    title: first.title,
    description: first.description,
    destinationUrl: first.destination_url,
    mediaAssetId: first.media_asset_id,
    mediaUrl: first.media_asset_id && first.media_filename
      ? mediaUrl({ id: first.media_asset_id, filename: first.media_filename })
      : null,
    startsAt: databaseDate(first.starts_at),
    endsAt: databaseDate(first.ends_at),
    approvalStatus: first.approval_status,
    submittedAt: databaseDate(first.submitted_at),
    reviewedAt: databaseDate(first.reviewed_at),
    reviewNote: first.review_note,
    archivedAt: databaseDate(first.archived_at),
    placements,
  };
  return { ...campaign, state: campaignState(campaign, now) };
}

async function loadCampaigns(
  db: Queryable | undefined,
  where = "",
  params: readonly SqlValue[] = [],
  now = new Date(),
): Promise<PromotionCampaign[]> {
  const query = rowsFor(db);
  const rows = await query<CampaignRow>(
    `${CAMPAIGN_SELECT} ${where}
     ORDER BY c.created_at DESC, p.position ASC, p.slot ASC`,
    params,
  );
  const grouped = new Map<string, CampaignRow[]>();
  for (const row of rows) {
    const group = grouped.get(row.id) ?? [];
    group.push(row);
    grouped.set(row.id, group);
  }
  return [...grouped.values()]
    .map((group) => toCampaign(group, now))
    .filter((campaign): campaign is PromotionCampaign => campaign !== null);
}

export async function listPromotionCampaigns(
  db?: Queryable,
  now = new Date(),
): Promise<PromotionCampaign[]> {
  return loadCampaigns(db, "", [], now);
}

export async function getPromotionCampaign(
  id: string,
  db?: Queryable,
  now = new Date(),
): Promise<PromotionCampaign | null> {
  const campaigns = await loadCampaigns(db, "WHERE c.id = $1", [id], now);
  return campaigns[0] ?? null;
}

/** One currently eligible campaign per fixed slot, never a stale expired row. */
export async function listActivePromotions(
  slot: PromotionSlot | null = null,
  db?: Queryable,
  now = new Date(),
): Promise<ActivePromotion[]> {
  if (!db) await ensureMigrated();
  const at = now.toISOString();
  const campaigns = await loadCampaigns(
    db,
    `WHERE c.approval_status = 'approved'
       AND c.archived_at IS NULL
       AND (c.starts_at IS NULL OR c.starts_at <= $1::timestamptz)
       AND (c.ends_at IS NULL OR c.ends_at > $1::timestamptz)
       AND ($2::text IS NULL OR p.slot = $2)`,
    [at, slot],
    now,
  );
  const seenSlots = new Set<PromotionSlot>();
  const active: ActivePromotion[] = [];
  for (const campaign of campaigns) {
    for (const placement of campaign.placements) {
      if (seenSlots.has(placement.slot)) continue;
      seenSlots.add(placement.slot);
      active.push({ ...campaign, placementId: placement.id, slot: placement.slot, position: placement.position });
    }
  }
  return active.sort((a, b) => a.slot.localeCompare(b.slot) || a.position - b.position);
}

async function assertImageAsset(tx: Queryable, id: string | null): Promise<void> {
  if (!id) return;
  const rows = await tx.query<{ kind: string }>("SELECT kind FROM media_assets WHERE id = $1", [id]);
  if (!rows[0]) throw new Error("The selected campaign image is no longer stored.");
  if (rows[0].kind !== "image") throw new Error("Campaign artwork must be an image.");
}

async function lockSlots(tx: Queryable, slots: PromotionSlot[]): Promise<void> {
  /* A transaction-scoped advisory lock serialises competing schedulers for a
     slot. Sorting prevents two multi-slot writes from deadlocking each other. */
  for (const slot of [...new Set(slots)].sort()) {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1)::bigint)", [slot]);
  }
}

async function assertPlacementAvailability(
  tx: Queryable,
  campaign: Pick<PromotionCampaignInput, "id" | "startsAt" | "endsAt" | "placements">,
): Promise<void> {
  const rows = await tx.query<{
    id: string;
    title: string;
    starts_at: DatabaseDate;
    ends_at: DatabaseDate;
    slot: PromotionSlot;
  }>(
    `SELECT c.id, c.title, c.starts_at, c.ends_at, p.slot
       FROM promotion_campaigns c
       JOIN promotion_placements p ON p.campaign_id = c.id
      WHERE c.approval_status = 'approved' AND c.archived_at IS NULL`,
  );
  const grouped = new Map<string, {
    id: string;
    title: string;
    startsAt: string | null;
    endsAt: string | null;
    placements: Array<{ slot: PromotionSlot }>;
  }>();
  for (const row of rows) {
    const current = grouped.get(row.id) ?? {
      id: row.id,
      title: row.title,
      startsAt: databaseDate(row.starts_at),
      endsAt: databaseDate(row.ends_at),
      placements: [],
    };
    current.placements.push({ slot: row.slot });
    grouped.set(row.id, current);
  }
  const conflicts = placementConflicts(campaign, [...grouped.values()]);
  if (conflicts.length > 0) {
    throw new Error(`That placement overlaps an approved campaign: ${conflicts.join(", ")}. Choose another slot or schedule.`);
  }
}

function slugFor(title: string): string {
  return `${title
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 50)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Create or edit a campaign and replace its proposed placements atomically. */
export async function savePromotionCampaign(
  actor: Actor | null,
  input: PromotionCampaignInput,
  db?: Queryable,
): Promise<PromotionWriteResult> {
  requirePermission(actor, "promotions.manage");
  if (input.publish && !isSuperAdmin(actor)) {
    throw new ForbiddenError("Only the Super Admin can approve and publish a promotion.");
  }
  if (input.publish && input.submit) throw new Error("Choose either submit or approve, not both.");
  const clean = validateCampaignInput(input);

  return atomic(db, async (tx) => {
    const query = rowsFor(tx);
    await assertImageAsset(tx, clean.mediaAssetId);
    const existing = clean.id
      ? (await query<{ id: string; approval_status: PromotionApprovalStatus; archived_at: string | null; media_asset_id: string | null }>(
          "SELECT id, approval_status, archived_at, media_asset_id FROM promotion_campaigns WHERE id = $1",
          [clean.id],
        ))[0]
      : null;
    if (clean.id && !existing) throw new Error("That campaign no longer exists.");
    if (existing?.archived_at) throw new Error("Restore the archived campaign before editing it.");

    const wantsApproval = Boolean(clean.publish);
    const wantsSubmission = Boolean(clean.submit);
    const approvalStatus: PromotionApprovalStatus = wantsApproval
      ? "approved"
      : wantsSubmission || existing?.approval_status === "approved" || existing?.approval_status === "pending"
        ? "pending"
        : existing?.approval_status ?? "draft";

    /* Draft proposals may overlap while being prepared. Submission and approval
       both check the live reservation, and approval checks it again. */
    if (approvalStatus !== "draft") {
      if (!db) await lockSlots(tx, clean.placements.map((placement) => placement.slot));
      await assertPlacementAvailability(tx, clean);
    }

    const now = new Date().toISOString();
    const id = clean.id ?? (await query<{ id: string }>(
      `INSERT INTO promotion_campaigns
        (slug, title, description, destination_url, media_asset_id, starts_at, ends_at,
         approval_status, created_by, submitted_by, submitted_at, reviewed_by, reviewed_at, review_note)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING id`,
      [
        slugFor(clean.title), clean.title, clean.description, clean.destinationUrl, clean.mediaAssetId,
        clean.startsAt, clean.endsAt, approvalStatus, actor?.id ?? null,
        wantsSubmission || approvalStatus === "pending" ? actor?.id ?? null : null,
        wantsSubmission || approvalStatus === "pending" ? now : null,
        wantsApproval ? actor?.id ?? null : null,
        wantsApproval ? now : null,
        null,
      ],
    ))[0]?.id;
    if (!id) throw new Error("The campaign could not be saved.");

    if (clean.id) {
      await query(
        `UPDATE promotion_campaigns SET
           title = $2, description = $3, destination_url = $4, media_asset_id = $5,
           starts_at = $6, ends_at = $7, approval_status = $8,
           submitted_by = CASE WHEN $9 THEN $10 ELSE submitted_by END,
           submitted_at = CASE WHEN $9 THEN $11 ELSE submitted_at END,
           reviewed_by = CASE WHEN $12 THEN $13 ELSE reviewed_by END,
           reviewed_at = CASE WHEN $12 THEN $14 ELSE reviewed_at END,
           review_note = CASE WHEN $9 OR $12 THEN NULL ELSE review_note END,
           updated_at = now()
         WHERE id = $1`,
        [
          id, clean.title, clean.description, clean.destinationUrl, clean.mediaAssetId,
          clean.startsAt, clean.endsAt, approvalStatus,
          wantsSubmission || approvalStatus === "pending", actor?.id ?? null, now,
          wantsApproval, actor?.id ?? null, now,
        ],
      );
    }
    await query("DELETE FROM promotion_placements WHERE campaign_id = $1", [id]);
    for (const placement of clean.placements) {
      await query(
        "INSERT INTO promotion_placements (campaign_id, slot, position) VALUES ($1, $2, $3)",
        [id, placement.slot, placement.position ?? 0],
      );
    }
    /* Replacing or removing artwork must not leave an owned, unlinked file
       behind as a publicly addressable UUID. Keep it only when another event,
       recording or campaign still uses the same asset. */
    if (
      clean.id && existing?.media_asset_id &&
      existing.media_asset_id !== clean.mediaAssetId
    ) {
      await deleteAssetIfUnused(existing.media_asset_id, tx);
    }
    return { id, approvalStatus };
  });
}

/** Approve exactly one pending submission and reserve its non-overlapping slots. */
export async function approvePromotionCampaign(
  actor: Actor | null,
  id: string,
  db?: Queryable,
): Promise<PromotionDecision> {
  requirePermission(actor, "promotions.approve");
  if (!isSuperAdmin(actor)) throw new ForbiddenError("Only the Super Admin can approve promotions.");
  return atomic(db, async (tx) => {
    const query = rowsFor(tx);
    const campaign = await getPromotionCampaign(id, tx);
    if (!campaign) return { ok: false, message: "That campaign no longer exists.", id };
    if (campaign.approvalStatus !== "pending") {
      return { ok: false, message: "That campaign is not waiting for approval.", id };
    }
    if (campaign.archivedAt) return { ok: false, message: "That campaign is archived.", id };
    const clean = validateCampaignInput({
      id: campaign.id,
      title: campaign.title,
      description: campaign.description,
      destinationUrl: campaign.destinationUrl,
      mediaAssetId: campaign.mediaAssetId,
      startsAt: campaign.startsAt,
      endsAt: campaign.endsAt,
      placements: campaign.placements,
    });
    await assertImageAsset(tx, clean.mediaAssetId);
    if (!db) await lockSlots(tx, clean.placements.map((placement) => placement.slot));
    await assertPlacementAvailability(tx, clean);
    const updated = await query<{ id: string }>(
      `UPDATE promotion_campaigns SET approval_status = 'approved', reviewed_by = $2,
         reviewed_at = now(), review_note = NULL, archived_at = NULL, updated_at = now()
       WHERE id = $1 AND approval_status = 'pending' RETURNING id`,
      [id, actor?.id ?? null],
    );
    if (!updated[0]) return { ok: false, message: "That campaign was already reviewed.", id };
    return { ok: true, message: `“${campaign.title}” is approved and will appear within its schedule.`, id };
  });
}

export async function rejectPromotionCampaign(
  actor: Actor | null,
  id: string,
  note: string | null,
  db?: Queryable,
): Promise<PromotionDecision> {
  requirePermission(actor, "promotions.approve");
  if (!isSuperAdmin(actor)) throw new ForbiddenError("Only the Super Admin can reject promotions.");
  const trimmed = note?.trim().slice(0, 500) || null;
  return atomic(db, async (tx) => {
    const query = rowsFor(tx);
    const existing = (await query<{ title: string; approval_status: PromotionApprovalStatus }>(
      "SELECT title, approval_status FROM promotion_campaigns WHERE id = $1", [id],
    ))[0];
    if (!existing) return { ok: false, message: "That campaign no longer exists.", id };
    if (existing.approval_status !== "pending") {
      return { ok: false, message: "That campaign is not waiting for approval.", id };
    }
    const updated = await query<{ id: string }>(
      `UPDATE promotion_campaigns SET approval_status = 'rejected', reviewed_by = $2,
         reviewed_at = now(), review_note = $3, updated_at = now()
       WHERE id = $1 AND approval_status = 'pending' RETURNING id`,
      [id, actor?.id ?? null, trimmed],
    );
    if (!updated[0]) return { ok: false, message: "That campaign was already reviewed.", id };
    return { ok: true, message: `“${existing.title}” was rejected and stays private.`, id };
  });
}

export async function archivePromotionCampaign(
  actor: Actor | null,
  id: string,
  db?: Queryable,
): Promise<PromotionDecision> {
  requirePermission(actor, "promotions.manage");
  return atomic(db, async (tx) => {
    const query = rowsFor(tx);
    const updated = await query<{ id: string; title: string }>(
      `UPDATE promotion_campaigns SET archived_at = now(), updated_at = now()
       WHERE id = $1 AND archived_at IS NULL RETURNING id, title`,
      [id],
    );
    if (!updated[0]) return { ok: false, message: "That campaign is already archived or no longer exists.", id };
    return { ok: true, message: `“${updated[0].title}” was archived and removed from public placements.`, id };
  });
}
