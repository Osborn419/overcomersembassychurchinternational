import { requireActor } from "@/lib/auth/guards";
import { getMyPrayerRequests } from "@/components/portal/data";
import { Badge, EmptyState } from "@/components/ui";
import { normaliseVisibility } from "@/lib/prayer";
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
        <h1 className="font-display text-2xl text-fg">Prayer requests</h1>
        <p className="mt-1 text-[13px] text-muted">
          Send a request to the pastoral team and review requests you submitted while signed in.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Share a new request</h2>
          <div className="mt-4">
            <PrayerForm signedIn defaultName={actor.fullName} />
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-[13px] font-semibold text-fg">Your previous requests</h2>
          {requests.length === 0 ? (
            <EmptyState
              title="No requests yet"
              body="Requests you submit while signed in will be listed here."
            />
          ) : (
            <ul className="space-y-3">
              {requests.map((request) => (
                <li key={request.id} className="card p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={request.status === "open" ? "gold" : "success"}>{request.status}</Badge>
                    <Badge tone="neutral">
                      {normaliseVisibility(request.visibility) === "head_pastor" ? "Especially private" : "Pastoral team"}
                    </Badge>
                    <span className="text-[10.5px] text-muted">
                      {formatInTimezone(request.createdAt)}
                    </span>
                  </div>
                  <p className="mt-2 whitespace-pre-line text-[12.5px] leading-relaxed text-fg-soft">
                    {request.body}
                  </p>
                  {request.pastoralNote && (
                    <div className="mt-3 rounded-lg border-l-2 border-gold bg-subtle px-3 py-2">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gold-deep">
                        Note from the pastoral team
                      </p>
                      <p className="mt-1 text-[12px] leading-relaxed text-muted">{request.pastoralNote}</p>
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
