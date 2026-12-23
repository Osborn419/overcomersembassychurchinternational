"use server";

/**
 * Server actions for the confirmation queue.
 *
 * These are the only browser-reachable way to approve or reject a programme, and
 * they do no deciding themselves: `approveProgramme()` / `rejectProgramme()` in
 * `src/lib/admin/approvals.ts` check `events.approve` on the database-backed
 * actor, so a POST to this action from an events administrator is refused by the
 * same code the review page calls. `revalidatePath` brings the public pages up to
 * date without a deploy.
 */
import { revalidatePath } from "next/cache";
import { getActor } from "@/lib/auth/session";
import { actionErrorMessage } from "@/lib/auth/guards";
import { approveProgramme, rejectProgramme } from "@/lib/admin/approvals";
import type { AdminState } from "@/lib/actions/admin-extras";

function refresh(): void {
  revalidatePath("/admin/approvals");
  revalidatePath("/admin/events");
  revalidatePath("/events");
  revalidatePath("/");
  revalidatePath("/sitemap.xml");
}

export async function approveProgrammeAction(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await getActor();
    const id = String(formData.get("id") ?? "").trim();
    if (!id) return { ok: false, message: "That programme could not be identified." };

    const result = await approveProgramme(actor, id);
    if (!result.ok) return { ok: false, message: result.message };

    refresh();
    return { ok: true, message: result.message };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function rejectProgrammeAction(
  _prev: AdminState | null,
  formData: FormData,
): Promise<AdminState> {
  try {
    const actor = await getActor();
    const id = String(formData.get("id") ?? "").trim();
    const note = String(formData.get("note") ?? "");
    if (!id) return { ok: false, message: "That programme could not be identified." };

    const result = await rejectProgramme(actor, id, note);
    if (!result.ok) return { ok: false, message: result.message };

    refresh();
    return { ok: true, message: result.message };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}
