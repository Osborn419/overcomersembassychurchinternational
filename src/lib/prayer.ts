/**
 * Prayer-request privacy.
 *
 * Members may mark a request "especially private". Those are addressed to the
 * Head Pastor alone: no pastoral-team member, administrator, or export may read
 * them. Two rules keep that promise:
 *
 *   1. Only the protected owner's role (`super_admin`) may read them, so the
 *      permission cannot be widened by editing a role in the database.
 *   2. Every read is audited — one row in `activity_log` naming the request id
 *      and the reader — and the audit never stores the prayer text.
 */
import { type Actor, can } from "@/lib/rbac";
import { q, type SqlValue } from "@/lib/db";
import { recordActivity } from "@/lib/audit";

export type PrayerVisibility = "pastoral_team" | "private" | "head_pastor";

/** Normalised visibility. `head_pastor` and `private` both mean "owner only". */
export function normaliseVisibility(value: string | null | undefined): PrayerVisibility {
  if (value === "private" || value === "head_pastor") return "head_pastor";
  return "pastoral_team";
}

/** True when this actor may see especially-private requests. */
export function canReadPrivatePrayer(actor: Actor | null): boolean {
  if (!actor) return false;
  // Deliberately tied to the owner's role, not to a grantable permission.
  return actor.role === "super_admin" && can(actor, "prayer.respond");
}

/**
 * SQL fragment limiting rows to what the actor may see. Returns the clause and
 * its parameters so callers cannot accidentally build an unfiltered query.
 */
export function visibilityFilter(actor: Actor): { clause: string; params: SqlValue[] } {
  if (canReadPrivatePrayer(actor)) {
    return { clause: "true", params: [] };
  }
  return {
    clause: "(r.visibility IS NULL OR r.visibility NOT IN ('private', 'head_pastor'))",
    params: [],
  };
}

/**
 * Audit a read of an especially-private request. Records who, when, and which
 * request — never the prayer text, the requester's name, or the pastoral note.
 */
export async function auditPrivatePrayerRead(actor: Actor, requestIds: string[]): Promise<void> {
  if (requestIds.length === 0) return;
  for (const requestId of requestIds) {
    await recordActivity(actor, {
      action: "prayer.private.read",
      entityType: "prayer_request",
      entityId: requestId,
      summary: "Read an especially-private prayer request (content not recorded)",
    });
  }
  await q(
    "UPDATE prayer_requests SET last_private_read_at = now(), last_private_read_by = $2 WHERE id = ANY($1::uuid[])",
    [requestIds, actor.id],
  );
}
