import { requireAdmin } from "@/lib/auth/guards";
import { Badge, EmptyState, Notice, Stat } from "@/components/ui";
import { FollowUpForm, VisitorForm } from "@/components/admin/ops-forms";
import { FOLLOW_UP_STATUSES, listVisitors, visitorStats } from "@/lib/ops/visitors";

export const metadata = { title: "Visitors" };
export const dynamic = "force-dynamic";

export default async function VisitorsPage() {
  await requireAdmin("visitors.manage");
  const visitors = await listVisitors(150);
  const stats = visitorStats(visitors);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Visitors and first-time guests</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          Kept separately from the member roll: a guest is not a member until they register. Follow-up
          is offered only where the visitor agreed to it, and conversion links their existing member
          account instead of creating a duplicate.
        </p>
      </header>

      <section className="card grid gap-6 p-5 sm:grid-cols-3">
        <Stat value={stats.total} label="Visitors on the register" />
        <Stat value={stats.awaitingContact} label="Awaiting first contact" />
        <Stat value={stats.converted} label="Now members" />
      </section>

      <div className="grid gap-5 lg:grid-cols-[0.85fr_1.5fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Add a visitor</h2>
          <div className="mt-4">
            <VisitorForm today={today} />
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">Register ({visitors.length})</h2>
          </div>
          {visitors.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="No visitors recorded yet"
                body="Add the first guest after the next service. Only name and date are required."
              />
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {visitors.map((visitor) => (
                <li key={visitor.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[12.5px] font-semibold text-fg">{visitor.fullName}</p>
                    <Badge
                      tone={
                        visitor.followUpStatus === "converted"
                          ? "success"
                          : visitor.followUpStatus === "new"
                            ? "pending"
                            : "neutral"
                      }
                    >
                      {FOLLOW_UP_STATUSES.find((entry) => entry.value === visitor.followUpStatus)?.label ??
                        visitor.followUpStatus}
                    </Badge>
                    {!visitor.consentFollowUp && <Badge tone="neutral">No follow-up consent</Badge>}
                    {visitor.convertedProfileId && <Badge tone="gold">Linked to member</Badge>}
                  </div>
                  <p className="mt-1 text-[11.5px] text-muted">
                    First visit {visitor.firstVisitOn}
                    {visitor.gathering ? ` · ${visitor.gathering}` : ""}
                    {visitor.invitedBy ? ` · invited by ${visitor.invitedBy}` : ""}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-muted">
                    {[visitor.phone, visitor.email].filter(Boolean).join(" · ") || "No contact details given"}
                  </p>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-[11.5px] font-medium text-accent">
                      Follow-up
                    </summary>
                    <div className="mt-3">
                      <FollowUpForm visitor={visitor} />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Notice tone="info">
        This register holds personal data. Access is logged, and export is not offered here — the
        membership report gives counts only.
      </Notice>
    </div>
  );
}
