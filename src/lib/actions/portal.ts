"use server";

import { revalidatePath } from "next/cache";
import { q } from "@/lib/db";
import { getActor } from "@/lib/auth/session";

export async function markAllNotificationsRead(): Promise<void> {
  const actor = await getActor();
  if (!actor) return;
  await q("UPDATE notifications SET read_at = now() WHERE profile_id = $1 AND read_at IS NULL", [
    actor.id,
  ]);
  revalidatePath("/portal/notifications");
  revalidatePath("/portal");
}
