"use client";

/**
 * Approve and reject controls for one submission.
 *
 * The buttons are a convenience, not the permission: both actions call
 * `approveProgramme()` / `rejectProgramme()`, which require `events.approve` on the
 * server. Rejecting asks for a reason first, because the reason is stored with the
 * programme and shown to whoever prepared it.
 */
import { useActionState, useState } from "react";
import { approveProgrammeAction, rejectProgrammeAction } from "@/lib/actions/admin-approvals";
import { Notice } from "@/components/ui";
import type { AdminState } from "@/lib/actions/admin-extras";

export function ApprovalActions({ id, title }: { id: string; title: string }) {
  const [approveState, approve, approving] = useActionState<AdminState | null, FormData>(
    approveProgrammeAction,
    null,
  );
  const [rejectState, reject, rejecting] = useActionState<AdminState | null, FormData>(
    rejectProgrammeAction,
    null,
  );
  const [showReject, setShowReject] = useState(false);

  return (
    <div className="mt-4 space-y-3 border-t border-rule pt-4">
      {approveState && <Notice tone={approveState.ok ? "success" : "error"}>{approveState.message}</Notice>}
      {rejectState && <Notice tone={rejectState.ok ? "success" : "error"}>{rejectState.message}</Notice>}

      <div className="flex flex-wrap items-center gap-2">
        <form action={approve}>
          <input type="hidden" name="id" value={id} />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={approving || rejecting}
            data-testid={`approve-${id}`}
            aria-label={`Approve and publish ${title}`}
          >
            {approving ? "Publishing…" : "Approve & publish"}
          </button>
        </form>

        <button
          type="button"
          className="btn btn-outline"
          onClick={() => setShowReject((open) => !open)}
          data-testid={`reject-toggle-${id}`}
        >
          {showReject ? "Cancel rejection" : "Reject…"}
        </button>
      </div>

      {showReject && (
        <form action={reject} className="space-y-2 rounded-xl border border-rule bg-subtle p-3">
          <input type="hidden" name="id" value={id} />
          <label className="block text-[11.5px] font-semibold text-fg" htmlFor={`note-${id}`}>
            Why is this being rejected? (shown to the events administrator; not public)
          </label>
          <textarea
            id={`note-${id}`}
            name="note"
            rows={2}
            maxLength={500}
            className="w-full rounded-lg border border-rule bg-surface px-3 py-2 text-[12.5px] text-fg"
            placeholder="e.g. The venue has not been confirmed yet."
          />
          <button
            type="submit"
            className="btn btn-outline"
            disabled={rejecting || approving}
            data-testid={`reject-${id}`}
          >
            {rejecting ? "Rejecting…" : "Reject submission"}
          </button>
        </form>
      )}
    </div>
  );
}
