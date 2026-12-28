"use server";

import { revalidatePath } from "next/cache";
import { getActor } from "@/lib/auth/session";
import { actionErrorMessage } from "@/lib/auth/guards";
import { approveCycle, prepareCycle, publishCycle } from "@/lib/academy/recognition";
import { isValidPeriod } from "@/lib/academy/periods";

export interface RecognitionState {
  ok: boolean;
  message?: string;
}

export async function prepareRecognitionAction(
  _prev: RecognitionState | null,
  formData: FormData,
): Promise<RecognitionState> {
  try {
    const actor = await getActor();
    if (!actor) return { ok: false, message: "Your session has ended." };
    const period = String(formData.get("period") ?? "");
    if (!isValidPeriod(period)) return { ok: false, message: "Choose a valid month." };
    const cycle = await prepareCycle(actor, period);
    revalidatePath("/admin/recognition");
    const count = cycle.winners?.winners.length ?? 0;
    return {
      ok: true,
      message: `Rankings prepared for ${period}. ${count} winner${count === 1 ? "" : "s"} proposed — awaiting the Head Pastor's approval.`,
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function approveRecognitionAction(
  _prev: RecognitionState | null,
  formData: FormData,
): Promise<RecognitionState> {
  try {
    const actor = await getActor();
    if (!actor) return { ok: false, message: "Your session has ended." };
    const period = String(formData.get("period") ?? "");
    const note = String(formData.get("note") ?? "").trim() || undefined;
    const winnerIds = formData.getAll("winnerOrder").map(String).filter(Boolean);
    await approveCycle(actor, period, { winnerIds: winnerIds.length > 0 ? winnerIds : undefined, note });
    revalidatePath("/admin/recognition");
    return { ok: true, message: "Winners approved. You may now publish the official announcement." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function publishRecognitionAction(
  _prev: RecognitionState | null,
  formData: FormData,
): Promise<RecognitionState> {
  try {
    const actor = await getActor();
    if (!actor) return { ok: false, message: "Your session has ended." };
    const period = String(formData.get("period") ?? "");
    const announcement = String(formData.get("announcement") ?? "").trim();
    if (announcement.length < 20) {
      return {
        ok: false,
        message: "Write the official announcement (at least 20 characters) before publishing.",
      };
    }
    await publishCycle(actor, period, announcement);
    revalidatePath("/admin/recognition");
    revalidatePath("/portal/leaderboard");
    revalidatePath("/portal/announcements");
    return { ok: true, message: "Published in the members’ portal. Certificates were issued." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}
