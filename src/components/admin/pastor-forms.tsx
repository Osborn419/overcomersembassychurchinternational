"use client";

/**
 * Head Pastor biography: editor, workflow controls and the facts register.
 * All decisions are enforced again on the server; these forms only present them.
 */
import { useActionState } from "react";
import { Field, FormShell, Check } from "@/components/forms/form-shell";
import { Badge, Notice } from "@/components/ui";
import {
  advanceBiographySection,
  moveBiographySection,
  publishApprovedBiographyPackage,
  restoreBiographyRevision,
  saveBiographySection,
  unpublishBiographySection,
  updateBiographyFact,
  type PastorState,
} from "@/lib/actions/pastor";
import { BIO_KINDS, BIO_STATES, type BioState } from "@/lib/pastor/state";
import type { Fact, Revision, Section } from "@/lib/pastor/store";
import { FIRST_PUBLICATION_PACKAGE } from "@/lib/pastor/first-publication-package";

function SmallForm({
  action,
  children,
  submit,
  tone = "ghost",
}: {
  action: (state: PastorState | null, formData: FormData) => Promise<PastorState>;
  children?: React.ReactNode;
  submit: string;
  tone?: "ghost" | "primary" | "danger";
}) {
  const [state, formAction, pending] = useActionState<PastorState | null, FormData>(action, null);
  const className = tone === "primary" ? "btn btn-primary btn-sm" : tone === "danger" ? "btn btn-danger btn-sm" : "btn btn-ghost btn-sm";
  return (
    <form action={formAction} className="inline-flex flex-wrap items-center gap-2">
      {children}
      <button type="submit" className={className} disabled={pending}>
        {pending ? "…" : submit}
      </button>
      {state && !state.ok && state.message && (
        <span role="status" className="w-full text-[11px] text-danger-fg">
          {state.message}
        </span>
      )}
      {state?.ok && <span role="status" className="text-[11px] text-ok-fg">✓</span>}
    </form>
  );
}

export function SectionEditor({
  section,
  facts,
}: {
  section?: Section;
  facts: Fact[];
}) {
  const isPublished = section?.state === "published";

  return (
    <FormShell
      action={saveBiographySection}
      submitLabel={isPublished ? "Save live changes" : section ? "Save section" : "Create section"}
      pendingLabel="Saving…"
      footnote={
        isPublished
          ? "Changes are published immediately. The previous wording is kept in revision history and the editor is recorded in the audit log."
          : section
            ? "This section is not public yet. Changes remain private until verification and the Head Pastor's first-publication approval."
            : "A new section starts as supplied and remains private until verification and first-publication approval."
      }
    >
      {(state) => (
        <>
          {section && <input type="hidden" name="key" value={section.key} />}
          <Field label="Heading" name="heading" required defaultValue={section?.heading} error={state.fieldErrors?.heading} />
          <Field
            label="Kind"
            name="kind"
            type="select"
            options={BIO_KINDS}
            defaultValue={section?.kind ?? "chapter"}
            error={state.fieldErrors?.kind}
          />
          <Field
            label="Wording"
            name="body"
            type="textarea"
            rows={14}
            required
            defaultValue={section?.body}
            hint="Use blank lines between paragraphs. Report his testimony in the third person unless he supplies a quotation."
            error={state.fieldErrors?.body}
          />
          <fieldset className="rounded-xl border border-rule p-3">
            <legend className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              Facts this section relies on
            </legend>
            <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {facts.map((fact) => (
                <label key={fact.code} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-muted">
                  <input
                    type="checkbox"
                    name="factRefs"
                    value={fact.code}
                    defaultChecked={section?.factRefs.includes(fact.code) ?? false}
                    className="mt-0.5 h-3.5 w-3.5"
                  />
                  <span>
                    <span className="font-semibold text-fg">{fact.code}</span> {fact.label}
                    {fact.blocked && <Badge tone="warn">Blocked</Badge>}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Editor's note" name="note" placeholder="Why this changed" hint="Stored with the revision." />
        </>
      )}
    </FormShell>
  );
}

export function AdvanceSectionForm({ id, current }: { id: string; current: BioState }) {
  if (current === "supplied") {
    return (
      <SmallForm action={advanceBiographySection} submit="Mark verified">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="target" value="verified" />
      </SmallForm>
    );
  }
  if (current === "verified") {
    return (
      <SmallForm action={advanceBiographySection} submit="Approve wording" tone="primary">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="target" value="approved" />
      </SmallForm>
    );
  }
  if (current === "approved") {
    return (
      <SmallForm action={advanceBiographySection} submit="Publish" tone="primary">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="target" value="published" />
      </SmallForm>
    );
  }
  return (
    <SmallForm action={unpublishBiographySection} submit="Unpublish">
      <input type="hidden" name="id" value={id} />
    </SmallForm>
  );
}

export function MoveSectionForm({ id, direction }: { id: string; direction: "up" | "down" }) {
  return (
    <SmallForm action={moveBiographySection} submit={direction === "up" ? "↑" : "↓"}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="direction" value={direction} />
    </SmallForm>
  );
}

export function RestoreRevisionForm({ revisionId, revision }: { revisionId: string; revision: number }) {
  return (
    <SmallForm action={restoreBiographyRevision} submit={`Restore r${revision}`}>
      <input type="hidden" name="revisionId" value={revisionId} />
    </SmallForm>
  );
}

export function FactControls({ fact }: { fact: Fact }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {fact.state === "supplied" ? (
        <SmallForm action={updateBiographyFact} submit="Mark verified">
          <input type="hidden" name="code" value={fact.code} />
          <input type="hidden" name="field" value="verify" />
        </SmallForm>
      ) : (
        <Badge tone="success">Verified</Badge>
      )}
      <SmallForm action={updateBiographyFact} submit={fact.blocked ? "Lift block" : "Block"}>
        <input type="hidden" name="code" value={fact.code} />
        <input type="hidden" name="field" value={fact.blocked ? "unblock" : "block"} />
      </SmallForm>
      <SmallForm action={updateBiographyFact} submit={fact.publishable ? "Not public" : "May be public"}>
        <input type="hidden" name="code" value={fact.code} />
        <input type="hidden" name="field" value="publishable" />
      </SmallForm>
    </div>
  );
}

export function RevisionList({ revisions }: { revisions: Revision[] }) {
  if (revisions.length === 0) {
    return <p className="text-[12px] text-muted">No earlier revisions yet — this section has not been edited since it was drafted.</p>;
  }
  return (
    <ol className="space-y-3">
      {revisions.map((revision) => (
        <li key={revision.id} className="rounded-xl border border-rule bg-surface p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">r{revision.revision}</Badge>
            <Badge tone={revision.state === "published" ? "success" : "neutral"}>{revision.state}</Badge>
            <span className="text-[11px] text-muted">{revision.createdAt.slice(0, 16).replace("T", " ")}</span>
          </div>
          <p className="mt-1.5 text-[12px] font-semibold text-fg">{revision.heading}</p>
          <p className="mt-1 line-clamp-3 whitespace-pre-line text-[11.5px] leading-relaxed text-muted">{revision.body}</p>
          {revision.note && <p className="mt-1 text-[11px] text-muted">Note: {revision.note}</p>}
          <div className="mt-2">
            <RestoreRevisionForm revisionId={revision.id} revision={revision.revision} />
          </div>
        </li>
      ))}
    </ol>
  );
}

export function ApprovalNote() {
  return (
    <Notice tone="warning">
      Approving and publishing need the biography approval permission, which only the Super Admin holds.
      The Head Pastor must approve the exact wording before anything is published.
    </Notice>
  );
}

export function StateLegend() {
  return (
    <ul className="space-y-1.5 text-[11.5px] leading-relaxed text-muted">
      {BIO_STATES.map((state) => (
        <li key={state.value}>
          <span className="font-semibold text-fg">{state.label}</span> — {state.description}
        </li>
      ))}
    </ul>
  );
}

export function NewSectionToggle() {
  return (
    <details className="rounded-xl border border-rule p-4">
      <summary className="cursor-pointer text-[12.5px] font-semibold text-fg">Add a section</summary>
      <div className="mt-4">
        <SectionEditor facts={[]} />
      </div>
    </details>
  );
}

export { Check };


/**
 * One-time first publication. This is only rendered for the Super Admin/Head
 * Pastor. The full copy is shown here so the confirmation applies to the exact
 * wording that the server action will publish.
 */
export function PublishBiographyPackageForm() {
  const [state, formAction, pending] = useActionState<PastorState | null, FormData>(
    publishApprovedBiographyPackage,
    null,
  );

  return (
    <section className="card space-y-4 p-5">
      <div>
        <h2 className="text-[13px] font-semibold text-fg">First publication — review the complete biography</h2>
        <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
          The following eight sections will appear on the public Head Pastor page. The proposed mission
          and vision records are not part of this package; the church’s three recorded vision aims remain
          on the public About page.
        </p>
      </div>

      <ol className="space-y-3">
        {FIRST_PUBLICATION_PACKAGE.map((section) => (
          <li key={section.key} className="rounded-xl border border-rule p-3">
            <h3 className="text-[12px] font-semibold text-fg">{section.heading}</h3>
            <p className="mt-1 whitespace-pre-line text-[11.5px] leading-relaxed text-muted">
              {section.body}
            </p>
          </li>
        ))}
      </ol>

      <form action={formAction} className="space-y-3 border-t border-rule pt-4">
        <label className="flex items-start gap-2 text-[11.5px] leading-relaxed text-fg">
          <input
            type="checkbox"
            name="confirmed"
            value="yes"
            required
            className="mt-0.5 h-4 w-4"
          />
          <span>
            I confirm that Prophet Robert has reviewed and approved the exact biography wording shown
            above for first publication.
          </span>
        </label>
        <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>
          {pending ? "Publishing…" : "Approve and publish the biography"}
        </button>
        {state?.message && (
          <p role="status" className={state.ok ? "text-[11.5px] text-ok-fg" : "text-[11.5px] text-danger-fg"}>
            {state.message}
          </p>
        )}
      </form>
    </section>
  );
}
