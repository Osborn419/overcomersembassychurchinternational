/** Pure rules for the Media & Promotions Manager. */

export const PROMOTION_SLOTS = [
  "homepage_hero",
  "homepage_secondary",
  "events_sidebar",
  "audio_library",
  "sermons_sidebar",
] as const;

export type PromotionSlot = (typeof PROMOTION_SLOTS)[number];
export const PROMOTION_SLOT_LABELS: Record<PromotionSlot, string> = {
  homepage_hero: "Homepage hero",
  homepage_secondary: "Homepage secondary",
  events_sidebar: "Events sidebar",
  audio_library: "Audio library",
  sermons_sidebar: "Sermons sidebar",
};

export type PromotionApprovalStatus = "draft" | "pending" | "approved" | "rejected";
export type PromotionCampaignState =
  | "draft"
  | "pending"
  | "scheduled"
  | "live"
  | "expired"
  | "rejected"
  | "archived";

export type PromotionPlacementInput = { slot: PromotionSlot; position?: number };
export type PromotionCampaignInput = {
  id?: string | null;
  title: string;
  description: string | null;
  destinationUrl: string;
  mediaAssetId: string | null;
  startsAt: string | null;
  endsAt: string | null;
  placements: PromotionPlacementInput[];
  /** Queue for review; this never makes a campaign public by itself. */
  submit?: boolean;
  /** Super Admin only: approve and schedule in the same atomic write. */
  publish?: boolean;
};

export type PromotionPlacement = {
  id: string;
  campaignId: string;
  slot: PromotionSlot;
  position: number;
};

export type PromotionCampaign = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  destinationUrl: string;
  mediaAssetId: string | null;
  mediaUrl: string | null;
  startsAt: string | null;
  endsAt: string | null;
  approvalStatus: PromotionApprovalStatus;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  archivedAt: string | null;
  placements: PromotionPlacement[];
  state: PromotionCampaignState;
};

export type ActivePromotion = PromotionCampaign & {
  placementId: string;
  slot: PromotionSlot;
  position: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only same-site absolute paths and credential-free HTTPS links are allowed. */
export function safePromotionDestination(raw: string): string {
  const value = raw.trim();
  if (!value) throw new Error("Add the campaign destination link.");
  if (value.length > 2048) throw new Error("The destination link is too long.");
  if (value.startsWith("/")) {
    if (value.startsWith("//") || /[\\\r\n]/.test(value)) {
      throw new Error("Use a same-site path or an HTTPS destination.");
    }
    return value;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Use a same-site path or an HTTPS destination.");
  }
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname.includes(".")) {
    throw new Error("Use a same-site path or a credential-free HTTPS destination.");
  }
  return url.toString();
}

/** datetime-local values are interpreted as Africa/Accra (UTC all year). */
export function scheduleDate(value: string | null): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  const date = new Date(hasZone ? raw : `${raw}Z`);
  if (!Number.isFinite(date.getTime())) throw new Error("Enter a valid campaign date and time.");
  return date.toISOString();
}

export function validateCampaignInput(input: PromotionCampaignInput): PromotionCampaignInput {
  const title = input.title.trim();
  if (title.length < 3 || title.length > 120) {
    throw new Error("Give the campaign a title between 3 and 120 characters.");
  }
  const description = input.description?.trim() || null;
  if (description && description.length > 2000) throw new Error("The campaign description is too long.");
  if (input.mediaAssetId && !UUID.test(input.mediaAssetId)) {
    throw new Error("Choose a stored campaign image.");
  }
  const startsAt = scheduleDate(input.startsAt);
  const endsAt = scheduleDate(input.endsAt);
  if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
    throw new Error("The campaign end must be after its start.");
  }
  if (!Array.isArray(input.placements) || input.placements.length === 0) {
    throw new Error("Choose at least one placement slot.");
  }
  const seen = new Set<string>();
  const placements = input.placements.map((placement, index) => {
    if (!PROMOTION_SLOTS.includes(placement.slot)) throw new Error("Choose a valid placement slot.");
    if (seen.has(placement.slot)) throw new Error("A campaign can occupy a slot only once.");
    seen.add(placement.slot);
    const position = placement.position ?? index;
    if (!Number.isInteger(position) || position < 0 || position > 999) {
      throw new Error("Placement positions must be whole numbers.");
    }
    return { slot: placement.slot, position };
  });
  return {
    ...input,
    title,
    description,
    destinationUrl: safePromotionDestination(input.destinationUrl),
    startsAt,
    endsAt,
    placements,
  };
}

export function rangesOverlap(
  aStart: string | null,
  aEnd: string | null,
  bStart: string | null,
  bEnd: string | null,
): boolean {
  const aFrom = aStart ? Date.parse(aStart) : Number.NEGATIVE_INFINITY;
  const aUntil = aEnd ? Date.parse(aEnd) : Number.POSITIVE_INFINITY;
  const bFrom = bStart ? Date.parse(bStart) : Number.NEGATIVE_INFINITY;
  const bUntil = bEnd ? Date.parse(bEnd) : Number.POSITIVE_INFINITY;
  return aFrom < bUntil && bFrom < aUntil;
}

/** Approved campaigns are the only ones that reserve a live placement. */
export function placementConflicts(
  campaign: Pick<PromotionCampaignInput, "id" | "startsAt" | "endsAt" | "placements">,
  existing: Array<{
    id: string;
    title: string;
    startsAt: string | null;
    endsAt: string | null;
    placements: Array<{ slot: PromotionSlot }>;
  }>,
): string[] {
  const titles = new Set<string>();
  for (const other of existing) {
    if (other.id === campaign.id) continue;
    if (!rangesOverlap(campaign.startsAt, campaign.endsAt, other.startsAt, other.endsAt)) continue;
    if (campaign.placements.some((placement) => other.placements.some((slot) => slot.slot === placement.slot))) {
      titles.add(other.title);
    }
  }
  return [...titles].sort();
}

export function campaignState(
  campaign: {
    approvalStatus: PromotionApprovalStatus;
    startsAt: string | null;
    endsAt: string | null;
    archivedAt: string | null;
  },
  now: Date = new Date(),
): PromotionCampaignState {
  if (campaign.archivedAt) return "archived";
  if (campaign.approvalStatus === "draft") return "draft";
  if (campaign.approvalStatus === "pending") return "pending";
  if (campaign.approvalStatus === "rejected") return "rejected";
  const time = now.getTime();
  if (campaign.startsAt && Date.parse(campaign.startsAt) > time) return "scheduled";
  if (campaign.endsAt && Date.parse(campaign.endsAt) <= time) return "expired";
  return "live";
}
