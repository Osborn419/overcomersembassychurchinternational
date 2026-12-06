"use client";

import { useActionState, useState } from "react";
import { Notice } from "@/components/ui";
import {
  prepareRecognitionAction,
  approveRecognitionAction,
  publishRecognitionAction,
  type RecognitionState,
} from "@/lib/actions/recognition";

export function PrepareRecognitionForm({ period, months }: { period: string; months: { value: string; label: string }[] }) {
  const [state, action, pending] = useActionState<RecognitionState | null, FormData>(
    prepareRecognitionAction,
    null,
  );
  return (
    <form action={action} className="space-y-3">
      {state && (
        <Notice tone={state.ok ? "success" : "error"}>{state.message}</Notice>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="period" className="field-label !text-[11.5px]">
            Reporting month
          </label>
          <select id="period" name="period" defaultValue={period} className="field-input !min-h-9 !py-1.5 !text-[12.5px]">
            {months.map((month) => (
              <option key={month.value} value={month.value}>
                {month.label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn-ink btn-sm" disabled={pending}>
          {pending ? "Calculating…" : "Recalculate & prepare winners"}
        </button>
      </div>
      <p className="text-[11.5px] leading-relaxed text-muted">
        Recomputes the month from submitted assessments and proposes the top three. Nothing becomes
        public at this stage.
      </p>
    </form>
  );
}

export function ApproveRecognitionForm({
  period,
  winners,
}: {
  period: string;
  winners: { profileId: string; displayName: string; points: number }[];
}) {
  const [state, action, pending] = useActionState<RecognitionState | null, FormData>(
    approveRecognitionAction,
    null,
  );
  const [order, setOrder] = useState(winners.map((winner) => winner.profileId));

  const move = (index: number, direction: -1 | 1) => {
    const next = [...order];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setOrder(next);
  };

  const nameFor = (id: string) => winners.find((winner) => winner.profileId === id)?.displayName ?? "Member";

  return (
    <form action={action} className="space-y-4">
      {state && <Notice tone={state.ok ? "success" : "error"}>{state.message}</Notice>}
      <input type="hidden" name="period" value={period} />
      {order.map((id) => (
        <input key={id} type="hidden" name="winnerOrder" value={id} />
      ))}

      <p className="text-[12px] leading-relaxed text-muted">
        Proposed order. Use the arrows to override the ranking — pastoral judgement is permitted and
        will be recorded.
      </p>

      <ol className="space-y-2">
        {order.map((id, index) => (
          <li key={id} className="flex items-center gap-3 rounded-lg border border-rule bg-surface px-3 py-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-subtle text-[11px] font-bold text-fg">
              {index + 1}
            </span>
            <span className="flex-1 text-[12.5px] font-medium text-fg">{nameFor(id)}</span>
            <span className="text-[11.5px] text-muted">
              {winners.find((winner) => winner.profileId === id)?.points ?? 0} pts
            </span>
            <span className="flex gap-1">
              <button
                type="button"
                aria-label="Move up"
                onClick={() => move(index, -1)}
                disabled={index === 0}
                className="rounded border border-rule px-1.5 text-[11px] disabled:opacity-30"
              >
                ↑
              </button>
              <button
                type="button"
                aria-label="Move down"
                onClick={() => move(index, 1)}
                disabled={index === order.length - 1}
                className="rounded border border-rule px-1.5 text-[11px] disabled:opacity-30"
              >
                ↓
              </button>
            </span>
          </li>
        ))}
        {order.length === 0 && (
          <li className="rounded-lg border border-dashed border-rule px-3 py-4 text-center text-[12px] text-muted">
            No eligible winners this month (a minimum of 10 participation points is required).
          </li>
        )}
      </ol>

      <div>
        <label htmlFor="note" className="field-label">
          Approval note (optional)
        </label>
        <textarea
          id="note"
          name="note"
          rows={2}
          className="field-input"
          placeholder="e.g. Approved after review of the results."
        />
      </div>

      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Approving…" : "Approve as Head Pastor"}
      </button>
    </form>
  );
}

export function PublishRecognitionForm({
  period,
  suggestion,
}: {
  period: string;
  suggestion: string;
}) {
  const [state, action, pending] = useActionState<RecognitionState | null, FormData>(
    publishRecognitionAction,
    null,
  );
  return (
    <form action={action} className="space-y-3">
      {state && <Notice tone={state.ok ? "success" : "error"}>{state.message}</Notice>}
      <input type="hidden" name="period" value={period} />
      <div>
        <label htmlFor="announcement" className="field-label">
          Official announcement
        </label>
        <textarea
          id="announcement"
          name="announcement"
          rows={6}
          defaultValue={suggestion}
          className="field-input"
        />
        <p className="field-hint">
          This text is published on the public site and sent to each winner as a notification.
          Certificates are issued automatically on publish.
        </p>
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Publishing…" : "Publish announcement & issue certificates"}
      </button>
    </form>
  );
}
