"use client";

/**
 * Administrator-issued password reset link (members.manage only — the server
 * action re-checks). The returned URL is shown once to the administrator for
 * hand-over to the member; it is never stored or re-displayable.
 */
import { useActionState, useState } from "react";
import {
  issuePasswordResetLinkAction,
  type AccountActionState,
} from "@/lib/auth/account-actions";

export function IssueResetLinkForm({ profileId }: { profileId: string }) {
  const [state, formAction, pending] = useActionState<AccountActionState | null, FormData>(
    issuePasswordResetLinkAction,
    null,
  );
  const [copied, setCopied] = useState(false);

  return (
    <form action={formAction} className="mt-2 max-w-[260px]">
      <input type="hidden" name="profileId" value={profileId} />
      {state?.resetUrl ? (
        <div className="space-y-1.5 text-left">
          <p className="break-all rounded bg-subtle p-2 text-[11px] text-fg">{state.resetUrl}</p>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              void navigator.clipboard?.writeText(state.resetUrl ?? "").then(() => setCopied(true));
            }}
          >
            {copied ? "Copied" : "Copy link"}
          </button>
          <p className="text-[10.5px] text-muted">Works once, expires in 30 minutes. Hand it to the member directly.</p>
        </div>
      ) : (
        <>
          <button type="submit" className="btn btn-ghost btn-sm" disabled={pending}>
            {pending ? "Creating…" : "Issue password reset link"}
          </button>
          {state?.message && <p className="mt-1 text-[11px] text-danger-fg">{state.message}</p>}
        </>
      )}
    </form>
  );
}
