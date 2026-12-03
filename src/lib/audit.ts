/**
 * Administrative activity log. Every privileged mutation records who did what,
 * to which entity, and when. Logs are append-only from the application's
 * perspective; there is no delete path in the UI.
 */
import { q } from "@/lib/db";
import { type Actor, type PermissionKey, requirePermission } from "@/lib/rbac";
import { requestContext } from "@/lib/auth/session";

export interface AuditInput {
  action: string;
  entityType?: string;
  entityId?: string | null;
  summary?: string;
  metadata?: Record<string, unknown>;
}

export async function recordActivity(actor: Actor | null, input: AuditInput): Promise<void> {
  const { ipHash, userAgent } = await requestContext();
  await q(
    `INSERT INTO activity_log
       (actor_id, actor_email, action, entity_type, entity_id, summary, metadata, ip_hash, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      actor?.id ?? null,
      actor?.email ?? null,
      input.action,
      input.entityType ?? null,
      input.entityId ?? null,
      input.summary ?? null,
      input.metadata ?? null,
      ipHash,
      userAgent,
    ],
  );
}

/** Record and re-throw guard failure awareness for sensitive reads. */
export async function recordSensitiveRead(actor: Actor | null, permission: PermissionKey, entity: string) {
  requirePermission(actor, permission);
  await recordActivity(actor, {
    action: "view.sensitive",
    entityType: entity,
    summary: `Viewed sensitive ${entity} data`,
  });
}
