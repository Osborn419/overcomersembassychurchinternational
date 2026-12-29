"use client";

import { useActionState } from "react";
import { Badge, Notice } from "@/components/ui";
import { Field, Check } from "@/components/forms/form-shell";
import { saveMinistry, setMinistryStatus, type OpsState } from "@/lib/actions/ops";

export type MinistryFormRecord = {
  id: string;
  name: string;
  summary: string | null;
  body: string | null;
  leaderName: string | null;
  contactEmail: string | null;
  sortOrder: number;
  isPublished: boolean;
  contentStatus: string;
};

export function MinistryForm({ ministry }: { ministry?: MinistryFormRecord }) {
  const [state, action, pending] = useActionState<OpsState | null, FormData>(saveMinistry, null);

  return (
    <form action={action} className="space-y-4">
      {state?.ok && <Notice tone="success">{state.message}</Notice>}
      {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}
      {ministry && <input type="hidden" name="id" value={ministry.id} />}

      <Field
        label="Ministry or department name"
        name="name"
        required
        defaultValue={ministry?.name}
        error={state?.fieldErrors?.name}
      />
      <Field
        label="Short introduction"
        name="summary"
        type="textarea"
        rows={2}
        required
        defaultValue={ministry?.summary ?? ""}
        hint="This appears on the public ministry listing. Use a clear, church-approved description."
        error={state?.fieldErrors?.summary}
      />
      <Field
        label="Full description"
        name="body"
        type="textarea"
        rows={5}
        defaultValue={ministry?.body ?? ""}
        hint="Optional. Use only details confirmed by the church."
        error={state?.fieldErrors?.body}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Ministry leader"
          name="leaderName"
          defaultValue={ministry?.leaderName ?? ""}
          hint="Only publish a person's name with their approval."
          error={state?.fieldErrors?.leaderName}
        />
        <Field
          label="Public contact email"
          name="contactEmail"
          type="email"
          defaultValue={ministry?.contactEmail ?? ""}
          hint="Leave blank until an official contact address is approved."
          error={state?.fieldErrors?.contactEmail}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Display order"
          name="sortOrder"
          type="number"
          defaultValue={ministry?.sortOrder ?? 100}
          hint="Lower numbers appear first."
          error={state?.fieldErrors?.sortOrder}
        />
        <Field
          label="Content verification"
          name="contentStatus"
          type="select"
          defaultValue={ministry?.contentStatus ?? "placeholder"}
          options={[
            { value: "placeholder", label: "Draft — not yet verified" },
            { value: "verified", label: "Verified by the church" },
          ]}
          hint="Only verified information can be published."
        />
      </div>
      <Check name="publish" label="Publish this ministry on the public website" defaultChecked={ministry?.isPublished} />
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Saving…" : "Save ministry"}
      </button>
    </form>
  );
}

export function MinistryStatusForm({
  id,
  isPublished,
  contentStatus,
}: {
  id: string;
  isPublished: boolean;
  contentStatus: string;
}) {
  const [state, action, pending] = useActionState<OpsState | null, FormData>(setMinistryStatus, null);
  const canPublish = contentStatus === "verified";

  return (
    <div className="space-y-1.5">
      {state?.ok && <Notice tone="success">{state.message}</Notice>}
      {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}
      {!isPublished && !canPublish && (
        <p className="text-[10.5px] text-muted">Mark the ministry verified in its edit form before publishing.</p>
      )}
      <form action={action}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="status" value={isPublished ? "draft" : "published"} />
        <button
          type="submit"
          className="text-[11px] font-semibold text-accent hover:underline disabled:cursor-not-allowed disabled:opacity-50"
          disabled={pending || (!isPublished && !canPublish)}
        >
          {pending ? "Saving…" : isPublished ? "Unpublish" : "Publish"}
        </button>
      </form>
    </div>
  );
}
