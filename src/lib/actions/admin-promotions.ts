"use server";

import { revalidatePath } from "next/cache";
import { getActor } from "@/lib/auth/session";
import { actionErrorMessage, assertPermission } from "@/lib/auth/guards";
import { recordActivity } from "@/lib/audit";
import type { AdminState } from "@/lib/actions/admin-extras";
import type { PromotionSlot } from "@/lib/promotions/model";
import {
  archivePromotionCampaign,
  approvePromotionCampaign,
  rejectPromotionCampaign,
  savePromotionCampaign,
} from "@/lib/promotions/store";

function refresh(): void {
  for (const path of ["/admin/promotions", "/admin/approvals", "/", "/events", "/audio", "/sermons"]) {
    revalidatePath(path);
  }
}

function text(form: FormData, name: string): string {
  return String(form.get(name) ?? "").trim();
}

export async function savePromotionAction(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await assertPermission("promotions.manage");
    const id = text(formData, "id") || null;
    const result = await savePromotionCampaign(actor, {
      id,
      title: text(formData, "title"),
      description: text(formData, "description") || null,
      destinationUrl: text(formData, "destinationUrl"),
      mediaAssetId: text(formData, "mediaAssetId") || null,
      startsAt: text(formData, "startsAt") || null,
      endsAt: text(formData, "endsAt") || null,
      placements: formData.getAll("placements").map((value, index) => ({
        slot: String(value) as PromotionSlot,
        position: index,
      })),
      submit: formData.get("submit") === "on",
      publish: formData.get("publish") === "on",
    });
    await recordActivity(actor, {
      action: result.approvalStatus === "approved"
        ? "promotion.approve"
        : result.approvalStatus === "pending"
          ? "promotion.submit"
          : "promotion.save",
      entityType: "promotion_campaign",
      entityId: result.id,
      summary: `${result.approvalStatus === "approved" ? "Approved and scheduled" : result.approvalStatus === "pending" ? "Submitted" : "Saved"} promotion campaign`,
    });
    refresh();
    return {
      ok: true,
      message: result.approvalStatus === "approved"
        ? "Campaign approved. It will appear in its placement within the configured schedule."
        : result.approvalStatus === "pending"
          ? "Campaign saved and submitted. It remains private until the Super Admin approves it."
          : "Campaign draft saved. It is not public.",
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function approvePromotionAction(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await assertPermission("promotions.approve");
    const id = text(formData, "id");
    if (!id) return { ok: false, message: "That campaign could not be identified." };
    const result = await approvePromotionCampaign(actor, id);
    if (!result.ok) return { ok: false, message: result.message };
    await recordActivity(actor, {
      action: "promotion.approve",
      entityType: "promotion_campaign",
      entityId: id,
      summary: "Approved a media promotion campaign",
    });
    refresh();
    return { ok: true, message: result.message };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function rejectPromotionAction(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await assertPermission("promotions.approve");
    const id = text(formData, "id");
    if (!id) return { ok: false, message: "That campaign could not be identified." };
    const result = await rejectPromotionCampaign(actor, id, text(formData, "note") || null);
    if (!result.ok) return { ok: false, message: result.message };
    await recordActivity(actor, {
      action: "promotion.reject",
      entityType: "promotion_campaign",
      entityId: id,
      summary: "Rejected a media promotion campaign",
    });
    refresh();
    return { ok: true, message: result.message };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function archivePromotionAction(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await getActor();
    if (!actor) return { ok: false, message: "Please sign in to continue." };
    await assertPermission("promotions.manage");
    const id = text(formData, "id");
    if (!id) return { ok: false, message: "That campaign could not be identified." };
    const result = await archivePromotionCampaign(actor, id);
    if (!result.ok) return { ok: false, message: result.message };
    await recordActivity(actor, {
      action: "promotion.archive",
      entityType: "promotion_campaign",
      entityId: id,
      summary: "Archived a media promotion campaign",
    });
    refresh();
    return { ok: true, message: result.message };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}
