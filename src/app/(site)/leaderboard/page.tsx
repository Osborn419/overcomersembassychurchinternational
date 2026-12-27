import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import Link from "next/link";
import { PageHero } from "@/components/site/page-hero";
import { Badge, ButtonLink, EmptyState } from "@/components/ui";
import { getLeaderboard } from "@/lib/academy/scoring";
import { listCycles } from "@/lib/academy/recognition";
import { periodKey, periodLabel, recentPeriods } from "@/lib/academy/periods";
import { getSettings } from "@/lib/content";

export const metadata: Metadata = publicPageMetadata({
  title: "Monthly Learning Recognition",
  description:
    "The monthly recognition list for Overcomers Embassy Church International — celebrating members who invest in the Word through the Teaching Academy.",
  path: "/leaderboard",
  robots: { index: false, follow: true },
});

export const dynamic = "force-dynamic";

export default async function PublicLeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const params = await searchParams;
  const settings = await getSettings();
  const period = /^\d{4}-\d{2}$/.test(params.period ?? "") ? (params.period as string) : periodKey(new Date());

  if (!settings.publicByDefault) {
    return (
      <>
        <PageHero
          eyebrow="Recognition"
          title="Monthly recognition."
          intro="Household rankings are shared inside the members' portal. Public sharing is enabled by the church when the leadership is ready."
        />
        <div className="container-page py-16">
          <EmptyState
            title="This month's list is shared with members"
            body="Recognition is reviewed by the Head Pastor before any public announcement. Sign in to see your own progress and the current participation ranking."
            action={
              <div className="flex flex-wrap gap-2">
                <ButtonLink href="/login">Sign in</ButtonLink>
                <ButtonLink href="/academy" variant="outline">
                  Explore the Academy
                </ButtonLink>
              </div>
            }
          />
        </div>
      </>
    );
  }

  const [board, history] = await Promise.all([getLeaderboard(period, { limit: 10 }), listCycles(6)]);
  const published = history.filter((cycle) => cycle.status === "published");
  const celebrating = board.slice(0, 3);
  const rest = board.slice(3);

  return (
    <>
      <PageHero
        eyebrow="Recognition"
        title="We are on top — together."
        intro="Each month we celebrate members who are growing in the Word through the Teaching Academy. This is a celebration of participation in learning, never a measure of anyone's spiritual worth."
      />

      <div className="container-page py-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl text-fg">{periodLabel(period)}</h2>
            <p className="mt-1 text-[13px] text-muted">
              Only members who consent to public display are named. Everyone else appears as a member of
              the Embassy.
            </p>
          </div>
          <form method="get" className="flex items-end gap-2">
            <label htmlFor="period" className="sr-only">
              Month
            </label>
            <select
              id="period"
              name="period"
              defaultValue={period}
              className="field-input !min-h-9 !py-1.5 !text-[12.5px]"
            >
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
        </div>

        {board.length === 0 ? (
          <div className="mt-8">
            <EmptyState
              title="No results recorded for this month yet"
              body="Scores appear once members complete published assessments. Take a teaching and an assessment to be part of next month's list."
              action={<ButtonLink href="/academy">Enter the Academy</ButtonLink>}
            />
          </div>
        ) : (
          <>
            <ol className="mt-8 grid gap-4 sm:grid-cols-3">
              {celebrating.map((entry) => (
                <li key={entry.rank} className="card overflow-hidden p-6 text-center">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-gold/15 font-display text-xl text-gold-deep">
                    {entry.rank}
                  </div>
                  <p className="mt-3 font-display text-lg text-fg">{entry.displayName}</p>
                  <p className="mt-1 text-[12px] text-muted">
                    {entry.points} points · {entry.quizzesCompleted} assessment
                    {entry.quizzesCompleted === 1 ? "" : "s"}
                  </p>
                  <p className="mt-2 text-[11px] uppercase tracking-[0.14em] text-gold-deep">
                    {entry.rank === 1 ? "First place" : entry.rank === 2 ? "Second place" : "Third place"}
                  </p>
                </li>
              ))}
            </ol>

            {rest.length > 0 && (
              <div className="card mt-6 overflow-hidden">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Member</th>
                      <th>Points</th>
                      <th>Assessments</th>
                      <th>Best score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rest.map((entry) => (
                      <tr key={entry.rank}>
                        <td className="text-[12px] font-semibold text-fg">{entry.rank}</td>
                        <td className="text-[12.5px] text-fg-soft">{entry.displayName}</td>
                        <td className="text-[12px] text-muted">{entry.points}</td>
                        <td className="text-[12px] text-muted">{entry.quizzesCompleted}</td>
                        <td className="text-[12px] text-muted">{entry.bestPercent}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        <section className="mt-14" aria-labelledby="history">
          <h2 id="history" className="font-display text-2xl text-fg">
            Past recognitions
          </h2>
          {published.length === 0 ? (
            <p className="mt-2 text-[13px] text-muted">
              Approved monthly recognitions will be archived here, with the Head Pastor&apos;s approval
              recorded for each one.
            </p>
          ) : (
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {published.map((cycle) => (
                <li key={cycle.id} className="card p-5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-display text-lg text-fg">{periodLabel(cycle.period)}</p>
                    <Badge tone="success">Approved &amp; published</Badge>
                  </div>
                  {cycle.announcement && (
                    <p className="mt-2 whitespace-pre-line text-[12.5px] leading-relaxed text-muted">
                      {cycle.announcement}
                    </p>
                  )}
                  <Link
                    href={`/leaderboard?period=${cycle.period}`}
                    className="link-underline mt-2 inline-block text-[11.5px] font-semibold text-gold-deep"
                  >
                    View that month
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="mt-12 rounded-[16px] border border-rule bg-surface p-6">
          <h2 className="font-display text-lg text-fg">How recognition works</h2>
          <ul className="mt-3 space-y-2 text-[12.5px] leading-relaxed text-muted">
            <li>· <strong>Official all-time best score:</strong> Only your highest score for each assessment counts as your official recorded score. A lower or equal subsequent attempt never reduces it, and full attempt history is preserved separately.</li>
            <li>· <strong>Monthly leaderboard rule:</strong> Participation points and first-attempt bonuses are awarded once per assessment in the month you first complete it. Retrying an assessment in a later month earns points only if you set a strictly higher new all-time best score (improvement delta only; zero points for equal or lower retries).</li>
            <li>· Perfect-score bonuses are awarded once per assessment the first time you reach 100%.</li>
            <li>· Ties break by perfect scores, highest single-quiz best score, then earliest achievement time.</li>
            <li>· The month resets automatically in the church&apos;s reporting timezone.</li>
            <li>· The Head Pastor reviews and approves winners before any public announcement.</li>
            <li>· You choose in your profile whether your name appears publicly.</li>
          </ul>
          <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
            Scripture calls us to grow in grace and knowledge (2 Peter 3:18). This list celebrates
            diligence in study — it does not rank anyone&apos;s standing with God.
          </p>
        </div>
      </div>
    </>
  );
}
