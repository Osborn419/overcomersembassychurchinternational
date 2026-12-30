import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { Badge, EmptyState, Notice, Stat } from "@/components/ui";
import {
  AdvanceSectionForm,
  FactControls,
  MoveSectionForm,
  NewSectionToggle,
  PublishBiographyPackageForm,
  StateLegend,
} from "@/components/admin/pastor-forms";
import { biographyCounts, listFacts, listSections } from "@/lib/pastor/store";
import { stateLabel } from "@/lib/pastor/state";
import { can } from "@/lib/rbac";
import { SUPPLIED_SOURCE_NOTE } from "@/lib/pastor/source-note";

export const metadata = { title: "Head Pastor biography" };
export const dynamic = "force-dynamic";

export default async function BiographyAdminPage() {
  const actor = await requireAdmin("biography.manage");
  const [sections, facts, counts] = await Promise.all([listSections(), listFacts(), biographyCounts()]);
  const canApprove = can(actor, "biography.approve");

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Head Pastor biography</h1>
        <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-muted">
          Manage Prophet Robert Darko Frimpong&rsquo;s public biography. Published sections can be
          edited by authorised Content Admins and changes go live immediately; first publication still
          requires the Head Pastor&rsquo;s approval. Only published wording appears on <Link href="/about/pastor" className="text-accent">/about/pastor</Link>.
        </p>
      </header>

      <section className="card grid gap-6 p-5 sm:grid-cols-4">
        <Stat value={counts.total} label="Biography sections" />
        <Stat value={counts.awaitingApproval} label="Awaiting verification or approval" />
        <Stat value={counts.published} label="Published" />
        <Stat value={counts.blocked} label="Facts still blocked" hint="A section citing one cannot be published." />
      </section>

      <Notice tone="info">
        {SUPPLIED_SOURCE_NOTE} Nothing has been invented, and no first-person quotation has been written
        for him: his testimony is reported in the third person until he supplies his own words.
      </Notice>

      {!canApprove && (
        <Notice tone="warning">
          You can create, edit and order sections, verify their fact references, and update wording that
          is already published. First publication and unpublishing require the Super Admin&rsquo;s approval.
        </Notice>
      )}

      {canApprove && counts.published === 0 && (
        <PublishBiographyPackageForm />
      )}

      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">Sections ({sections.length})</h2>
            <Link href="/about/pastor" className="text-[11.5px] font-medium text-accent">
              View public page →
            </Link>
          </div>
          {sections.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="Nothing drafted yet"
                body="Run the biography seed (scripts/seed-pastor-biography.ts) to load the drafted sections from the supplied facts."
              />
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {sections.map((section) => (
                <li key={section.id} className="space-y-2 px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/admin/pastor/${section.key}`} className="text-[12.5px] font-semibold text-fg hover:text-accent">
                      {section.heading}
                    </Link>
                    <Badge
                      tone={
                        section.state === "published"
                          ? "success"
                          : section.state === "approved"
                            ? "gold"
                            : section.state === "verified"
                              ? "pending"
                              : "neutral"
                      }
                    >
                      {stateLabel(section.state).split(" — ")[0]}
                    </Badge>
                    <Badge tone="neutral">{section.kind}</Badge>
                    <span className="text-[10.5px] text-muted">r{section.revision}</span>
                  </div>
                  <p className="line-clamp-2 text-[11.5px] leading-relaxed text-muted">{section.body}</p>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1">
                      <MoveSectionForm id={section.id} direction="up" />
                      <MoveSectionForm id={section.id} direction="down" />
                    </div>
                    {canApprove ? (
                      <AdvanceSectionForm id={section.id} current={section.state} />
                    ) : (
                      <span className="text-[11px] text-muted">
                        {section.state === "supplied" ? "Awaiting verification" : "Awaiting the Head Pastor's approval"}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="border-t border-rule p-4">
            <NewSectionToggle />
          </div>
        </section>

        <aside className="space-y-5">
          <section className="card p-5">
            <h2 className="text-[13px] font-semibold text-fg">How publication works</h2>
            <div className="mt-3">
              <StateLegend />
            </div>
          </section>
          <section className="card p-5">
            <h2 className="text-[13px] font-semibold text-fg">Facts register ({facts.length})</h2>
            <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
              Personal details that still need confirmation. A blocked fact keeps every section that cites
              it off the public site.
            </p>
            <ul className="mt-3 max-h-[28rem] space-y-3 overflow-auto pr-1">
              {facts.map((fact) => (
                <li key={fact.code} className="rounded-lg border border-rule p-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold text-fg">{fact.code}</span>
                    <span className="text-[11.5px] text-fg">{fact.label}</span>
                    {fact.blocked && <Badge tone="warn">Blocked</Badge>}
                    {fact.publishable && <Badge tone="gold">May be public</Badge>}
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted">{fact.detail}</p>
                  {fact.publicNote && <p className="mt-1 text-[11px] italic text-muted">{fact.publicNote}</p>}
                  <div className="mt-2">
                    <FactControls fact={fact} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
