"use client";

/**
 * Google identity panel for Account security. Shown only when Google
 * sign-in is configured server-side. Linking happens through the OAuth
 * start route (mode=link) so the signed-in session is the proof; unlinking
 * is a server action that refuses to strand a password-less account.
 */
import { useActionState } from "react";
import { Notice } from "@/components/ui";
import { unlinkGoogleAction, type AccountActionState } from "@/lib/auth/account-actions";

export function GoogleLinkPanel({
  linkedEmail,
  linkedAt,
}: {
  linkedEmail: string | null;
  linkedAt: string | null;
}) {
  const [state, formAction, pending] = useActionState<AccountActionState | null, FormData>(
    unlinkGoogleAction,
    null,
  );

  if (!linkedEmail && !linkedAt) {
    return (
      <section className="card p-5">
        <h2 className="text-[13px] font-semibold text-fg">Google sign-in</h2>
        <p className="mt-2 text-[12px] leading-relaxed text-muted">
          Not linked. Linking connects your Google account to this member account — it never
          changes your role or permissions, and your password keeps working.
        </p>
        <a href="/api/auth/google/start?mode=link" className="btn btn-outline btn-sm mt-3">
          Link my Google account
        </a>
      </section>
    );
  }

  return (
    <section className="card p-5">
      <h2 className="text-[13px] font-semibold text-fg">Google sign-in</h2>
      <p className="mt-2 text-[12px] leading-relaxed text-muted">
        Linked{linkedEmail ? ` to ${linkedEmail}` : ""}
        {linkedAt ? ` since ${linkedAt.slice(0, 10)}` : ""}. You can sign in with Google or
        with your password.
      </p>
      {state?.message && (
        <div className="mt-3">
          <Notice tone={state.ok ? "success" : "error"}>{state.message}</Notice>
        </div>
      )}
      <form action={formAction} className="mt-3">
        <button type="submit" className="btn btn-ghost btn-sm" disabled={pending}>
          {pending ? "Unlinking…" : "Unlink Google"}
        </button>
      </form>
    </section>
  );
}
