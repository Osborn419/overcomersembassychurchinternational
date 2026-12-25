import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";
import { Badge, Notice } from "@/components/ui";
import {
  AdvanceSectionForm,
  ApprovalNote,
  RevisionList,
  SectionEditor,
  StateLegend,
} from "@/components/admin/pastor-forms";
import { getSectionByKey, listFacts, listRevisions } from "@/lib/pastor/store";
import { stateLabel } from "@/lib/pastor/state";
import { can } from "@/lib/rbac";
import { formatInTimezone } from "@/lib/academy/periods";

export const dynamic = "force-dynamic";

export default async function BiographySectionPage({ params }: { params: Promise<{ key: string }> }) {
  const actor = await requireAdmin("biography.manage");
  const { key } = await params;
  const [section, facts] = await Promise.all([getSectionByKey(key), listFacts()]);
  if (!section) notFound();
  const revisions = await listRevisions(section.id, 20);
  const canApprove = can(actor, "biography.approve");
  const blocked = facts.filter((fact) => fact.blocked && section.factRefs.includes(fact.code));

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/pastor" className="text-[11.5px] font-medium text-muted hover:text-fg">
          ← Biography
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl text-fg">{section.heading}</h1>
          <Badge
            tone={
              section.state === "published" ? "success" : section.state === "approved" ? "gold" : section.state === "verified" ? "pending" : "neutral"
            }
          >
            {stateLabel(section.state)}
          </Badge>
          <Badge tone="neutral">r{section.revision}</Badge>
        </div>
        {section.approvedAt && (
          <p className="mt-1 text-[11.5px] text-muted">
            Approved {formatInTimezone(section.approvedAt)}
            {section.publishedAt ? ` · published ${formatInTimezone(section.publishedAt)}` : ""}
          </p>
        )}
      </div>

      {blocked.length > 0 && (
        <Notice tone="error">
          This section cites blocked facts: {blocked.map((fact) => fact.code).join(", ")}. It cannot be
          published until each is either supplied and unblocked, or removed from the wording.
        </Notice>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Wording</h2>
          <div className="mt-4">
            <SectionEditor section={section} facts={facts} />
          </div>
        </section>

        <aside className="space-y-5">
          <section className="card p-5">
            <h2 className="text-[13px] font-semibold text-fg">Workflow</h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
              Move the section one step at a time. Nothing skips a step.
            </p>
            <div className="mt-3 space-y-2">
              {canApprove ? (
                <AdvanceSectionForm id={section.id} current={section.state} />
              ) : (
                <p className="text-[11.5px] text-muted">
                  {section.state === "supplied"
                    ? "Verify the wording against the facts, then it goes to the Super Admin for approval."
                    : "Awaiting the Head Pastor's approval."}
                </p>
              )}
            </div>
            {!canApprove && <div className="mt-3"><ApprovalNote /></div>}
          </section>

          <section className="card p-5">
            <h2 className="text-[13px] font-semibold text-fg">States</h2>
            <div className="mt-3">
              <StateLegend />
            </div>
          </section>

          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold text-fg">Revision history</h2>
              <span className="text-[11px] text-muted">{revisions.length}</span>
            </div>
            <div className="mt-3">
              <RevisionList revisions={revisions} />
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
