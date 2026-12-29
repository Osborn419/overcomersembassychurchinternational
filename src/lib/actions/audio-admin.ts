"use server";

import { revalidatePath } from "next/cache";
import { getActor } from "@/lib/auth/session";
import { actionErrorMessage } from "@/lib/auth/guards";
import { requirePermission } from "@/lib/rbac";
import {
  deleteAudioRecord,
  saveAudioRecord,
  setAudioPublished,
} from "@/lib/audio";
import type { AdminState } from "@/lib/actions/admin-extras";

function clean(value: FormDataEntryValue | null): string | null {
  const text = String(value ?? "").trim();
  return text || null;
}

export async function saveAudio(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await getActor();
    requirePermission(actor, "audio.manage");
    const id = clean(formData.get("id"));
    const title = clean(formData.get("title")) ?? "";
    if (title.length < 4) return { ok: false, fieldErrors: { title: "Give the recording a title." } };

    const recordedOn = clean(formData.get("recordedOn"));
    if (recordedOn && !/^\d{4}-\d{2}-\d{2}$/.test(recordedOn)) {
      return { ok: false, fieldErrors: { recordedOn: "Use a date like 2026-12-31." } };
    }
    const durationRaw = clean(formData.get("durationSeconds"));
    const durationSeconds = durationRaw ? Number(durationRaw) : null;
    if (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 0)) {
      return { ok: false, fieldErrors: { durationSeconds: "Duration must be a whole number of seconds." } };
    }
    const sortRaw = clean(formData.get("sortOrder"));
    const sortOrder = sortRaw ? Number(sortRaw) : 100;
    if (!Number.isInteger(sortOrder)) {
      return { ok: false, fieldErrors: { sortOrder: "Order must be a whole number." } };
    }

    const linkType = clean(formData.get("linkType"));
    const linkId = clean(formData.get("linkId"));
    const association =
      linkType === "sermon" && linkId ? { sermonId: linkId }
      : linkType === "teaching" && linkId ? { teachingId: linkId }
      : linkType === "programme" && linkId ? { eventId: linkId }
      : {};

    const saved = await saveAudioRecord(actor, {
      id,
      title,
      description: clean(formData.get("description")),
      speaker: clean(formData.get("speaker")),
      recordedOn,
      category: clean(formData.get("category")) ?? "sermon",
      audioAssetId: clean(formData.get("audioAssetId")),
      coverAssetId: clean(formData.get("coverAssetId")),
      durationSeconds,
      sortOrder,
      association,
    });
    revalidatePath("/admin/audio");
    revalidatePath("/audio");
    revalidatePath("/sermons");
    revalidatePath("/events");
    return {
      ok: true,
      message: saved.isPublished
        ? "Recording saved. It remains published."
        : "Recording saved as a draft. Publish it when it is ready.",
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function setAudioPublishedAction(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await getActor();
    requirePermission(actor, "audio.publish");
    const id = clean(formData.get("id")) ?? "";
    const published = formData.get("published") === "on";
    await setAudioPublished(actor, id, published);
    revalidatePath("/admin/audio");
    revalidatePath("/audio");
    revalidatePath("/sermons");
    revalidatePath("/events");
    return { ok: true, message: published ? "Recording published in the audio library." : "Recording unpublished. It is no longer public." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function deleteAudioAction(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await getActor();
    requirePermission(actor, "audio.publish");
    const id = clean(formData.get("id")) ?? "";
    await deleteAudioRecord(actor, id);
    revalidatePath("/admin/audio");
    revalidatePath("/audio");
    return { ok: true, message: "Recording deleted." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}
