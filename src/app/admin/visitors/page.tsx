import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { Badge, EmptyState, Notice, Stat } from "@/components/ui";
import { RegisterVisitRequestForm, VisitorForm } from "@/components/admin/ops-forms";
import {
  FOLLOW_UP_STATUSES,
  listAllFollowUps,
  listVisitors,
  todayIso,
  visitorDashboard,
  type ListVisitorOptions,
} from "@/lib/ops/visitors";
import { listVisitRequests } from "@/lib/ops/visit-requests";

export const metadata = { title: "Visitors" };
export const dynamic = "force-dynamic";

const FILTERS = [
  { value: "all", label: "Everyone" },
  { value: "first-time", label: "First-time visitors" },
  { value: "returning", label: "Returning visitors" },
  { value: "overdue", label: "Follow-up overdue" },
  { value: "no-consent", label: "No follow-up consent" },
] as const;

export default async function VisitorsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; filter?: string; status?: string }>;
}) {
  await requireAdmin("visitors.manage");

  const params = await searchParams;
  const today = todayIso();
  const search = (params.q ?? "").trim();
  const filter = (FILTERS.find((entry) => entry.value === params.filter)?.value ?? "all") as NonNullable<
    ListVisitorOptions["filter"]
  >;
  const status = params.status && FOLLOW_UP_STATUSES.some((entry) => entry.value === params.status)
    ? params.status
    : undefined;

  /*
   * Two reads: the cards on screen, and every follow-up (bounded at 2,000). The
   * dashboard is arithmetic over those two lists rather than a round of COUNT
   * queries, so the numbers can never disagree with the list underneath them.
   */
  const [visitors, followUps, visitRequests] = await Promise.all([
    listVisitors({ search, filter, status, limit: 150 }),
    listAllFollowUps(),
    listVisitRequests({ status: "new", limit: 100 }),
  ]);
  const dash = visitorDashboard(visitors, followUps, today);
  const filtered = Boolean(search || status || filter !== "all");

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Visitors and first-time guests</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          Kept separately from the member roll: a guest is not a member until they register. Follow-up is
          offered only where the visitor agreed to it, and every follow-up has an owner and a date.
        </p>
      </header>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-label="Visitor register summary">
        <div className="card p-4">
          <Stat value={dash.total} label="On the register" />
        </div>
        <div className="card p-4">
          <Stat value={dash.firstTime} label="First-time" />
        </div>
        <div className="card p-4">
          <Stat value={dash.returning} label="Returning" />
        </div>
        <div className="card p-4">
          <Stat value={dash.recent} label="Visited in 30 days" />
        </div>
        <div className="card p-4">
          <Stat value={dash.pendingFollowUps} label="Follow-ups open" />
        </div>
        <div className={`card p-4 ${dash.overdueFollowUps > 0 ? "border-warn-bd" : ""}`}>
          <Stat value={dash.overdueFollowUps} label="Follow-ups overdue" />
        </div>
      </section>

      {dash.overdueFollowUps > 0 && (
        <Notice tone="warning" title="Follow-ups are overdue">
          {dash.overdueFollowUps === 1 ? "One visitor is" : `${dash.overdueFollowUps} visitors are`} past the
          agreed follow-up date.{" "}
          <Link href="/admin/visitors?filter=overdue" className="link-underline font-medium">
            Show only those cards
          </Link>
          .
        </Notice>
      )}

      <div className="grid gap-5 lg:grid-cols-[0.85fr_1.5fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Add a visitor</h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
            Name and date are enough. Everything else is optional and recorded only if the guest offers it.
          </p>
          <div className="mt-4">
            <VisitorForm today={today} />
          </div>
        </section>

        <div className="space-y-4">
          {/* Filters are a GET form: they work without JavaScript and the URL is shareable. */}
          <form method="get" className="card grid gap-3 p-4 sm:grid-cols-[1.4fr_1fr_1fr_auto] sm:items-end">
            <label className="block">
              <span className="field-label">Search</span>
              <input
                name="q"
                defaultValue={search}
                placeholder="Name, phone or email"
                className="input mt-1 w-full"
                type="search"
              />
            </label>
            <label className="block">
              <span className="field-label">Show</span>
              <select name="filter" defaultValue={filter} className="input mt-1 w-full">
                {FILTERS.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="field-label">Relationship</span>
              <select name="status" defaultValue={status ?? ""} className="input mt-1 w-full">
                <option value="">Any</option>
                {FOLLOW_UP_STATUSES.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex gap-2">
              <button type="submit" className="btn btn-primary">
                Filter
              </button>
              {filtered && (
                <Link href="/admin/visitors" className="btn btn-outline">
                  Clear
                </Link>
              )}
            </div>
          </form>

          <section className="card overflow-hidden">
            <div className="border-b border-rule px-5 py-4">
              <h2 className="text-[13px] font-semibold text-fg">
                Register ({visitors.length}
                {filtered ? " shown" : ""})
              </h2>
            </div>
            {visitors.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  title={filtered ? "No visitors match that" : "No visitors recorded yet"}
                  body={
                    filtered
                      ? "Try a different name, or clear the filters to see the whole register."
                      : "Add the first guest after the next service. Only name and date are required."
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {visitors.map((visitor) => {
                  const overdue = visitor.nextFollowUpOn !== null && visitor.nextFollowUpOn < today;
                  return (
                    <li key={visitor.id} className="px-5 py-4">
                      <Link
                        href={`/admin/visitors/${visitor.id}`}
                        className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-fg hover:text-accent"
                      >
                        {visitor.fullName}
                        <span aria-hidden className="text-muted">→</span>
                      </Link>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <Badge tone={visitor.visitCount > 0 ? "success" : "gold"}>
                          {visitor.visitCount > 0 ? `Returning · ${visitor.visitCount + 1} visits` : "First-time"}
                        </Badge>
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
                        {visitor.consentFollowUp && visitor.openFollowUps > 0 && (
                          <Badge tone={overdue ? "warn" : "pending"}>
                            {overdue ? `Follow-up overdue · ${visitor.nextFollowUpOn}` : `${visitor.openFollowUps} open follow-up`}
                          </Badge>
                        )}
                        {visitor.convertedProfileId && <Badge tone="gold">Linked to member</Badge>}
                      </div>
                      <p className="mt-1.5 text-[11.5px] text-muted">
                        First visit {visitor.firstVisitOn}
                        {visitor.gathering ? ` · ${visitor.gathering}` : ""}
                        {visitor.invitedBy ? ` · invited by ${visitor.invitedBy}` : ""}
                        {visitor.heardAbout ? ` · heard through ${visitor.heardAbout}` : ""}
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-muted">
                        {[visitor.phone, visitor.email].filter(Boolean).join(" · ") || "No contact details given"}
                        {visitor.followUpOwnerName ? ` · follow-up: ${visitor.followUpOwnerName}` : ""}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      <section className="card overflow-hidden" aria-labelledby="visit-requests-heading">
        <div className="border-b border-rule px-5 py-4">
          <h2 id="visit-requests-heading" className="text-[13px] font-semibold text-fg">
            Public visit requests ({visitRequests.length})
          </h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
            These are requests to visit, not attendance records. Record the actual first visit before linking one to the guest register.
          </p>
        </div>
        {visitRequests.length === 0 ? (
          <p className="px-5 py-5 text-[12px] text-muted">No new public visit requests.</p>
        ) : (
          <ul className="divide-y divide-line">
            {visitRequests.map((request) => (
              <li key={request.id} className="grid gap-4 px-5 py-4 lg:grid-cols-[1.4fr_1fr]">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[12.5px] font-semibold text-fg">{request.fullName}</p>
                    <Badge tone={request.consentFollowUp ? "success" : "neutral"}>
                      {request.consentFollowUp ? "Follow-up consent" : "No follow-up consent"}
                    </Badge>
                    {request.needsPrayer && <Badge tone="gold">Prayer requested</Badge>}
                  </div>
                  <p className="mt-1 text-[11.5px] text-muted">
                    {[request.email, request.phone].filter(Boolean).join(" · ") || "No contact details given"}
                  </p>
                  <p className="mt-1 text-[11.5px] text-muted">
                    Expected {request.visitDate ?? "date not given"} · {request.partySize} {request.partySize === 1 ? "person" : "people"}
                    {request.branchName ? ` · ${request.branchName}` : ""}
                    {request.serviceLabel ? ` · ${request.serviceLabel}` : ""}
                  </p>
                  {request.notes && <p className="mt-2 text-[11.5px] leading-relaxed text-fg-soft">{request.notes}</p>}
                </div>
                <div>
                  <RegisterVisitRequestForm requestId={request.id} today={today} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
