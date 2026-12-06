"use client";

import { useActionState } from "react";
import { registerForEvent, type FormState } from "@/lib/actions/public";
import { Notice } from "@/components/ui";

export function EventRegisterForm({
  eventId,
  capacity,
  registered,
}: {
  eventId: string;
  capacity: number | null;
  registered: number;
}) {
  const [state, action, pending] = useActionState<FormState | null, FormData>(registerForEvent, null);
  const full = capacity != null && registered >= capacity;

  if (state?.ok) {
    return <Notice tone="success">{state.message}</Notice>;
  }

  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="eventId" value={eventId} />
      <div>
        <label htmlFor={`guests-${eventId}`} className="field-label !mb-1 !text-[11px]">
          Guests
        </label>
        <input
          id={`guests-${eventId}`}
          name="guests"
          type="number"
          min={0}
          max={20}
          defaultValue={0}
          className="field-input !min-h-9 !w-20 !py-1.5 !text-[12.5px]"
        />
      </div>
      <button type="submit" className="btn btn-primary btn-sm" disabled={pending || full}>
        {full ? "Full" : pending ? "Registering…" : "Register"}
      </button>
      {state && !state.ok && state.message && (
        <p className="w-full text-[11.5px] text-danger-fg">{state.message}</p>
      )}
      {capacity != null && (
        <p className="w-full text-[10.5px] text-muted">
          {registered} of {capacity} places taken
        </p>
      )}
    </form>
  );
}
