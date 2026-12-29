import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";
import { Badge, EmptyState, Notice, Stat } from "@/components/ui";
import {
  FollowUpAssignForm,
  FollowUpForm,
  FollowUpOutcomeForm,
  FollowUpScheduleForm,
  FollowUpStateLabel,
  VisitForm,
} from "@/components/admin/ops-forms";
import {
  CONTACT_PREFERENCES,
  FOLLOW_UP_CHANNELS,
  FOLLOW_UP_STATUSES,
  followUpState,
  getVisitor,
  listFollowUps,
  listFollowUpOwners,
  listVisits,
  todayIso,
  visitorKind,
} from "@/lib/ops/visitors";

export const metadata = { title: "Visitor" };
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function VisitorPage({ params }: { params: Promise<{ id: string }> }) {
  /* The permission is checked here, on the server, for every request — the nav
     that hides the page from other roles is presentation, not access control. */
  await requireAdmin("visitors.manage");

  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const visitor = await getVisitor(id);
  if (!visitor) notFound();

  const [visits, followUps, owners] = await Promise.all([
    listVisits(visitor.id),
    listFollowUps(visitor.id),
    listFollowUpOwners(),
  ]);
  const today = todayIso();
  const open = followUps.filter((row) => row.status !== "completed");
  const overdue = open.filter((row) => followUpState(row, today) === "overdue");
  const preference =
    CONTACT_PREFERENCES.find((entry) => entry.value === visitor.contactPreference)?.label ??
    visitor.contactPreference;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/visitors" className="text-[11.5px] font-medium text-muted hover:text-fg">
          ← All visitors
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl text-fg">{visitor.fullName}</h1>
          <Badge tone={visitorKind(visitor) === "returning" ? "success" : "gold"}>
            {visitorKind(visitor) === "returning" ? `Returning · ${visitor.visitCount + 1} visits` : "First-time visitor"}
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
          {visitor.convertedProfileId && <Badge tone="gold">Linked to member</Badge>}
        </div>
        <p className="mt-1 text-[12px] text-muted">
          First visit {visitor.firstVisitOn}
          {visitor.lastVisitOn ? ` · last seen ${visitor.lastVisitOn}` : ""}
          {visitor.gathering ? ` · ${visitor.gathering}` : ""}
        </p>
      </div>

      {overdue.length > 0 && (
        <Notice tone="warning" title="Follow-up overdue">
          {overdue.length === 1 ? "One follow-up is" : `${overdue.length} follow-ups are`} past the agreed date.
          Update the outcome below, or move the date forward deliberately.
        </Notice>
      )}

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Visitor summary">
        <div className="card p-4">
          <Stat value={visitor.visitCount + 1} label="Visits recorded" />
        </div>
        <div className="card p-4">
          <Stat value={open.length} label="Follow-ups open" />
        </div>
        <div className="card p-4">
          <Stat value={followUps.filter((row) => row.status === "completed").length} label="Follow-ups completed" />
        </div>
        <div className="card p-4">
          <Stat value={visits.length} label="Visits since the first" />
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[1fr_1.15fr]">
        <div className="space-y-5">
          <section className="card p-5">
            <h2 className="text-[13px] font-semibold text-fg">Contact and consent</h2>
            <dl className="mt-3 space-y-2 text-[12.5px]">
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted">Phone</dt>
                <dd className="font-medium text-fg">{visitor.phone ?? "—"}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted">Email</dt>
                <dd className="break-all font-medium text-fg">{visitor.email ?? "—"}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted">Preferred contact</dt>
                <dd className="font-medium text-fg">{preference}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted">Follow-up consent</dt>
                <dd className="font-medium text-fg">{visitor.consentFollowUp ? "Given" : "Not given"}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted">Invited by</dt>
                <dd className="font-medium text-fg">{visitor.invitedBy ?? "—"}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-muted">Heard about us through</dt>
                <dd className="font-medium text-fg">{visitor.heardAbout ?? "—"}</dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] leading-relaxed text-muted">
              Contact details and notes on this card are personal data. They are visible only to staff with the
              visitor permission, and every change is written to the activity log without the details themselves.
            </p>
          </section>

          <section className="card p-5">
            <h2 className="text-[13px] font-semibold text-fg">Log a return visit</h2>
            <div className="mt-4">
              <VisitForm visitor={visitor} today={today} />
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="border-b border-rule px-5 py-4">
              <h2 className="text-[13px] font-semibold text-fg">Visit history</h2>
            </div>
            <ol className="divide-y divide-line">
              <li className="px-5 py-3">
                <p className="text-[12.5px] font-medium text-fg">{visitor.firstVisitOn} — first visit</p>
                <p className="mt-0.5 text-[11.5px] text-muted">
                  {visitor.gathering ?? "Gathering not recorded"}
                </p>
              </li>
              {visits.map((visit) => (
                <li key={visit.id} className="px-5 py-3">
                  <p className="text-[12.5px] font-medium text-fg">{visit.visitedOn} — came back</p>
                  <p className="mt-0.5 text-[11.5px] text-muted">
                    {[visit.gathering, visit.note].filter(Boolean).join(" · ") || "No note"}
                  </p>
                </li>
              ))}
            </ol>
            {visits.length === 0 && (
              <p className="px-5 pb-4 text-[11.5px] text-muted">
                No return visits yet. The first visit above is the date they were added.
              </p>
            )}
          </section>
        </div>

        <div className="space-y-5">
          <section className="card p-5">
            <h2 className="text-[13px] font-semibold text-fg">Schedule a follow-up</h2>
            <div className="mt-4">
              <FollowUpScheduleForm visitor={visitor} owners={owners} today={today} />
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="border-b border-rule px-5 py-4">
              <h2 className="text-[13px] font-semibold text-fg">Follow-ups ({followUps.length})</h2>
            </div>
            {followUps.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  title="No follow-ups yet"
                  body={
                    visitor.consentFollowUp
                      ? "Schedule the first one above: choose how, who owns it and the date it is due."
                      : "This visitor did not agree to be contacted, so no follow-up can be scheduled."
                  }
                />
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {followUps.map((followUp) => (
                  <li key={followUp.id} className="px-5 py-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={followUp.status === "completed" ? "success" : followUpState(followUp, today) === "overdue" ? "warn" : "pending"}>
                        {followUp.status === "completed" ? "Completed" : followUp.status === "contacted" ? "Contacted" : "Pending"}
                      </Badge>
                      <span className="text-[12px] font-medium text-fg">
                        {FOLLOW_UP_CHANNELS.find((entry) => entry.value === followUp.channel)?.label ?? followUp.channel}
                      </span>
                      <FollowUpStateLabel followUp={followUp} today={today} />
                    </div>
                    <p className="mt-1 text-[11.5px] text-muted">
                      {followUp.ownerName ? `Owner: ${followUp.ownerName}` : "Unassigned"}
                      {followUp.outcome ? ` · ${followUp.outcome}` : ""}
                    </p>
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[11.5px] font-medium text-accent">
                        Record outcome or reassign
                      </summary>
                      <div className="mt-3 space-y-3">
                        <FollowUpOutcomeForm followUp={followUp} />
                        <FollowUpAssignForm followUp={followUp} owners={owners} />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card p-5">
            <h2 className="text-[13px] font-semibold text-fg">Relationship and private note</h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
              The overall outcome for this guest, and a note only staff can read. The visitor never sees this.
            </p>
            <div className="mt-4">
              <FollowUpForm visitor={visitor} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
