import { requireActor } from "@/lib/auth/guards";
import { getMyAchievements } from "@/components/portal/data";
import { EmptyState, ButtonLink, Badge } from "@/components/ui";
import { periodLabel } from "@/lib/academy/periods";
import { formatInTimezone } from "@/lib/academy/periods";

export const metadata = { title: "Achievements" };
export const dynamic = "force-dynamic";

export default async function AchievementsPage() {
  const actor = await requireActor("/portal/achievements");
  const achievements = await getMyAchievements(actor.id);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Achievements &amp; certificates</h1>
        <p className="mt-1 text-[13px] text-muted">
          Recognition is awarded after the Head Pastor approves each month&rsquo;s winners.
        </p>
      </header>

      {achievements.length === 0 ? (
        <EmptyState
          title="No achievements yet"
          body="Complete assessments consistently through the month. Each month's top three learners receive recognition once approved by the Head Pastor."
          action={<ButtonLink href="/portal/academy" size="sm">Continue learning</ButtonLink>}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {achievements.map((achievement) => (
            <article key={achievement.id} className="card overflow-hidden">
              <div className="relative bg-band px-5 py-6 text-center text-band-fg">
                <div className="grain absolute inset-0" />
                <div className="relative">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-band-accent">
                    {periodLabel(achievement.period ?? "")}
                  </p>
                  <p className="mt-2 font-display text-lg">{achievement.label}</p>
                  {achievement.certificateNo && (
                    <p className="mt-1 text-[10.5px] tracking-[0.14em] text-band-muted">
                      {achievement.certificateNo}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center justify-between px-5 py-3">
                <Badge tone="gold">Verified</Badge>
                <span className="text-[11px] text-muted">
                  Awarded {formatInTimezone(achievement.awardedAt)}
                </span>
              </div>
              <div className="border-t border-rule px-5 py-3">
                <ButtonLink
                  href={`/portal/achievements/${achievement.id}`}
                  variant="outline"
                  size="sm"
                  className="w-full"
                >
                  View certificate
                </ButtonLink>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="rounded-xl border border-rule bg-surface p-5">
        <p className="text-[12px] leading-relaxed text-muted">
          <span className="font-semibold text-fg">A note on recognition.</span> Monthly rankings
          reflect participation in learning activities only. They are not a measure of spiritual
          maturity or worth, and they are never published until the Head Pastor has approved them.
        </p>
      </div>
    </div>
  );
}
