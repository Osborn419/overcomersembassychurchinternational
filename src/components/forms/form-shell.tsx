"use client";

import type { ReactNode } from "react";
import { useActionState } from "react";
import { Notice } from "@/components/ui";

/**
 * Shared client shell for progressive-enhancement forms.
 * Forms work without JavaScript (native POST) and progressively enhance with
 * inline validation feedback once hydrated.
 */
export interface FormShellState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
  reference?: string;
}

export type FormAction = (
  state: FormShellState | null,
  formData: FormData,
) => Promise<FormShellState>;

export function FormShell({
  action,
  children,
  submitLabel,
  pendingLabel = "Sending…",
  footnote,
  resetOnSuccess = false,
}: {
  action: FormAction;
  children: (state: FormShellState) => ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  footnote?: ReactNode;
  resetOnSuccess?: boolean;
}) {
  const [state, formAction, pending] = useActionState<FormShellState | null, FormData>(
    async (previous, formData) => action(previous, formData),
    null,
  );

  const current: FormShellState = state ?? { ok: false };

  /*
   * Submit feedback is announced: the notice below lives in a polite live
   * region, so a screen reader reports "Thank you" (or the validation summary)
   * the moment the server responds, without the visitor having to hunt for it.
   * While a submit is in flight the form is marked `aria-busy`.
   */
  return (
    <form
      action={formAction}
      className="space-y-4"
      aria-busy={pending || undefined}
      key={resetOnSuccess && current.ok ? current.reference ?? "done" : "form"}
    >
      <div aria-live="polite">
        {current.ok && current.message && (
          <Notice tone="success" title="Thank you">
            {current.message}
            {current.reference && (
              <span className="mt-1 block text-[11.5px] uppercase tracking-[0.14em] opacity-70">
                Reference {current.reference}
              </span>
            )}
          </Notice>
        )}
        {!current.ok && current.message && (
          <Notice tone={current.fieldErrors ? "warning" : "error"}>{current.message}</Notice>
        )}
      </div>

      {children(current)}

      <button type="submit" className="btn btn-primary w-full" disabled={pending}>
        {pending ? pendingLabel : submitLabel}
      </button>
      {footnote && <div className="pt-1 text-[11.5px] leading-relaxed text-muted">{footnote}</div>}
    </form>
  );
}

export function Field({
  label,
  name,
  type = "text",
  required,
  placeholder,
  hint,
  error,
  options,
  rows,
  defaultValue,
  autoComplete,
  min,
  max,
  maxLength,
}: {
  label: string;
  name: string;
  type?: "text" | "email" | "tel" | "password" | "date" | "datetime-local" | "number" | "textarea" | "select";
  required?: boolean;
  placeholder?: string;
  hint?: string;
  error?: string;
  options?: readonly { value: string; label: string }[];
  rows?: number;
  defaultValue?: string | number;
  autoComplete?: string;
  min?: number;
  max?: number;
  maxLength?: number;
}) {
  const id = `field-${name}`;
  const common = {
    id,
    name,
    required,
    placeholder,
    defaultValue,
    autoComplete,
    maxLength,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": hint || error ? `${id}-help` : undefined,
    className: "field-input",
  };

  return (
    <div>
      <label htmlFor={id} className="field-label">
        {label}
        {required && <span className="ml-0.5 text-gold-deep">*</span>}
        {!required && <span className="ml-1.5 text-[11px] font-normal text-muted">optional</span>}
      </label>
      {type === "textarea" ? (
        <textarea {...common} rows={rows ?? 4} />
      ) : type === "select" ? (
        <select {...common}>
          {options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input {...common} type={type} min={min} max={max} />
      )}
      {error ? (
        <p id={`${id}-help`} className="field-error">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-help`} className="field-hint">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function Check({
  label,
  name,
  hint,
  defaultChecked,
  error,
}: {
  label: ReactNode;
  name: string;
  hint?: string;
  defaultChecked?: boolean;
  error?: string;
}) {
  const id = `check-${name}`;
  return (
    <div>
      <label htmlFor={id} className="flex cursor-pointer items-start gap-3">
        <input
          id={id}
          name={name}
          type="checkbox"
          defaultChecked={defaultChecked}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-0.5 h-4 w-4 shrink-0 rounded border-rule accent-[var(--t-accent)]"
        />
        <span className="text-[12.5px] leading-relaxed text-muted">
          {label}
          {hint && <span className="mt-0.5 block text-[11.5px] text-muted">{hint}</span>}
        </span>
      </label>
      {error && (
        <p id={`${id}-error`} className="field-error ml-7">
          {error}
        </p>
      )}
    </div>
  );
}
