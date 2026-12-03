import Link from "next/link";
import type { Metadata } from "next";
import { LogoMark } from "@/components/brand/logo";
import { VerseBand } from "@/components/site/verse-band";
import { AnnouncementTicker } from "@/components/site/announcement-ticker";
import { Badge, ButtonLink, SectionHeading, AwaitingConfirmation, PendingBadge } from "@/components/ui";
import {
  getAnnouncements,
  getBranches,
  getPublishedRecognition,
  getTeachings,
} from "@/lib/content";
import { CHURCH, PENDING_VERIFICATION } from "@/lib/church";
import { getLeaderboard } from "@/lib/academy/scoring";
import { periodKey, periodLabel } from "@/lib/academy/periods";

export const metadata: Metadata = {
  title: `${CHURCH.name} — ${CHURCH.motto}`,
  description:
    "Worship, the Word and a family of overcomers. Explore sermons, the Overcomers Teaching Academy, service times and members' portal.",
};

export const revalidate = 60;

export default async function HomePage() {
  const [announcements, teachings, branches, recognition] = await Promise.all([
    getAnnouncements(3).catch(() => []),
    getTeachings({ limit: 3 }).catch(() => []),
    getBranches().catch(() => []),
    getPublishedRecognition(1).catch(() => []),
  ]);
  const leaderboard = await getLeaderboard(periodKey(new Date()), { limit: 3 }).catch(() => []);
  const headquarters = branches.find((branch) => branch.isHeadquarters) ?? branches[0];

  return (
    <>
      {/* ---------------------------------------------------------------- hero */}
      <section className="relative isolate flex min-h-[92svh] items-end overflow-hidden bg-ink pb-16 pt-32 text-white sm:items-center sm:pb-24">
        <div aria-hidden className="absolute inset-0 -z-10">
          <div className="absolute inset-0 bg-[radial-gradient(120%_100%_at_50%_-20%,#16233d_0%,#0b1428_45%,#070b16_100%)]" />
          <div className="grain absolute inset-0" />
          <div className="absolute -left-32 top-1/3 h-96 w-96 rounded-full bg-gold/[0.07] blur-3xl" />
          <div className="absolute -right-24 bottom-0 h-80 w-80 rounded-full bg-[#1b3358]/40 blur-3xl" />
          {/* Faint emblem watermark */}
          <div className="absolute right-[-6%] top-1/2 hidden -translate-y-1/2 opacity-[0.055] lg:block">
            <LogoMark size={620} tone="light" withAccent={false} />
          </div>
        </div>

        <div className="container-page relative w-full">
          <div className="max-w-3xl">
            <div className="flex animate-[var(--animate-fade)] items-center gap-3">
              <span className="h-px w-10 bg-gold" />
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.34em] text-gold-soft">
                {CHURCH.motto}
              </span>
            </div>

            <h1 className="mt-7 animate-[var(--animate-rise)] font-display text-[2.6rem] font-medium leading-[1.06] tracking-[-0.02em] text-white sm:text-[3.6rem] lg:text-[4.15rem]">
              A family of overcomers,
              <span className="block text-gold-soft">reaching the nations.</span>
            </h1>

            <p className="mt-7 max-w-xl animate-[var(--animate-rise)] text-[1.0625rem] leading-relaxed text-white/70 [animation-delay:120ms]">
              Welcome to {CHURCH.name}. Under the leadership of{" "}
              <span className="text-white/90">{CHURCH.headPastor.name}</span>, we worship God,
              teach His Word without compromise, and raise believers who live above every
              circumstance.
            </p>

            <div className="mt-10 flex animate-[var(--animate-rise)] flex-wrap items-center gap-3 [animation-delay:220ms]">
              <ButtonLink href="/visit" variant="primary">
                Plan your first visit
              </ButtonLink>
              <ButtonLink href="/academy" variant="ghost-light">
                Enter the Teaching Academy
              </ButtonLink>
            </div>

            <dl className="mt-14 grid max-w-lg animate-[var(--animate-fade)] grid-cols-3 gap-6 border-t border-white/10 pt-7 [animation-delay:300ms]">
              {[
                { value: "6", label: "Academy teachings", hint: "Foundation → Leadership" },
                { value: "6", label: "Marked quizzes", hint: "Server-side marking" },
                { value: "1", label: "Global family", hint: "Ghana & the nations" },
              ].map((stat) => (
                <div key={stat.label}>
                  <dd className="font-display text-2xl text-gold-soft">{stat.value}</dd>
                  <dt className="mt-1 text-[12px] font-medium text-white/75">{stat.label}</dt>
                  <dd className="text-[10.5px] text-white/40">{stat.hint}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {announcements.length > 0 && <AnnouncementTicker announcements={announcements} />}

      {/* ------------------------------------------------------------- pillars */}
      <section className="bg-parchment py-20 sm:py-24">
        <div className="container-page">
          <SectionHeading
            eyebrow="Who we are"
            title="An embassy of heaven, planted for the nations."
            intro="Everything at the Embassy flows from three convictions: God's presence is our priority, His Word is our foundation, and people are our assignment."
          />

          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {[
              {
                title: "Worship",
                body: "Gatherings that honour God and welcome the seeker — where the presence of God is expected, not merely acknowledged.",
                icon: (
                  <path d="M12 3v18M7 8l5-5 5 5M5 21h14" strokeLinecap="round" strokeLinejoin="round" />
                ),
              },
              {
                title: "The Word",
                body: "Teaching that is plain, faithful and practical. Our Academy carries the same doctrine from the pulpit into your week.",
                icon: <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5V5.5ZM8 7h8M8 11h6" strokeLinecap="round" strokeLinejoin="round" />,
              },
              {
                title: "Family",
                body: "A church where you are known by name, prayed for personally, and given room to grow into your calling.",
                icon: <path d="M12 20s-7-4.35-7-9a4 4 0 0 1 7-2.65A4 4 0 0 1 19 11c0 4.65-7 9-7 9Z" strokeLinecap="round" strokeLinejoin="round" />,
              },
            ].map((pillar) => (
              <article
                key={pillar.title}
                className="card card-hover group relative overflow-hidden p-7"
              >
                <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-mist text-gold-deep">
                  <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                    {pillar.icon}
                  </svg>
                </div>
                <h3 className="text-xl text-ink">{pillar.title}</h3>
                <p className="mt-2.5 text-[14px] leading-relaxed text-stone">{pillar.body}</p>
                <span
                  aria-hidden
                  className="absolute inset-x-0 bottom-0 h-px scale-x-0 bg-gradient-to-r from-transparent via-gold to-transparent transition-transform duration-500 group-hover:scale-x-100"
                />
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- head pastor */}
      <section className="border-y border-line bg-white py-20 sm:py-24">
        <div className="container-page grid items-center gap-12 lg:grid-cols-[0.85fr_1fr]">
          <div className="relative">
            <div className="relative overflow-hidden rounded-[22px] border border-line bg-[radial-gradient(120%_120%_at_30%_0%,#16233d_0%,#0b1428_60%,#070b16_100%)] p-10 text-center">
              <div className="grain absolute inset-0" />
              <div className="relative flex flex-col items-center">
                <LogoMark size={104} tone="light" />
                <p className="mt-8 text-[10px] font-semibold uppercase tracking-[0.32em] text-gold-soft">
                  {CHURCH.motto}
                </p>
                <div className="mt-6 h-px w-16 bg-gold/40" />
                <p className="mt-6 font-display text-lg text-white">{CHURCH.headPastor.name}</p>
                <p className="mt-1 text-[11px] uppercase tracking-[0.24em] text-white/45">
                  {CHURCH.headPastor.title}
                </p>
              </div>
            </div>
            <div className="mt-3 flex justify-center">
              <PendingBadge label="Official portrait & biography awaiting confirmation" />
            </div>
          </div>

          <div>
            <SectionHeading
              eyebrow="Our shepherd"
              title="Led with integrity, taught with clarity."
              intro="Prophet Robert Darko Frimpong carries the vision of Overcomers Embassy Church International as Head Pastor — the highest office in the church, with final responsibility for doctrine, discipline and the recognition of members."
            />
            <div className="mt-8 space-y-4">
              {[
                "Authoritative oversight of teaching and doctrine.",
                "Approval of every monthly recognition before it is announced.",
                "Accountable governance: every administrative action is logged.",
              ].map((line) => (
                <div key={line} className="flex items-start gap-3">
                  <span className="mt-1.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_oklab,var(--color-gold)_20%,white)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-gold-deep" />
                  </span>
                  <p className="text-[14.5px] leading-relaxed text-stone">{line}</p>
                </div>
              ))}
            </div>
            <div className="mt-8">
              <AwaitingConfirmation
                compact
                subject={PENDING_VERIFICATION.pastorProfile.subject}
                needs={PENDING_VERIFICATION.pastorProfile.needs}
              />
            </div>
            <div className="mt-7">
              <ButtonLink href="/about#pastor" variant="outline" size="sm">
                Read the full profile
              </ButtonLink>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------- academy */}
      <section className="relative overflow-hidden bg-ink py-20 text-white sm:py-24">
        <div aria-hidden className="absolute inset-0 opacity-70">
          <div className="absolute -right-20 top-10 h-72 w-72 rounded-full bg-gold/10 blur-3xl" />
        </div>
        <div className="container-page relative">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <SectionHeading
              light
              eyebrow="Overcomers Teaching Academy"
              title="Grow in the Word. Be recognised for it."
              intro="Read a teaching, take a marked assessment and see your progress accumulate across the month. Scores are calculated on the server — never in the browser."
            />
            <ButtonLink href="/academy" variant="primary" size="sm" className="shrink-0">
              Browse all teachings
            </ButtonLink>
          </div>

          <div className="mt-12 grid gap-4 md:grid-cols-3">
            {teachings.map((teaching) => (
              <Link
                key={teaching.id}
                href={`/academy/${teaching.slug}`}
                className="group rounded-2xl border border-white/10 bg-white/[0.04] p-6 transition-colors hover:border-gold/40 hover:bg-white/[0.07]"
              >
                <div className="flex items-center gap-2">
                  <Badge tone="gold">{teaching.series ?? "Teaching"}</Badge>
                  <span className="text-[10.5px] uppercase tracking-[0.14em] text-white/40">
                    {teaching.estimatedMinutes ?? 10} min
                  </span>
                </div>
                <h3 className="mt-4 font-display text-xl leading-snug text-white group-hover:text-gold-soft">
                  {teaching.title}
                </h3>
                <p className="mt-2 line-clamp-3 text-[13.5px] leading-relaxed text-white/55">
                  {teaching.summary}
                </p>
                <p className="mt-5 flex items-center gap-1.5 text-[12px] font-semibold text-gold-soft">
                  {teaching.questionCount > 0
                    ? `${teaching.questionCount}-question assessment`
                    : "Read the teaching"}
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </p>
              </Link>
            ))}
          </div>

          {/* Recognition preview */}
          <div className="mt-14 grid gap-5 rounded-2xl border border-white/10 bg-white/[0.03] p-6 md:grid-cols-[1.1fr_1fr] md:p-8">
            <div>
              <p className="eyebrow text-gold-soft">Monthly recognition</p>
              <h3 className="mt-3 font-display text-2xl text-white">
                {recognition.length > 0
                  ? `${periodLabel(recognition[0].period)} — congratulations`
                  : `${periodLabel(periodKey(new Date()))} rankings`}
              </h3>
              <p className="mt-3 text-[13.5px] leading-relaxed text-white/60">
                Rankings reflect learning participation — never spiritual worth. Members appear
                by name only with their consent; otherwise they are shown as a member of the
                Embassy. The Head Pastor approves every announcement before publication.
              </p>
              <Link
                href="/leaderboard"
                className="mt-5 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-gold-soft hover:text-white"
              >
                View the leaderboard
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
            </div>
            <div className="rounded-xl border border-white/10 bg-ink/60 p-4">
              {leaderboard.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-white/50">
                  No quiz activity recorded yet this month.
                </p>
              ) : (
                <ol className="space-y-2.5">
                  {leaderboard.map((entry) => (
                    <li key={entry.rank} className="flex items-center gap-3">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                          entry.rank === 1
                            ? "bg-gold text-ink"
                            : entry.rank === 2
                              ? "bg-white/25 text-white"
                              : "bg-white/12 text-white/80"
                        }`}
                      >
                        {entry.rank}
                      </span>
                      <span className="flex-1 truncate text-[13px] text-white/80">
                        {entry.displayName}
                      </span>
                      <span className="text-[12px] font-semibold text-gold-soft">
                        {entry.points} pts
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      </section>

      <VerseBand />

      {/* ------------------------------------------------------- visit & branch */}
      <section className="bg-parchment py-20 sm:py-24">
        <div className="container-page grid gap-10 lg:grid-cols-2">
          <div>
            <SectionHeading
              eyebrow="First time?"
              title="Come as you are. Leave with family."
              intro="Tell us you're coming and a member of our welcome team will meet you at the door, show you where to sit and answer every question — no pressure, no spotlight."
            />
            <ul className="mt-8 space-y-5">
              {[
                { title: "What to expect", body: "Warm welcome, heartfelt worship, a clear message from the Word, and prayer." },
                { title: "What to wear", body: "Come comfortably. You will find everything from traditional dress to smart casual." },
                { title: "Children", body: "Children are welcome with you; ask the welcome team about dedicated arrangements." },
              ].map((item) => (
                <li key={item.title} className="flex gap-3">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
                  <div>
                    <p className="text-[14px] font-semibold text-ink">{item.title}</p>
                    <p className="mt-0.5 text-[13.5px] leading-relaxed text-stone">{item.body}</p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-9 flex flex-wrap gap-3">
              <ButtonLink href="/visit" variant="ink" size="sm">
                Plan my visit
              </ButtonLink>
              <ButtonLink href="/branches" variant="outline" size="sm">
                Find a branch
              </ButtonLink>
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="relative h-44 overflow-hidden bg-ink">
              <div className="grain absolute inset-0" />
              <div className="absolute inset-0 bg-[radial-gradient(80%_80%_at_50%_0%,#1a2b4a_0%,#0b1428_70%)]" />
              {/* Decorative map grid — clearly not a real map, until GPS is confirmed */}
              <svg className="absolute inset-0 h-full w-full opacity-25" aria-hidden>
                <defs>
                  <pattern id="grid" width="34" height="34" patternUnits="userSpaceOnUse">
                    <path d="M34 0H0v34" fill="none" stroke="#C8A45C" strokeWidth="0.6" />
                  </pattern>
                </defs>
                <rect width="100%" height="100%" fill="url(#grid)" />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="mb-2 flex h-9 w-9 items-center justify-center rounded-full border border-gold/40 bg-ink/70">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#E4CE9B" strokeWidth="1.6">
                    <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" />
                    <circle cx="12" cy="10" r="2.4" />
                  </svg>
                </span>
                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-soft">
                  Interactive GPS map
                </p>
                <p className="mt-1 text-[11px] text-white/45">Awaiting verified coordinates</p>
              </div>
            </div>
            <div className="p-6">
              <div className="flex items-center gap-2">
                <h3 className="text-lg text-ink">
                  {headquarters?.name ?? "Headquarters"}
                </h3>
                <PendingBadge label="Details pending" />
              </div>
              <p className="mt-2 text-[13.5px] leading-relaxed text-stone">
                {headquarters?.notes ??
                  "The church's verified address, GPS coordinates and service times will appear here as soon as they are confirmed."}
              </p>
              <div className="mt-4 grid grid-cols-2 gap-3">
                {["Address", "City", "GPS", "Phone"].map((field) => (
                  <div key={field} className="rounded-lg border border-dashed border-line px-3 py-2">
                    <p className="text-[9.5px] font-semibold uppercase tracking-[0.14em] text-stone/70">
                      {field}
                    </p>
                    <p className="mt-0.5 text-[12px] text-stone/50">Awaiting confirmation</p>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-[12px] text-stone/70">
                We never publish an address, GPS coordinate or service time that the church has
                not verified.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------------- join */}
      <section className="bg-white py-20 sm:py-24">
        <div className="container-page">
          <div className="relative overflow-hidden rounded-[24px] border border-line bg-[radial-gradient(110%_140%_at_0%_0%,#16233d_0%,#0b1428_55%,#070b16_100%)] px-7 py-14 text-center text-white sm:px-14">
            <div className="grain absolute inset-0" />
            <div className="relative mx-auto max-w-2xl">
              <p className="eyebrow text-gold-soft">Members&rsquo; platform</p>
              <h2 className="mt-4 font-display text-[1.9rem] leading-tight sm:text-[2.5rem]">
                One account. The whole Embassy.
              </h2>
              <p className="mt-4 text-[15px] leading-relaxed text-white/65">
                Register once to access teachings and assessments, track your progress, receive
                announcements, register for events and manage your prayer requests privately.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <ButtonLink href="/register" variant="primary">
                  Create your account
                </ButtonLink>
                <ButtonLink href="/login" variant="ghost-light">
                  I already have an account
                </ButtonLink>
              </div>
              <p className="mt-6 text-[11.5px] text-white/40">
                Your privacy is protected. Leaderboard visibility is optional and prayer requests
                are never made public.
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
