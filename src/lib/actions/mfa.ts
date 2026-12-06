"use server";

import { q } from "@/lib/db";
import { getActor } from "@/lib/auth/session";
import { generateTotpSecret, totpUri, verifyTotp } from "@/lib/security/tokens";
import { recordActivity } from "@/lib/audit";

export async function beginMfaEnrolment(): Promise<{ secret: string; uri: string }> {
  const actor = await getActor();
  if (!actor) throw new Error("Please sign in.");
  const secret = generateTotpSecret();
  const uri = totpUri(secret, actor.email);
  await q("UPDATE profiles SET mfa_secret = $2 WHERE id = $1", [actor.id, secret]);
  return { secret, uri };
}

export async function confirmMfaEnrolment(code: string): Promise<{ ok: boolean; message?: string }> {
  const actor = await getActor();
  if (!actor) return { ok: false, message: "Please sign in." };
  const { queryOne } = await import("@/lib/db");
  const row = await queryOne<{ mfa_secret: string | null }>(
    "SELECT mfa_secret FROM profiles WHERE id = $1",
    [actor.id],
  );
  if (!row?.mfa_secret) return { ok: false, message: "Start the setup again." };
  if (!verifyTotp(row.mfa_secret, code)) {
    return { ok: false, message: "That code was not accepted. Check your device clock and try again." };
  }
  await q("UPDATE profiles SET mfa_enabled = true WHERE id = $1", [actor.id]);
  // Clear the edge denial flag now that the account is protected.
  const { cookies } = await import("next/headers");
  (await cookies()).delete("oeci_mfa_required");
  await recordActivity(actor, {
    action: "auth.mfa_enabled",
    entityType: "profile",
    entityId: actor.id,
    summary: "Enabled two-step verification",
  });
  return { ok: true };
}
