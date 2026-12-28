"use client";

/**
 * Password-recovery and Google-second-factor forms.
 *
 * The forgot-password form always receives the same generic answer — the
 * server action decides nothing the browser can observe. Reset tokens travel
 * only in the link the member received; they are never logged or echoed.
 */
import { useActionState } from "react";
import { Notice } from "@/components/ui";
import { Field } from "./form-shell";
import {
  googleMfaAction,
  requestPasswordResetAction,
  resetPasswordAction,
  type ActionState,
} from "@/lib/auth/actions";

function Submit({ pending, label, pendingLabel }: { pending: boolean; label: string; pendingLabel: string }) {
  return (
    <button type="submit" className="btn btn-primary w-full" disabled={pending}>
      {pending ? pendingLabel : label}
    </button>
  );
}

export function ForgotPasswordForm() {
  const [state, formAction, pending] = useActionState<ActionState | null, FormData>(
    requestPasswordResetAction,
    null,
  );
  return (
    <div>
      <h1 className="font-display text-[1.8rem] text-fg">Reset your password</h1>
      <p className="mt-2 text-[13.5px] text-muted">
        Enter the email on your account. If an account is found, a reset link is recorded for you —
        each link works once and expires after 30 minutes.
      </p>
      <form action={formAction} className="mt-7 space-y-4">
        {state?.message && <Notice tone={state.ok ? "success" : "warning"}>{state.message}</Notice>}
        <Field
          label="Email address"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
        />
        <Submit pending={pending} label="Request reset link" pendingLabel="Recording request…" />
      </form>
      <p className="mt-6 text-center text-[12px] text-muted">
        Locked out and cannot reset? The church office can issue you a reset link — contact the
        office and we will help you back in safely.
      </p>
    </div>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState<ActionState | null, FormData>(
    resetPasswordAction,
    null,
  );
  return (
    <div>
      <h1 className="font-display text-[1.8rem] text-fg">Set a new password</h1>
      <p className="mt-2 text-[13.5px] text-muted">
        Choose a new password. You will be signed out on every device.
      </p>
      <form action={formAction} className="mt-7 space-y-4">
        <input type="hidden" name="token" value={token} />
        {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}
        <Field
          label="New password"
          name="newPassword"
          type="password"
          required
          autoComplete="new-password"
          hint="At least 10 characters, including a letter and a number."
          error={state?.fieldErrors?.newPassword}
        />
        <Field
          label="Confirm new password"
          name="confirmPassword"
          type="password"
          required
          autoComplete="new-password"
          error={state?.fieldErrors?.confirmPassword}
        />
        <Submit pending={pending} label="Update password" pendingLabel="Updating…" />
      </form>
    </div>
  );
}

/** Second factor after a Google sign-in on an MFA-enabled account. */
export function GoogleMfaForm({ pendingToken }: { pendingToken: string }) {
  const [state, formAction, pending] = useActionState<ActionState | null, FormData>(
    googleMfaAction,
    null,
  );
  return (
    <div>
      <h1 className="font-display text-[1.8rem] text-fg">One more step</h1>
      <p className="mt-2 text-[13.5px] text-muted">
        Google confirmed who you are. Because two-step verification is on for this account,
        enter your authenticator code (or a one-time recovery code) to finish signing in.
      </p>
      <form action={formAction} className="mt-7 space-y-4">
        <input type="hidden" name="pendingToken" value={pendingToken} />
        {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}
        <Field
          label="Authenticator code"
          name="totp"
          hint="6-digit code from your authenticator app."
          autoComplete="one-time-code"
          maxLength={6}
        />
        <Field
          label="Recovery code"
          name="recoveryCode"
          hint="Only if you cannot use your authenticator. Each code works once."
          autoComplete="one-time-code"
        />
        <Submit pending={pending} label="Finish signing in" pendingLabel="Checking…" />
      </form>
    </div>
  );
}
