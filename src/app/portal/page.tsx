import Link from "next/link";
import { requireActor } from "@/lib/auth/guards";
import {
  getMyAttempts,
  getMyLearning,
  getNotifications,
  getProfile,
} from "@/components/portal/data";
import { getAnnouncements, getEvents, getTeachings } from "@/lib/content";
import { Badge, ButtonLink, ProgressBar } from "@/components/ui";
import { getLeaderboard } from "@/lib/academy/scoring";
import { periodKey, periodLabel, formatInTimezone } from "@/lib/academy/periods";

export const dynamic = "force-dynamic";

export default async function PortalDashboard() {
  const actor = await requireActor("/portal");
  const period = periodKey(new Date());

  const [learning, attempts, notifications, profile, announcements, events, teachings, board] =
    await Promise.all([
      getMyLearning(actor.id),
      getMyAttempts(actor.id, 4),
      getNotifications(actor.id, 4),
      getProfile(actor.id),
      getAnnouncements(3, "members"),
      getEvents(),
      getTeachings(),
      getLeaderboard(period, { viewerId: actor.id, limit: 5 }),
    ]);

  const nextTeaching =
    teachings.find((teaching) => !attempts.some((attempt) => attempt.teachingSlug === teaching.slug)) ??
    teachings[0];

  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Accra", hour: "2-digit", hour12: false }).format(
      new Date(),
    ),
  );
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName = actor.fullName.split(" ")[0];

  const completion = learning.totalPublished
    ? Math.round((learning.completed / learning.totalPublished) * 100)
    : 0;

  return (
    <div className="space-y-6">
      {/* Greeting */}
      <section className="relative overflow-hidden rounded-2xl border border-[color:var(--t-band-rule)] bg-band px-6 py-7 text-band-fg sm:px-8">
        <div className="grain absolute inset-0" />
        <div className="relative flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.26em] text-band-accent">
              {greeting}, {firstName}
            </p>
            <h1 className="mt-2 font-display text-[1.65rem] leading-tight sm:text-[2rem]">
              Welcome back to the Embassy.
            </h1>
            <p className="mt-2 max-w-lg text-[13.5px] leading-relaxed text-band-muted">
              {learning.rank
                ? `You are ranked #${learning.rank} of ${learning.totalRanked} for ${periodLabel(period)} with ${learning.monthPoints} points.`
                : `You have ${learning.monthPoints} points so far in ${periodLabel(period)}. Complete an assessment to join the ranking.`}
            </p>
          </div>
          <div className="flex shrink-0 gap-6">
            <div>
              <p className="font-display text-3xl text-band-accent">{learning.completed}</p>
              <p className="text-[11px] text-band-muted">Teachings done</p>
            </div>
            <div>
              <p className="font-display text-3xl text-band-accent">{learning.monthPoints}</p>
              <p className="text-[11px] text-band-muted">Points this month</p>
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Continue learning */}
        <section className="card p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-fg">Continue your learning</h2>
            <Link href="/portal/academy" className="text-[11.5px] font-semibold text-gold-deep">
              All teachings
            </Link>
          </div>

          <div className="mt-4">
            <ProgressBar
              value={completion}
              label={`${learning.completed} of ${learning.totalPublished} teachings complete`}
            />
          </div>

          {nextTeaching ? (
            <div className="mt-5 rounded-xl border border-rule bg-subtle p-4">
              <div className="flex items-center gap-2">
                <Badge tone="gold">{nextTeaching.series ?? "Teaching"}</Badge>
                <span className="text-[10.5px] text-muted">{nextTeaching.estimatedMinutes ?? 10} min</span>
              </div>
              <h3 className="mt-2 font-display text-lg text-fg">{nextTeaching.title}</h3>
              <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-muted">
                {nextTeaching.summary}
              </p>
              <div className="mt-3 flex gap-2">
                <ButtonLink href={`/portal/teachings/${nextTeaching.slug}`} size="sm">
                  Continue reading
                </ButtonLink>
                {nextTeaching.quizSlug && (
                  <ButtonLink href={`/academy/${nextTeaching.slug}#assessment`} variant="outline" size="sm">
                    Take assessment
                  </ButtonLink>
                )}
              </div>
            </div>
          ) : (
            <p className="mt-4 text-[13px] text-muted">New teachings are on the way.</p>
          )}

          {attempts.length > 0 && (
            <div className="mt-5">
              <h3 className="text-[12px] font-semibold text-fg">Recent results</h3>
              <ul className="mt-2 divide-y divide-line">
                {attempts.map((attempt) => (
                  <li key={attempt.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-[12.5px] font-medium text-fg">
                        {attempt.quizTitle.replace(" — Check Your Understanding", "").replace(" — Assessment", "")}
                      </p>
                      <p className="text-[10.5px] text-muted">
                        {attempt.submittedAt
                          ? formatInTimezone(attempt.submittedAt)
                          : attempt.status === "in_progress"
                            ? "In progress"
                            : attempt.status}
                      </p>
                    </div>
                    {attempt.scorePercent != null ? (
                      <Link
                        href={`/academy/result/${attempt.id}`}
                        className="shrink-0 rounded-full bg-subtle px-2.5 py-1 text-[11px] font-bold text-fg"
                      >
                        {attempt.scorePercent}%
                      </Link>
                    ) : (
                      <Link
                        href={`/academy/attempt/${attempt.id}`}
                        className="shrink-0 rounded-full bg-gold px-2.5 py-1 text-[11px] font-bold text-fg"
                      >
                        Resume
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Side column */}
        <div className="space-y-4">
          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold text-fg">This month</h2>
              <Badge tone="neutral">{periodLabel(period)}</Badge>
            </div>
            {board.length === 0 ? (
              <p className="mt-3 text-[12px] text-muted">No assessments completed yet this month.</p>
            ) : (
              <ol className="mt-3 space-y-2">
                {board.map((entry) => (
                  <li
                    key={entry.rank}
                    className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 ${
                      entry.isYou ? "bg-[color-mix(in oklab,var(--color-gold) 14%,var(--t-surface))]" : ""
                    }`}
                  >
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-subtle text-[10px] font-bold text-fg">
                      {entry.rank}
                    </span>
                    <span className="flex-1 truncate text-[12px] text-fg-soft">{entry.displayName}</span>
                    <span className="text-[11px] font-semibold text-gold-deep">{entry.points}</span>
                  </li>
                ))}
              </ol>
            )}
            <Link href="/portal/leaderboard" className="mt-3 inline-block text-[11.5px] font-semibold text-gold-deep">
              Full ranking →
            </Link>
          </section>

          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold text-fg">Notifications</h2>
              <Link href="/portal/notifications" className="text-[11px] text-muted">
                All
              </Link>
            </div>
            {notifications.length === 0 ? (
              <p className="mt-3 text-[12px] text-muted">Nothing new.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {notifications.map((notification) => (
                  <li key={notification.id} className="border-b border-rule pb-2.5 last:border-0 last:pb-0">
                    <p className="text-[12px] font-medium text-fg">{notification.title}</p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted">
                      {notification.body}
                    </p>
                    <p className="mt-1 text-[10px] text-muted">
                      {formatInTimezone(notification.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-fg">Church announcements</h2>
            <Link href="/portal/announcements" className="text-[11.5px] font-semibold text-gold-deep">
              All
            </Link>
          </div>
          <ul className="mt-3 space-y-3">
            {announcements.map((announcement) => (
              <li key={announcement.id}>
                <div className="flex items-center gap-2">
                  {announcement.importance === "high" && <Badge tone="gold">Important</Badge>}
                  <p className="text-[12.5px] font-medium text-fg">{announcement.title}</p>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-muted">
                  {announcement.body}
                </p>
              </li>
            ))}
            {announcements.length === 0 && (
              <li className="text-[12px] text-muted">No announcements at the moment.</li>
            )}
          </ul>
        </section>

        <section className="card p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-fg">Upcoming events</h2>
            <Link href="/portal/events" className="text-[11.5px] font-semibold text-gold-deep">
              All
            </Link>
          </div>
          <ul className="mt-3 space-y-3">
            {events.slice(0, 3).map((event) => (
              <li key={event.id} className="flex items-start gap-3">
                <div className="w-10 shrink-0 rounded-lg bg-subtle py-1 text-center">
                  <p className="text-[13px] font-bold leading-none text-fg">
                    {event.startsAt ? new Date(event.startsAt).getDate() : "—"}
                  </p>
                  <p className="text-[8.5px] uppercase tracking-wide text-muted">
                    {event.startsAt
                      ? formatInTimezone(event.startsAt, event.timezone, { month: "short" })
                      : "TBC"}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[12.5px] font-medium text-fg">{event.title}</p>
                  <p className="line-clamp-1 text-[11px] text-muted">{event.summary}</p>
                </div>
              </li>
            ))}
            {events.length === 0 && (
              <li className="text-[12px] text-muted">The programme calendar is being confirmed.</li>
            )}
          </ul>
        </section>
      </div>

      {profile && !profile.leaderboardConsent && (
        <div className="rounded-xl border border-rule bg-surface p-4">
          <p className="text-[12.5px] text-muted">
            Your name is currently private on the leaderboard — you appear as &ldquo;A member of the
            Embassy&rdquo;.{" "}
            <Link href="/portal/profile" className="link-underline font-semibold text-gold-deep">
              Change your privacy preference
            </Link>
            .
          </p>
        </div>
      )}
    </div>
  );
}
