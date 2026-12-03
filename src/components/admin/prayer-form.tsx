"use client";

import { useActionState } from "react";
import { respondToPrayer, type AdminState } from "@/lib/actions/admin-extras";

export function PrayerResponseForm({
  requestId,
  currentNote,
  status,
}: {
  requestId: string;
  currentNote: string;
  status: string;
}) {
  const [state, action, pending] = useActionState<AdminState | null, FormData>(respondToPrayer, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="requestId" value={requestId} />
      <div className="min-w-[220px] flex-1">
        <label htmlFor={`note-${requestId}`} className="field-label !mb-1 !text-[11px]">
          Pastoral note (visible to the member)
        </label>
        <input
          id={`note-${requestId}`}
          name="note"
          defaultValue={currentNote}
          className="field-input !min-h-9 !py-1.5 !text-[12px]"
          placeholder="A short word of encouragement…"
        />
      </div>
      <select name="status" defaultValue={status} className="field-input !min-h-9 !w-auto !py-1.5 !text-[12px]">
        <option value="open">Open</option>
        <option value="prayed">Prayed for</option>
        <option value="closed">Closed</option>
      </select>
      <button type="submit" className="btn btn-outline btn-sm" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </button>
      {state && <span className={`text-[11px] ${state.ok ? "text-emerald-700" : "text-rose-700"}`}>{state.message}</span>}
    </form>
  );
}
