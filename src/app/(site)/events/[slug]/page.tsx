import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHero } from "@/components/site/page-hero";
import { Badge, ButtonLink, PendingBadge } from "@/components/ui";
import { EventRegisterForm } from "@/components/forms/event-register-form";
import { getEventBySlug, getEvents } from "@/lib/content";
import { formatInTimezone } from "@/lib/academy/periods";
import { getActor } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const event = await getEventBySlug(slug).catch(() => null);
  if (!event || !event.contentStatus || event.contentStatus !== "verified") {
    return { title: "Event" };
  }
  return { title: event.title, description: event.summary ?? undefined };
}

export default async function EventDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const event = await getEventBySlug(slug);
  if (!event) notFound();

  const confirmed = event.contentStatus === "verified" && Boolean(event.startsAt);
  const actor = confirmed ? await getActor().catch(() => null) : null;
  const others = confirmed
    ? (await getEvents()).filter((item) => item.id !== event.id && item.contentStatus === "verified").slice(0, 3)
    : [];

  if (!confirmed) {
    return (
      <>
        <PageHero eyebrow="Programme" title={event.title} intro={event.summary ?? undefined} />
        <div className="container-page py-14">
          <div className="rounded-[16px] border border-dashed border-line bg-white/70 p-6">
            <PendingBadge label="Details awaiting confirmation" />
            <p className="mt-3 max-w-2xl text-[13px] leading-relaxed text-stone">
              This programme has not been confirmed with a date and venue yet, so it is not being
              announced as final. Check back, or{" "}
              <Link href="/contact" className="link-underline text-gold-deep">
                ask the church office
              </Link>{" "}
              for details.
            </p>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHero eyebrow={event.category} title={event.title} intro={event.summary ?? undefined} />
      <div className="container-page grid gap-10 py-14 lg:grid-cols-[1.6fr_1fr]">
        <article>
          <dl className="grid gap-4 rounded-[16px] border border-line bg-white p-6 sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-stone/70">When</dt>
              <dd className="mt-1 text-[13.5px] text-ink">
                {event.startsAt
                  ? formatInTimezone(event.startsAt, event.timezone, {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })
                  : "—"}
                {event.endsAt &&
                  ` – ${formatInTimezone(event.endsAt, event.timezone, { hour: "2-digit", minute: "2-digit" })}`}
              </dd>
              <dd className="mt-1 text-[11px] text-stone">{event.timezone}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-stone/70">Where</dt>
              <dd className="mt-1 text-[13.5px] text-ink">{event.venue ?? "—"}</dd>
              <dd className="mt-1">
                <Link href="/branches" className="link-underline text-[11.5px] text-gold-deep">
                  Branch locations &amp; map
                </Link>
              </dd>
            </div>
          </dl>

          {event.description && (
            <div className="prose-sacred mt-8">
              {event.description.split(/\n{2,}/).map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
            </div>
          )}
        </article>

        <aside className="space-y-4">
          <div className="card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg text-ink">Registration</h2>
              <Badge tone={event.requiresRegistration ? "gold" : "neutral"}>
                {event.requiresRegistration ? "Required" : "Open attendance"}
              </Badge>
            </div>
            <p className="mt-1.5 text-[12px] text-stone">
              {event.capacity != null
                ? `${event.registeredCount} of ${event.capacity} seats taken`
                : `${event.registeredCount} registered`}
            </p>
            <div className="mt-3">
              {event.requiresRegistration ? (
                actor ? (
                  <EventRegisterForm
                    eventId={event.id}
                    capacity={event.capacity}
                    registered={event.registeredCount}
                  />
                ) : (
                  <>
                    <p className="text-[12px] leading-relaxed text-stone">
                      Sign in to reserve your place — it takes a moment, and your details stay private.
                    </p>
                    <ButtonLink href={`/login?next=/events/${event.slug}`} size="sm" className="mt-3">
                      Sign in to register
                    </ButtonLink>
                  </>
                )
              ) : (
                <p className="text-[12px] leading-relaxed text-stone">
                  No registration needed — simply come as you are. We look forward to welcoming you.
                </p>
              )}
            </div>
          </div>

          {others.length > 0 && (
            <div className="card p-5">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-stone/70">
                Other events
              </h2>
              <ul className="mt-3 space-y-2.5">
                {others.map((item) => (
                  <li key={item.id}>
                    <Link href={`/events/${item.slug}`} className="group block">
                      <p className="text-[12.5px] font-medium text-ink group-hover:text-gold-deep">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-stone">
                        {item.startsAt ? formatInTimezone(item.startsAt, item.timezone) : ""}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
