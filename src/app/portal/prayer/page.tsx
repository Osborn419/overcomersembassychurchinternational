import { requireActor } from "@/lib/auth/guards";
import { getMyPrayerRequests } from "@/components/portal/data";
import { Badge, EmptyState } from "@/components/ui";
import { formatInTimezone } from "@/lib/academy/periods";
import { PrayerForm } from "@/components/forms/prayer-form";

export const metadata = { title: "Prayer Requests" };
export const dynamic = "force-dynamic";

export default async function PortalPrayerPage() {
  const actor = await requireActor("/portal/prayer");
  const requests = await getMyPrayerRequests(actor.id);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-ink">Prayer requests</h1>
        <p className="mt-1 text-[13px] text-stone">
          Private by design. Only the pastoral team can read what you share here.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-ink">Share a new request</h2>
          <div className="mt-4">
            <PrayerForm signedIn defaultName={actor.fullName} />
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-[13px] font-semibold text-ink">Your previous requests</h2>
          {requests.length === 0 ? (
            <EmptyState
              title="No requests yet"
              body="Whatever you share stays between you and the pastoral team."
            />
          ) : (
            <ul className="space-y-3">
              {requests.map((request) => (
                <li key={request.id} className="card p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={request.status === "open" ? "gold" : "success"}>{request.status}</Badge>
                    <Badge tone="neutral">
                      {request.visibility === "private" ? "Especially private" : "Pastoral team"}
                    </Badge>
                    <span className="text-[10.5px] text-stone/60">
                      {formatInTimezone(request.createdAt)}
                    </span>
                  </div>
                  <p className="mt-2 whitespace-pre-line text-[12.5px] leading-relaxed text-ink/85">
                    {request.body}
                  </p>
                  {request.pastoralNote && (
                    <div className="mt-3 rounded-lg border-l-2 border-gold bg-mist px-3 py-2">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gold-deep">
                        Note from the pastoral team
                      </p>
                      <p className="mt-1 text-[12px] leading-relaxed text-stone">{request.pastoralNote}</p>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
