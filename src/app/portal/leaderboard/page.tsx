import { requireActor } from "@/lib/auth/guards";
import { getLeaderboard } from "@/lib/academy/scoring";
import { getCycle, listCycles } from "@/lib/academy/recognition";
import { periodKey, periodLabel, recentPeriods, formatInTimezone } from "@/lib/academy/periods";
import { Badge } from "@/components/ui";
import { getProfile } from "@/components/portal/data";
import Link from "next/link";

export const metadata = { title: "Monthly Ranking" };
export const dynamic = "force-dynamic";

export default async function PortalLeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const actor = await requireActor("/portal/leaderboard");
  const params = await searchParams;
  const period = /^\d{4}-\d{2}$/.test(params.period ?? "") ? (params.period as string) : periodKey(new Date());

  const [board, cycle, history, profile] = await Promise.all([
    getLeaderboard(period, { viewerId: actor.id, limit: 50 }),
    getCycle(period),
    listCycles(8),
    getProfile(actor.id),
  ]);

  const me = board.find((entry) => entry.isYou);
  const publishedCycles = history.filter((entry) => entry.status === "published");

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl text-ink">Monthly ranking</h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-stone">
            Rankings measure participation in learning activities — never spiritual worth. Only
            members who have consented appear by name; everyone else is shown as a member of the
            Embassy.
          </p>
        </div>
        <form method="get" className="flex items-center gap-2">
          <label htmlFor="period" className="sr-only">
            Reporting period
          </label>
          <select id="period" name="period" defaultValue={period} className="field-input !min-h-9 !py-1.5 !text-[12.5px]">
            {recentPeriods(12).map((value) => (
              <option key={value} value={value}>
                {periodLabel(value)}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-outline btn-sm">
            View
          </button>
        </form>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-stone/70">Your position</p>
          <p className="mt-1 font-display text-2xl text-ink">{me ? `#${me.rank}` : "—"}</p>
          <p className="mt-1 text-[11.5px] text-stone">
            {me ? `${me.points} points · ${me.quizzesCompleted} quiz(zes)` : "Complete an assessment to enter"}
          </p>
        </div>
        <div className="card p-5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-stone/70">Participants</p>
          <p className="mt-1 font-display text-2xl text-ink">{board.length}</p>
        </div>
        <div className="card p-5">
          <p className="text-[11px] uppercase tracking-[0.14em] text-stone/70">Recognition status</p>
          <p className="mt-1 text-[13px] font-semibold text-ink">
            {cycle?.status === "published"
              ? "Published"
              : cycle?.status === "approved"
                ? "Approved by the Head Pastor"
                : cycle?.status === "pending_approval"
                  ? "Awaiting approval"
                  : "Collecting results"}
          </p>
          {cycle?.publishedAt && (
            <p className="mt-1 text-[11px] text-stone">{formatInTimezone(cycle.publishedAt)}</p>
          )}
        </div>
      </div>

      {!profile?.leaderboardConsent && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-[12.5px] leading-relaxed text-amber-950">
            You are participating privately. Your name is hidden from other members.{" "}
            <Link href="/portal/profile" className="link-underline font-semibold">
              Turn on leaderboard visibility
            </Link>{" "}
            if you would like to be recognised by name.
          </p>
        </div>
      )}

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-[13px] font-semibold text-ink">{periodLabel(period)}</h2>
          <Badge tone="neutral">{board.length} ranked</Badge>
        </div>
        {board.length === 0 ? (
          <p className="px-5 py-10 text-center text-[13px] text-stone">
            No assessments have been completed for this month yet.
          </p>
        ) : (
          <ol className="divide-y divide-line">
            {board.map((entry) => (
              <li
                key={`${entry.rank}-${entry.displayName}`}
                className={`flex items-center gap-3 px-5 py-3 ${
                  entry.isYou ? "bg-[color-mix(in_oklab,var(--color-gold)_10%,white)]" : ""
                }`}
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    entry.rank === 1
                      ? "bg-gold text-ink"
                      : entry.rank <= 3
                        ? "bg-ink text-white"
                        : "bg-mist text-stone"
                  }`}
                >
                  {entry.rank}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-ink">
                    {entry.displayName}
                    {entry.isYou && <span className="ml-1.5 text-[10.5px] text-gold-deep">(you)</span>}
                  </p>
                  <p className="text-[10.5px] text-stone">
                    {entry.quizzesCompleted} quiz(zes) · best {entry.bestPercent}% ·{" "}
                    {entry.perfectScores} perfect
                  </p>
                </div>
                <span className="shrink-0 text-[12.5px] font-semibold text-ink">{entry.points} pts</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {publishedCycles.length > 0 && (
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-ink">Published recognition</h2>
          <ul className="mt-3 space-y-4">
            {publishedCycles.map((entry) => (
              <li key={entry.period}>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-deep">
                  {periodLabel(entry.period)}
                </p>
                {entry.winners && entry.winners.winners.length > 0 ? (
                  <p className="mt-1 text-[12.5px] text-ink/85">
                    {entry.winners.winners
                      .map((winner) => `${winner.rank}. ${winner.displayName}`)
                      .join(" · ")}
                  </p>
                ) : (
                  <p className="mt-1 text-[12.5px] text-stone">Announcement published with no named winners.</p>
                )}
                {entry.announcement && (
                  <p className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-stone">
                    {entry.announcement}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
