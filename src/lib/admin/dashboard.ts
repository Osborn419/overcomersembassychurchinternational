/**
 * Permission-scoped data for the administration overview.
 *
 * Every figure on `/admin` is derived here, in one place, so the rule is
 * mechanical and testable: **a query runs only when the signed-in administrator
 * holds the permission that figures needs.** Unauthorised figures are `null` —
 * never fetched, never counted, never rendered.
 *
 * Two details matter and are easy to get wrong:
 *
 *   1. A `null` value means "not permitted", which is different from `0`
 *      ("permitted, nothing to show"). The page renders no card at all for
 *      `null`, so a restricted administrator sees nothing rather than a
 *      misleading zero.
 *   2. The prayer count reuses `visibilityFilter()` — the same function the
 *      prayer administration page uses — so a county can never be wider than the
 *      rows that page would show. A pastoral-team member sees exactly the
 *      requests they are allowed to open; an especially-private request is
 *      counted for the Head Pastor alone.
 *
 * `runQuery` is injectable so tests can prove which statements are executed and
 * which are not, without reading the DOM or trusting a rendered page.
 */
import { type Actor, type PermissionKey, can } from "@/lib/rbac";
import { visibilityFilter } from "@/lib/prayer";

export type AdminQuery = <T = Record<string, unknown>>(
  sql: string,
  params?: readonly (string | number | boolean | null)[],
) => Promise<T[]>;

export interface DashboardData {
  /** Null when the actor may not see membership figures. */
  members: { active: number; joinedIn30Days: number } | null;
  /** Null when the actor may not see assessment figures. */
  assessments: { submittedIn30Days: number } | null;
  /** Null when the actor may not respond to prayer, or has no prayer access. */
  prayer: { open: number } | null;
  /**
   * Always `null`. Visitor-request counts are withheld from every role until
   * the permission catalogue defines a purpose-built key for them; see
   * `VISITS_PERMISSION_PENDING` below.
   */
  visits: null;
  /** Empty when the actor lacks `activity.view`. The query is not executed. */
  recentActivity: {
    id: string;
    action: string;
    summary: string | null;
    actor_email: string | null;
    created_at: string;
  }[];
  /** Empty when the actor may not manage academy content. Never rendered today. */
  draftCounts: { teachings: number; quizzes: number } | null;
}

/**
 * Which permission unlocks which figure.
 *
 * There is deliberately **no key for visitor requests**. The catalogue has no
 * visit-specific permission, and `members.view` governs member records — it is
 * not consent to see people who have only asked to visit, nor the contact
 * details and free-text notes attached to those requests. Mapping one to the
 * other would have been a convenience, not a decision anybody made.
 *
 * So the count is withheld from every role, super admin included, until a
 * purpose-built key (`visits.view`) is designed and approved. This is a
 * privacy-first stopgap, not a permission architecture: restoring the card is
 * a one-line change once the decision exists.
 */
export const DASHBOARD_PERMISSIONS = {
  members: "members.view",
  assessments: "results.view",
  prayer: "prayer.respond",
  activity: "activity.view",
  drafts: "teachings.manage",
} as const satisfies Record<string, PermissionKey>;

/**
 * Permission that would unlock visitor requests, once the catalogue defines it.
 *
 * Kept as a documented constant rather than a permission check so the omission
 * is visible: nothing reads this, and nothing can read `visit_requests` on the
 * dashboard.
 */
export const VISITS_PERMISSION_PENDING = "visits.view" as const;

async function count(run: AdminQuery, sql: string, params: readonly (string | number)[] = []): Promise<number> {
  const rows = await run<{ total: number }>(sql, params);
  return rows[0]?.total ?? 0;
}

export async function loadDashboardData(
  actor: Actor,
  run: AdminQuery,
  now: Date = new Date(),
): Promise<DashboardData> {
  const may = (permission: PermissionKey) => can(actor, permission);

  const data: DashboardData = {
    members: null,
    assessments: null,
    prayer: null,
    visits: null,
    recentActivity: [],
    draftCounts: null,
  };

  const work: Promise<void>[] = [];

  if (may(DASHBOARD_PERMISSIONS.members)) {
    work.push(
      (async () => {
        const active = await count(run, "SELECT COUNT(*)::int AS total FROM profiles WHERE status = 'active'");
        const joined = await count(
          run,
          "SELECT COUNT(*)::int AS total FROM profiles WHERE created_at > now() - interval '30 days'",
        );
        data.members = { active, joinedIn30Days: joined };
      })(),
    );
  }

  if (may(DASHBOARD_PERMISSIONS.assessments)) {
    work.push(
      (async () => {
        data.assessments = {
          submittedIn30Days: await count(
            run,
            `SELECT COUNT(*)::int AS total FROM attempts
              WHERE status = 'submitted' AND submitted_at > now() - interval '30 days'`,
          ),
        };
      })(),
    );
  }

  if (may(DASHBOARD_PERMISSIONS.prayer)) {
    work.push(
      (async () => {
        // Same boundary as /admin/prayer: the clause comes from the shared
        // helper, so a count can never exceed the rows that page would return.
        const filter = visibilityFilter(actor);
        data.prayer = {
          open: await count(
            run,
            `SELECT COUNT(*)::int AS total
               FROM prayer_requests r
              WHERE r.status = 'open' AND ${filter.clause}`,
            filter.params as readonly string[],
          ),
        };
      })(),
    );
  }

  // Visitor requests are not counted for anybody. See VISITS_PERMISSION_PENDING:
  // the catalogue needs a purpose-built key before this figure may be restored,
  // and `members.view` is not it.

  if (may(DASHBOARD_PERMISSIONS.activity)) {
    work.push(
      (async () => {
        // Only executed for holders of activity.view. Everyone else gets [],
        // so no record reaches a server component or a payload.
        data.recentActivity = await run<{
          id: string;
          action: string;
          summary: string | null;
          actor_email: string | null;
          created_at: string;
        }>(
          `SELECT id::text, action, summary, actor_email, created_at
             FROM activity_log ORDER BY created_at DESC LIMIT 8`,
        );
      })(),
    );
  }

  if (may(DASHBOARD_PERMISSIONS.drafts)) {
    work.push(
      (async () => {
        const rows = await run<{ teachings: number; quizzes: number }>(
          `SELECT
             (SELECT COUNT(*)::int FROM teachings WHERE is_published = false) AS teachings,
             (SELECT COUNT(*)::int FROM quizzes WHERE is_published = false) AS quizzes`,
        );
        data.draftCounts = rows[0] ?? { teachings: 0, quizzes: 0 };
      })(),
    );
  }

  await Promise.all(work);
  void now;
  return data;
}
