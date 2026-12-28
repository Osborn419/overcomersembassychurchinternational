import Link from "next/link";
import type { Metadata } from "next";
import { publicPageMetadata } from "@/lib/site-metadata";
import { LogoMark } from "@/components/brand/logo";
import { PastorVisual } from "@/components/brand/pastor-visual";
import { CongregationPhoto, GalleryGrid } from "@/components/site/gallery-grid";
import { VerseBand } from "@/components/site/verse-band";
import { ProgrammeStrip } from "@/components/site/programme-strip";
import { ChurchLocation } from "@/components/site/church-location";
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

export const metadata: Metadata = publicPageMetadata({
  title: `${CHURCH.name} — ${CHURCH.motto}`,
  description:
    "Worship, the Word and a family of overcomers. Explore sermons, the Overcomers Teaching Academy, service times and members' portal.",
  path: "/",
  titleAbsolute: true,
});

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
      <section className="relative isolate flex min-h-[92svh] items-end overflow-hidden bg-band pb-16 pt-40 text-band-fg sm:items-center sm:pb-24">
        <div aria-hidden className="absolute inset-0 -z-10">
          <div className="absolute inset-0 bg-[radial-gradient(120%_100%_at_50%_-20%,var(--t-band-soft)_0%,var(--t-band)_45%,var(--t-band)_100%)]" />
          <div className="grain absolute inset-0 opacity-50" />
          <div className="absolute -left-32 top-1/3 h-96 w-96 rounded-full bg-[var(--color-gold)]/[0.07] blur-3xl" />
          <div className="absolute -right-24 bottom-0 h-80 w-80 rounded-full bg-[var(--color-gold)]/[0.05] blur-3xl" />
          {/* A single hairline of gold at the base of the opening screen. It is
              the only ornament, and it works on both grounds. */}
          <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[color:var(--t-band-accent)]/35 to-transparent" />
          {/* The ghost wordmark was removed here: with the portrait now occupying
              this side of the composition it sat directly behind the frame and
              read as broken text rather than a watermark. */}
        </div>

        <div className="container-page relative w-full">
          <div className="grid items-center gap-14 lg:grid-cols-[1.15fr_0.85fr] lg:gap-10">
            <div className="max-w-3xl">
            <div className="flex animate-[var(--animate-fade)] items-center gap-3">
              <span className="h-px w-10 bg-gold" />
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.34em] text-[color:var(--t-band-accent)]">
                {CHURCH.motto}
              </span>
            </div>

            <h1 className="mt-7 animate-[var(--animate-rise)] font-display text-[2.6rem] font-medium leading-[1.06] tracking-[-0.02em] text-band-fg sm:text-[3.6rem] lg:text-[4.15rem]">
              A family of overcomers,
              <span className="block text-[color:var(--t-band-accent)]">reaching the nations.</span>
            </h1>

            <p className="mt-7 max-w-xl animate-[var(--animate-rise)] text-[1.0625rem] leading-relaxed text-band-muted [animation-delay:120ms]">
              Welcome to {CHURCH.name}. Under the leadership of{" "}
              <span className="text-band-fg">{CHURCH.headPastor.name}</span>, we worship God,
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

            <div
              className="mt-14 grid animate-[var(--animate-fade)] gap-4 border-t border-[color:var(--t-band-rule)] pt-7 sm:grid-cols-3 sm:gap-5 [animation-delay:300ms]"
              aria-label="Our church at a glance"
            >
              {[
                { label: "Biblical teaching", hint: "Rooted in the Word.", href: "/sermons" },
                { label: "Learning and growth", hint: "Growing through the Teaching Academy.", href: "/academy" },
                { label: "A global family", hint: "Ghana and the nations.", href: "/about" },
              ].map((highlight) => (
                <Link
                  key={highlight.label}
                  href={highlight.href}
                  className="group min-w-0 rounded-md outline-offset-4 focus-visible:outline-2 focus-visible:outline-gold"
                >
                  <span className="flex items-center gap-2 text-[12px] font-semibold tracking-wide text-band-fg sm:block">
                    <span aria-hidden className="h-px w-5 shrink-0 bg-[color:var(--t-band-accent)] sm:mb-2 sm:block sm:w-6" />
                    {highlight.label}
                  </span>
                  <span className="mt-1 block text-[11.5px] leading-relaxed text-band-muted sm:mt-2">
                    {highlight.hint}
                  </span>
                </Link>
              ))}
            </div>
          </div>

          {/* The Head Pastor, as the face of the welcome. The portrait frame is
              hidden below `lg` so the opening screen stays typographic and fast
              on a phone, and the full introduction follows further down. */}
          <div className="relative mx-auto hidden w-full max-w-[340px] lg:block xl:max-w-[380px]">
            <div
              aria-hidden
              className="absolute -inset-3 rounded-[28px] bg-[linear-gradient(160deg,rgba(196,160,90,0.35),transparent_60%)] opacity-60 blur-lg"
            />
            <PastorVisual slot="hero" aspect="aspect-[3/4]" size="lg" priority />
            <div className="mt-4 flex items-start justify-between gap-4 text-[10.5px] uppercase tracking-[0.16em] text-band-muted">
              <span>
                <span className="block text-[color:var(--t-band-accent)]">
                  {CHURCH.headPastor.title}
                </span>
                <span className="mt-1 block normal-case tracking-normal text-band-fg">
                  {CHURCH.headPastor.name}
                </span>
              </span>
              <Link
                href="/about#head-pastor"
                className="mt-0.5 shrink-0 border-b border-[color:var(--t-band-rule)] pb-0.5 text-[10px] tracking-[0.14em] text-band-muted transition-colors hover:border-[color:var(--t-band-accent)] hover:text-[color:var(--t-band-accent)]"
              >
                Profile
              </Link>
            </div>
          </div>
            </div>
        </div>
      </section>

      {announcements.length > 0 && <AnnouncementTicker announcements={announcements} />}
      <ProgrammeStrip />

      {/* ------------------------------------------------------------- pillars */}
      <section className="bg-canvas py-20 sm:py-24">
        <div className="container-page">
          <SectionHeading
            eyebrow="Who we are"
            title="An embassy of heaven, planted for the nations."
            intro="Everything at the Embassy flows from three convictions: God's presence is our priority, His Word is our foundation, and people are our assignment."
          />

          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {/*
              Each pillar is a link, not a decorative card. They were <article>s, so
              pressing one did nothing — a dead end that looks interactive is worse
              than plain text. <Link> is the whole card, which makes the entire
              surface a hit area (not just the heading), keeps right-click and
              open-in-new-tab working, and inherits the global :focus-visible ring.

              The accessible name is spelled out rather than left as the card's
              whole paragraph: a screen reader otherwise announces the heading and
              the body sentence as one long link label.
            */}
            {[
              {
                title: "Worship",
                body: "Gatherings that honour God and welcome the seeker — where the presence of God is expected, not merely acknowledged.",
                href: "/services",
                cta: "Services & times",
                label: "Worship — see our service times",
                icon: (
                  <path d="M12 3v18M7 8l5-5 5 5M5 21h14" strokeLinecap="round" strokeLinejoin="round" />
                ),
              },
              {
                title: "The Word",
                body: "Teaching that is plain, faithful and practical. Our Academy carries the same doctrine from the pulpit into your week.",
                href: "/academy",
                cta: "Teaching Academy",
                label: "The Word — enter the Teaching Academy",
                icon: <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5V5.5ZM8 7h8M8 11h6" strokeLinecap="round" strokeLinejoin="round" />,
              },
              {
                title: "Family",
                body: "A church where you are known by name, prayed for personally, and given room to grow into your calling.",
                href: "/visit",
                cta: "Plan a visit",
                label: "Family — plan your visit",
                icon: <path d="M12 20s-7-4.35-7-9a4 4 0 0 1 7-2.65A4 4 0 0 1 19 11c0 4.65-7 9-7 9Z" strokeLinecap="round" strokeLinejoin="round" />,
              },
            ].map((pillar) => (
              <Link
                key={pillar.title}
                href={pillar.href}
                aria-label={pillar.label}
                className="card card-hover group flex flex-col p-7 focus-visible:outline-2 focus-visible:outline-offset-4"
              >
                <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl border border-rule bg-subtle text-gold-deep transition-colors duration-300 group-hover:border-[color:var(--t-accent)]/45 group-hover:bg-[color:var(--t-accent)]/10">
                  <svg aria-hidden width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                    {pillar.icon}
                  </svg>
                </div>
                <h3 className="text-xl text-fg">{pillar.title}</h3>
                <p className="mt-2.5 text-[14px] leading-relaxed text-muted">{pillar.body}</p>

                {/* The affordance. A card that lifts on hover but shows no
                    destination still looks like decoration, so the link says
                    where it goes and the arrow travels on hover. */}
                <span className="mt-5 inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--t-accent)]">
                  {pillar.cta}
                  <svg
                    aria-hidden
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    className="transition-transform duration-300 group-hover:translate-x-1"
                  >
                    <path d="M4 12h15M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>

                <span
                  aria-hidden
                  className="absolute inset-x-0 bottom-0 h-px scale-x-0 bg-gradient-to-r from-transparent via-gold to-transparent transition-transform duration-500 group-hover:scale-x-100"
                />
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- head pastor */}
      <section className="border-y border-rule bg-surface py-20 sm:py-24">
        <div className="container-page grid items-center gap-12 lg:grid-cols-[0.8fr_1fr] lg:gap-16">
          <div className="relative mx-auto w-full max-w-[430px] lg:mx-0 lg:max-w-none">
            {/* The portrait slot. Renders the genuine supplied photograph the
                moment publication permission is recorded; until then it holds
                the same frame with the typographic crest, so nothing reflows. */}
            <PastorVisual slot="portrait" aspect="aspect-[3/4]" size="lg" />
            {/* Caption plate — a separate editorial credit line beneath the frame,
                never overlapping it. Sits in flow on small screens. */}
            <div className="mx-auto mt-4 w-[92%] rounded-xl border border-rule bg-surface px-4 py-3 text-center shadow-[0_10px_30px_-16px_rgba(7,11,22,0.45)] sm:w-[86%] lg:absolute lg:-bottom-5 lg:left-1/2 lg:mt-0 lg:-translate-x-1/2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.26em] text-[color:var(--t-accent)]">
                {CHURCH.headPastor.title}
              </p>
              <p className="mt-1 font-display text-[15px] leading-tight text-fg">
                {CHURCH.headPastor.name}
              </p>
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
                "Pastoral care for every member of the congregation.",
              ].map((line) => (
                <div key={line} className="flex items-start gap-3">
                  <span className="mt-1.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[color-mix(in oklab,var(--color-gold) 20%,var(--t-surface))]">
                    <span className="h-1.5 w-1.5 rounded-full bg-gold-deep" />
                  </span>
                  <p className="text-[14.5px] leading-relaxed text-muted">{line}</p>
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
              <ButtonLink href="/about#head-pastor" variant="outline" size="sm">
                Read the full profile
              </ButtonLink>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------- academy */}
      <section className="relative overflow-hidden border-y border-[color:var(--t-band-rule)] bg-band py-20 text-band-fg sm:py-24">
        <div aria-hidden className="absolute inset-0 opacity-70">
          <div className="absolute -right-20 top-10 h-72 w-72 rounded-full bg-[var(--color-gold)]/[0.07] blur-3xl" />
        </div>
        <div className="container-page relative">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <SectionHeading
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
                className="group rounded-2xl border border-[color:var(--t-band-rule)] bg-surface p-6 transition-colors hover:border-[color:var(--t-accent)]/45"
              >
                <div className="flex items-center gap-2">
                  <Badge tone="gold">{teaching.series ?? "Teaching"}</Badge>
                  <span className="text-[10.5px] uppercase tracking-[0.14em] text-band-muted">
                    {teaching.estimatedMinutes ?? 10} min
                  </span>
                </div>
                <h3 className="mt-4 font-display text-xl leading-snug text-fg group-hover:text-[color:var(--t-accent)]">
                  {teaching.title}
                </h3>
                <p className="mt-2 line-clamp-3 text-[13.5px] leading-relaxed text-band-muted">
                  {teaching.summary}
                </p>
                <p className="mt-5 flex items-center gap-1.5 text-[12px] font-semibold text-[color:var(--t-accent)]">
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
          <div className="mt-14 grid gap-5 rounded-2xl border border-[color:var(--t-band-rule)] bg-surface p-6 md:grid-cols-[1.1fr_1fr] md:p-8">
            <div>
              <p className="eyebrow text-[color:var(--t-accent)]">Monthly recognition</p>
              <h3 className="mt-3 font-display text-2xl text-fg">
                {recognition.length > 0
                  ? `${periodLabel(recognition[0].period)} — congratulations`
                  : `${periodLabel(periodKey(new Date()))} rankings`}
              </h3>
              <p className="mt-3 text-[13.5px] leading-relaxed text-band-muted">
                Rankings reflect learning participation — never spiritual worth. Members appear
                by name only with their consent; otherwise they are shown as a member of the
                Embassy. The Head Pastor approves every announcement before publication.
              </p>
              <Link
                href="/leaderboard"
                className="mt-5 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[color:var(--t-accent)] hover:underline"
              >
                View the leaderboard
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
            </div>
            <div className="rounded-xl border border-[color:var(--t-band-rule)] bg-[color:var(--t-band-soft)] p-4">
              {leaderboard.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-band-muted">
                  No quiz activity recorded yet this month.
                </p>
              ) : (
                <ol className="space-y-2.5">
                  {leaderboard.map((entry) => (
                    <li key={entry.rank} className="flex items-center gap-3">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                          entry.rank === 1
                            ? "bg-gold text-fg"
                            : entry.rank === 2
                              ? "bg-[color:var(--t-accent)] text-surface"
                              : "bg-[color:var(--t-band-fg)]/10 text-band-fg"
                        }`}
                      >
                        {entry.rank}
                      </span>
                      <span className="flex-1 truncate text-[13px] text-band-fg">
                        {entry.displayName}
                      </span>
                      <span className="text-[12px] font-semibold text-[color:var(--t-accent)]">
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

      {/* ------------------------------------------------------------ church life */}
      <section className="bg-subtle py-20 sm:py-24">
        <div className="container-page">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <SectionHeading
              eyebrow="Church life"
              title="The family, in the frame."
              intro="Worship, teaching, prayer and the ordinary moments between — photographs of our own congregation at Sakumono, never stock imagery."
            />
            <p className="max-w-[26ch] text-[12.5px] leading-relaxed text-muted">
              Every frame here is a genuine OECI photograph, supplied by the church, which holds and has
              confirmed the right to publish it.
            </p>
          </div>
          <div className="mt-12">
            <GalleryGrid />
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------- visit & branch */}
      <section className="bg-canvas py-20 sm:py-24">
        <div className="container-page grid gap-10 lg:grid-cols-2">
          <div>
            <SectionHeading
              eyebrow="First time?"
              title="Come as you are. Leave with family."
              intro="Tell us you're coming and a member of our welcome team will meet you at the door, show you where to sit and answer every question — no pressure, no spotlight."
            />
            {/* The gathering itself. This is the prayer frame rather than the
                "family" frame, because the homepage already shows that one further
                down — repeating a photograph makes a small site feel smaller. */}
            <CongregationPhoto
              slotId="prayer"
              aspect="aspect-[16/10]"
              sizes="(max-width: 1024px) 100vw, 560px"
              label="A Sunday gathering"
              alt="Members of Overcomers Embassy Church International standing in prayer during a Sunday service, hands raised, in the church auditorium at Sakumono."
              className="mt-8"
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
                    <p className="text-[14px] font-semibold text-fg">{item.title}</p>
                    <p className="mt-0.5 text-[13.5px] leading-relaxed text-muted">{item.body}</p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-9 flex flex-wrap gap-3">
              <ButtonLink href="/visit" variant="ink" size="sm">
                Plan my visit
              </ButtonLink>
              <ButtonLink href="/branches" variant="outline" size="sm">
                Find our location
              </ButtonLink>
            </div>
          </div>

          {/* The church has supplied a location, so this states it rather than
              showing a decorative grid labelled "awaiting coordinates". Someone
              deciding whether to come on Sunday needs a destination, not a promise
              of one. */}
          <ChurchLocation />

        </div>
      </section>

      {/* ---------------------------------------------------------------- join */}
      <section className="bg-surface py-20 sm:py-24">
        <div className="container-page">
          <div className="relative overflow-hidden rounded-[24px] border border-rule bg-[radial-gradient(110%_140%_at_0%_0%,var(--t-band-soft)_0%,var(--t-band)_55%,var(--t-band)_100%)] px-7 py-14 text-center text-band-fg sm:px-14">
            <div className="grain absolute inset-0" />
            <div className="relative mx-auto max-w-2xl">
              <p className="eyebrow text-[color:var(--t-accent)]">Members&rsquo; platform</p>
              <h2 className="mt-4 font-display text-[1.9rem] leading-tight text-band-fg sm:text-[2.5rem]">
                One account. The whole Embassy.
              </h2>
              <p className="mt-4 text-[15px] leading-relaxed text-band-muted">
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
              <p className="mt-6 text-[11.5px] text-band-muted">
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
