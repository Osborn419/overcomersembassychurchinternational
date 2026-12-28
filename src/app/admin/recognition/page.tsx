import { requireAdmin } from "@/lib/auth/guards";
import { can, ForbiddenError } from "@/lib/rbac";
import { getCycle, listCycles, loadRecognitionThreshold } from "@/lib/academy/recognition";
import { getLeaderboard, loadScoringRules } from "@/lib/academy/scoring";
import { periodKey, periodLabel, recentPeriods, formatInTimezone } from "@/lib/academy/periods";
import { Badge, Notice } from "@/components/ui";
import {
  PrepareRecognitionForm,
  ApproveRecognitionForm,
  PublishRecognitionForm,
} from "@/components/admin/recognition-forms";

export const metadata = { title: "Monthly recognition" };
export const dynamic = "force-dynamic";

export default async function RecognitionAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const actor = await requireAdmin("leaderboard.manage");
  if (!can(actor, "leaderboard.manage") && !can(actor, "leaderboard.approve")) {
    throw new ForbiddenError();
  }

  const params = await searchParams;
  const period = /^\d{4}-\d{2}$/.test(params.period ?? "") ? (params.period as string) : periodKey(new Date());

  const [cycle, board, rules, history, threshold] = await Promise.all([
    getCycle(period),
    getLeaderboard(period, { limit: 10 }),
    loadScoringRules(),
    listCycles(6),
    loadRecognitionThreshold(),
  ]);

  const months = recentPeriods(12).map((value) => ({ value, label: periodLabel(value) }));
  const winners = cycle?.winners?.winners ?? [];
  const isSuper = actor.role === "super_admin";
  // Shown so it is obvious which threshold will be applied — it is the value
  // from Admin → Settings, not a hard-coded constant.

  const suggestion =
    winners.length > 0
      ? `Congratulations to our top learners for ${periodLabel(period)}.\n\n${winners
          .map(
            (winner) =>
              `${winner.rank === 1 ? "First" : winner.rank === 2 ? "Second" : "Third"} — ${winner.displayName} (${winner.points} points)`,
          )
          .join("\n")}\n\nThank you to every member who studied and took an assessment this month. Keep growing in the Word — and remember that these rankings reflect learning participation, never spiritual worth.`
      : `Thank you to every member who studied and took an assessment in ${periodLabel(period)}.`;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl text-fg">Monthly recognition</h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
            Collect → prepare → approve → publish. Only the Head Pastor may approve and publish, and
            the announcement stays in the members&rsquo; portal.
          </p>
          <p className="mt-2 text-[12px] text-muted">
            Eligibility threshold: <strong>{threshold} points</strong> (set in Settings). Members who
            did not consent to being named are excluded and never unmasked.
          </p>
        </div>
        <form method="get" className="flex items-end gap-2">
          <div>
            <label htmlFor="period-select" className="field-label !text-[11.5px]">
              Month
            </label>
            <select id="period-select" name="period" defaultValue={period} className="field-input !min-h-9 !py-1.5 !text-[12.5px]">
              {months.map((month) => (
                <option key={month.value} value={month.value}>
                  {month.label}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn btn-outline btn-sm">
            View
          </button>
        </form>
      </header>

      {/* Status strip */}
      <div className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[10.5px] uppercase tracking-[0.16em] text-muted">{periodLabel(period)}</p>
            <p className="mt-1 font-display text-xl text-fg">
              {cycle?.status === "published"
                ? "Published"
                : cycle?.status === "approved"
                  ? "Approved — awaiting publication"
                  : cycle?.status === "pending_approval"
                    ? "Prepared — awaiting approval"
                    : "Collecting results"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {["collecting", "pending_approval", "approved", "published"].map((stage, index) => {
              const order = ["collecting", "pending_approval", "approved", "published"];
              const current = order.indexOf(cycle?.status ?? "collecting");
              const done = index <= current;
              return (
                <span
                  key={stage}
                  className={`rounded-full px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wide ${
                    done ? "bg-accent text-accent-fg" : "bg-subtle text-muted"
                  }`}
                >
                  {stage.replace("_", " ")}
                </span>
              );
            })}
          </div>
        </div>
        {cycle?.publishedAt && (
          <p className="mt-2 text-[11.5px] text-muted">
            Published {formatInTimezone(cycle.publishedAt)}
            {cycle.approvedAt && ` · Approved ${formatInTimezone(cycle.approvedAt)}`}
          </p>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">1 · Prepare the rankings</h2>
          <div className="mt-4">
            <PrepareRecognitionForm period={period} months={months} />
          </div>

          <div className="mt-5 rounded-xl border border-rule bg-subtle p-4">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-muted">
              Scoring rules in force
            </p>
            <ul className="mt-2 space-y-1 text-[11.5px] text-muted">
              <li>+{rules.participationPoints} points for every completed assessment</li>
              <li>+ best percentage per quiz added to the total</li>
              <li>+{rules.firstAttemptPassBonus} for passing on the first attempt</li>
              <li>+{rules.perfectBonus} for a perfect score</li>
              <li>Reporting timezone: {rules.timezone}</li>
            </ul>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">2 · Approve winners</h2>
          {!isSuper ? (
            <div className="mt-4">
              <Notice tone="warning" title="Head Pastor approval required">
                Only the Head Pastor (Super Admin) can approve winners. You can prepare the rankings
                and review them here; approval requires the Super Admin account.
              </Notice>
            </div>
          ) : cycle?.status === "published" ? (
            <p className="mt-4 text-[12.5px] text-muted">
              This month is published. {winners.length} winner(s) were recognised.
            </p>
          ) : cycle?.status === "approved" ? (
            <p className="mt-4 text-[12.5px] text-muted">
              Approved{cycle.approvedAt ? ` on ${formatInTimezone(cycle.approvedAt)}` : ""}. Continue to step 3.
            </p>
          ) : cycle ? (
            <div className="mt-4">
              <ApproveRecognitionForm
                period={period}
                winners={winners.map((winner) => ({
                  profileId: winner.profileId,
                  displayName: winner.displayName,
                  points: winner.points,
                }))}
              />
            </div>
          ) : (
            <p className="mt-4 text-[12.5px] text-muted">Prepare the rankings first (step 1).</p>
          )}
        </section>
      </div>

      <section className="card p-5">
        <h2 className="text-[13px] font-semibold text-fg">3 · Publish in the members’ portal</h2>
        {!isSuper ? (
          <div className="mt-4">
            <Notice tone="warning">Publishing requires the Head Pastor (Super Admin) account.</Notice>
          </div>
        ) : cycle?.status === "published" ? (
          <div className="mt-4 space-y-2">
            <Badge tone="success">Published</Badge>
            <p className="whitespace-pre-line text-[12.5px] leading-relaxed text-muted">
              {cycle.announcement}
            </p>
          </div>
        ) : cycle?.status === "approved" ? (
          <div className="mt-4">
            <PublishRecognitionForm period={period} suggestion={suggestion} />
          </div>
        ) : (
          <p className="mt-4 text-[12.5px] text-muted">
            Winners must be approved before publishing.
          </p>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-rule px-5 py-4">
          <h2 className="text-[13px] font-semibold text-fg">Current rankings — {periodLabel(period)}</h2>
        </div>
        {board.length === 0 ? (
          <p className="px-5 py-8 text-center text-[12.5px] text-muted">
            No assessed activity recorded for this month.
          </p>
        ) : (
          <ol className="divide-y divide-line">
            {board.map((entry) => (
              <li key={entry.rank} className="flex items-center gap-3 px-5 py-2.5">
                <span className="w-6 text-[11px] font-bold text-muted">{entry.rank}</span>
                <span className="flex-1 text-[12.5px] text-fg">
                  {entry.displayName}
                  {entry.anonymous && (
                    <span className="ml-1.5 rounded bg-subtle px-1.5 py-0.5 text-[9.5px] font-semibold uppercase text-muted">
                      no consent
                    </span>
                  )}
                </span>
                <span className="text-[11px] text-muted">{entry.quizzesCompleted} quizzes</span>
                <span className="text-[12px] font-semibold text-fg">{entry.points} pts</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="card p-5">
        <h2 className="text-[13px] font-semibold text-fg">Recent cycles</h2>
        <ul className="mt-3 space-y-2">
          {history.map((entry) => (
            <li key={entry.period} className="flex items-center justify-between gap-3 border-b border-rule pb-2 last:border-0">
              <span className="text-[12.5px] text-fg">{periodLabel(entry.period)}</span>
              <Badge
                tone={
                  entry.status === "published"
                    ? "success"
                    : entry.status === "approved"
                      ? "gold"
                      : entry.status === "pending_approval"
                        ? "warn"
                        : "neutral"
                }
              >
                {entry.status.replace("_", " ")}
              </Badge>
            </li>
          ))}
          {history.length === 0 && <li className="text-[12px] text-muted">No cycles recorded yet.</li>}
        </ul>
      </section>
    </div>
  );
}
