/**
 * Monthly recognition workflow.
 *
 * collecting → pending_approval → approved → published
 *
 * After Head Pastor approval, the notice goes to the signed-in members' portal
 * and certificates are issued. The ranking preference is not open-web consent.
 */
import { q, queryOne } from "@/lib/db";
import { recordActivity } from "@/lib/audit";
import { type Actor, ForbiddenError, requirePermission } from "@/lib/rbac";
import { periodKey, periodLabel } from "./periods";
import { getLeaderboard, loadScoringRules, rebuildMonthlyScores } from "./scoring";

export type CycleStatus = "collecting" | "pending_approval" | "approved" | "published";

export interface WinnerRecord {
  rank: 1 | 2 | 3;
  profileId: string;
  displayName: string;
  points: number;
  quizzesCompleted: number;
  consent: boolean;
}

export interface CycleRecord {
  id: string;
  period: string;
  status: CycleStatus;
  winners: { winners: WinnerRecord[]; snapshotAt: string } | null;
  announcement: string | null;
  approvedAt: string | null;
  publishedAt: string | null;
}

/** Fallback only — the live value is `settings.recognition.minimumPoints`. */
const DEFAULT_MIN_POINTS_FOR_RECOGNITION = 10;

/**
 * The recognition threshold the Head Pastor set in Admin → Settings.
 * Recognition used to ignore this setting and always use 10, so changing it in
 * the interface silently had no effect.
 */
export async function loadRecognitionThreshold(): Promise<number> {
  try {
    const row = await queryOne<{ value: unknown }>(
      "SELECT value FROM settings WHERE key = 'recognition.minimumPoints' LIMIT 1",
    );
    const parsed = typeof row?.value === "string" ? Number(row.value.replace(/"/g, "")) : Number(row?.value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_MIN_POINTS_FOR_RECOGNITION;
  } catch {
    return DEFAULT_MIN_POINTS_FOR_RECOGNITION;
  }
}

export async function getCycle(period = periodKey(new Date())): Promise<CycleRecord | null> {
  return queryOne<CycleRecord>(
    `SELECT id, period, status, winners, announcement, approved_at AS "approvedAt",
            published_at AS "publishedAt"
       FROM recognition_cycles WHERE period = $1`,
    [period],
  );
}

export async function listCycles(limit = 12): Promise<CycleRecord[]> {
  return q<CycleRecord>(
    `SELECT id, period, status, winners, announcement, approved_at AS "approvedAt",
            published_at AS "publishedAt"
       FROM recognition_cycles ORDER BY period DESC LIMIT $1`,
    [limit],
  );
}

/** Step 1 — recompute the month and snapshot the proposed top three. */
export async function prepareCycle(actor: Actor, period = periodKey(new Date())): Promise<CycleRecord> {
  requirePermission(actor, "leaderboard.manage");
  const rules = await loadScoringRules();
  const threshold = await loadRecognitionThreshold();
  await rebuildMonthlyScores(period, rules);
  const board = await getLeaderboard(period, { limit: 100 });

  // `anonymous` entries are members who withheld leaderboard consent. They are
  // excluded, and no name is captured for them — recognition never unmasks a
  // member who asked not to be named.
  const winners: WinnerRecord[] = board
    .filter((entry) => entry.points >= threshold && !entry.anonymous)
    .slice(0, 3)
    .map((entry) => ({
      rank: entry.rank as 1 | 2 | 3,
      profileId: entry.profileId as string,
      displayName: entry.displayName,
      points: entry.points,
      quizzesCompleted: entry.quizzesCompleted,
      consent: true,
    }));

  const existing = await getCycle(period);
  if (existing?.status === "published") {
    throw new Error("This month's recognition has already been published.");
  }

  const payload = { winners, snapshotAt: new Date().toISOString() };
  const row = await queryOne<CycleRecord>(
    `INSERT INTO recognition_cycles (period, timezone, status, winners, updated_at)
     VALUES ($1, $2, 'pending_approval', $3, now())
     ON CONFLICT (period) DO UPDATE
       SET status = 'pending_approval', winners = EXCLUDED.winners, updated_at = now()
     RETURNING id, period, status, winners, announcement,
               approved_at AS "approvedAt", published_at AS "publishedAt"`,
    [period, rules.timezone, payload],
  );

  await recordActivity(actor, {
    action: "recognition.prepare",
    entityType: "recognition_cycle",
    entityId: period,
    summary: `Prepared ${periodLabel(period)} recognition for ${winners.length} winner(s)`,
    metadata: { winners: winners.map((winner) => winner.displayName) },
  });

  return row as CycleRecord;
}

/** Step 2 — Head Pastor reviews and approves. SUPER ADMIN only. */
export async function approveCycle(
  actor: Actor,
  period: string,
  options: { winnerIds?: string[]; note?: string } = {},
): Promise<CycleRecord> {
  if (actor.role !== "super_admin") {
    throw new ForbiddenError("Only the Head Pastor (Super Admin) may approve monthly winners.");
  }
  requirePermission(actor, "leaderboard.approve");

  const cycle = await getCycle(period);
  if (!cycle) throw new Error("Prepare the month's rankings before approving.");
  if (cycle.status === "published") throw new Error("This month is already published.");

  let winners = cycle.winners?.winners ?? [];
  if (options.winnerIds && options.winnerIds.length > 0) {
    // Pastoral override: keep the order the approver chose.
    winners = options.winnerIds.map((profileId, index) => {
      const existing = winners.find((winner) => winner.profileId === profileId);
      return {
        rank: (index + 1) as 1 | 2 | 3,
        profileId,
        displayName: existing?.displayName ?? "Member",
        points: existing?.points ?? 0,
        quizzesCompleted: existing?.quizzesCompleted ?? 0,
        consent: existing?.consent ?? false,
      };
    });
  }

  const row = await queryOne<CycleRecord>(
    `UPDATE recognition_cycles
        SET status = 'approved', approved_by = $2, approved_at = now(),
            winners = $3, updated_at = now()
      WHERE period = $1
      RETURNING id, period, status, winners, announcement,
                approved_at AS "approvedAt", published_at AS "publishedAt"`,
    [period, actor.id, { winners, snapshotAt: new Date().toISOString(), note: options.note ?? null }],
  );

  await recordActivity(actor, {
    action: "recognition.approve",
    entityType: "recognition_cycle",
    entityId: period,
    summary: `Approved ${periodLabel(period)} recognition winners`,
    metadata: { winners: winners.map((winner) => `${winner.rank}. ${winner.displayName}`) },
  });

  return row as CycleRecord;
}

/** Step 3 — publish the official announcement and issue achievements. */
export async function publishCycle(
  actor: Actor,
  period: string,
  announcement: string,
): Promise<CycleRecord> {
  if (actor.role !== "super_admin") {
    throw new ForbiddenError("Only the Head Pastor (Super Admin) may publish recognition.");
  }
  const cycle = await getCycle(period);
  if (!cycle) throw new Error("No recognition cycle exists for this month.");
  if (cycle.status !== "approved") {
    throw new Error("Winners must be approved before publishing.");
  }

  const winners = cycle.winners?.winners ?? [];
  const row = await queryOne<CycleRecord>(
    `UPDATE recognition_cycles
        SET status = 'published', published_at = now(), announcement = $2, updated_at = now()
      WHERE period = $1
      RETURNING id, period, status, winners, announcement,
                approved_at AS "approvedAt", published_at AS "publishedAt"`,
    [period, announcement],
  );

  const labels: Record<number, { code: string; label: string }> = {
    1: { code: "monthly_first", label: "First Place — Monthly Recognition" },
    2: { code: "monthly_second", label: "Second Place — Monthly Recognition" },
    3: { code: "monthly_third", label: "Third Place — Monthly Recognition" },
  };

  for (const winner of winners) {
    const meta = labels[winner.rank];
    if (!meta) continue;
    await q(
      `INSERT INTO achievements (profile_id, code, label, period, certificate_no)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (profile_id, code, COALESCE(period, '')) DO NOTHING`,
      [
        winner.profileId,
        meta.code,
        meta.label,
        period,
        `OECI-${period.replace("-", "")}-${winner.rank}-${winner.profileId.slice(0, 6).toUpperCase()}`,
      ],
    );
    await q(
      `INSERT INTO notifications (profile_id, kind, title, body, href)
       VALUES ($1, 'recognition', $2, $3, '/portal/achievements')`,
      [
        winner.profileId,
        `Congratulations — ${periodLabel(period)} recognition`,
        `You placed ${winner.rank === 1 ? "first" : winner.rank === 2 ? "second" : "third"} in the Teaching Academy for ${periodLabel(period)}. Your certificate is ready in your portal.`,
      ],
    );
  }

  // The open website must not render recognition notices, even legacy ones
  // that used to be saved with audience='public'.
  await q(
    `INSERT INTO announcements (title, body, importance, category, audience, is_published, publish_at, created_by)
     VALUES ($1, $2, 'high', 'recognition', 'members', true, now(), $3)`,
    [`Monthly Recognition — ${periodLabel(period)}`, announcement, actor.id],
  );

  await recordActivity(actor, {
    action: "recognition.publish",
    entityType: "recognition_cycle",
    entityId: period,
    summary: `Published ${periodLabel(period)} recognition`,
    metadata: { winners: winners.map((winner) => winner.displayName) },
  });

  return row as CycleRecord;
}
