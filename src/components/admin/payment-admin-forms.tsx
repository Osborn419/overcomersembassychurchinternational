"use client";

/** Finance-admin forms for online giving: reconcile + category management. */
import { useActionState } from "react";
import { Notice } from "@/components/ui";
import {
  reconcilePaymentAction,
  saveGivingCategoryAction,
  type PaymentAdminState,
} from "@/lib/payments/admin-actions";

export function ReconcilePaymentForm({ reference }: { reference: string }) {
  const [state, formAction, pending] = useActionState<PaymentAdminState | null, FormData>(
    reconcilePaymentAction,
    null,
  );
  return (
    <form action={formAction} className="inline-flex flex-wrap items-center gap-2">
      <input type="hidden" name="reference" value={reference} />
      <button type="submit" className="btn btn-ghost btn-sm" disabled={pending}>
        {pending ? "Checking…" : "Reconcile"}
      </button>
      {state && !state.ok && <span className="text-[11px] text-danger-fg">{state.message}</span>}
      {state?.ok && <span className="text-[11px] text-muted">{state.message}</span>}
    </form>
  );
}

export function SaveCategoryForm({
  initial,
}: {
  initial?: { value: string; label: string; description: string | null; sortOrder: number };
}) {
  const [state, formAction, pending] = useActionState<PaymentAdminState | null, FormData>(
    saveGivingCategoryAction,
    null,
  );
  return (
    <form action={formAction} className="card space-y-3 p-5">
      <h2 className="text-[13px] font-semibold text-fg">
        {initial ? `Edit “${initial.label}”` : "Add a giving category"}
      </h2>
      {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}
      {state?.ok && state.message && <Notice tone="success">{state.message}</Notice>}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-[11.5px] font-medium text-muted">
          Code (e.g. missions-appeal)
          <input
            name="value"
            required
            defaultValue={initial?.value ?? ""}
            readOnly={Boolean(initial)}
            className="field-input mt-1 h-9 text-[12px]"
            placeholder="value"
          />
          {state?.fieldErrors?.value && <span className="mt-1 block text-danger-fg">{state.fieldErrors.value}</span>}
        </label>
        <label className="text-[11.5px] font-medium text-muted">
          Label shown to givers
          <input
            name="label"
            required
            defaultValue={initial?.label ?? ""}
            className="field-input mt-1 h-9 text-[12px]"
            placeholder="Missions appeal"
          />
          {state?.fieldErrors?.label && <span className="mt-1 block text-danger-fg">{state.fieldErrors.label}</span>}
        </label>
        <label className="text-[11.5px] font-medium text-muted">
          Sort order
          <input
            name="sortOrder"
            type="number"
            min={0}
            max={999}
            defaultValue={initial?.sortOrder ?? 100}
            className="field-input mt-1 h-9 text-[12px]"
          />
        </label>
      </div>
      <label className="block text-[11.5px] font-medium text-muted">
        Description (optional, for administrators)
        <input
          name="description"
          defaultValue={initial?.description ?? ""}
          className="field-input mt-1 h-9 text-[12px]"
          placeholder="For the finance team"
        />
      </label>
      <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>
        {pending ? "Saving…" : "Save category"}
      </button>
    </form>
  );
}
