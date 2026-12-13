"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Notice } from "@/components/ui";
import { Field, Check } from "./form-shell";
import {
  loginAction,
  registerAction,
  changePasswordAction,
  type ActionState,
} from "@/lib/auth/actions";

function SubmitButton({ pending, label, pendingLabel }: { pending: boolean; label: string; pendingLabel: string }) {
  return (
    <button type="submit" className="btn btn-primary w-full" disabled={pending}>
      {pending ? pendingLabel : label}
    </button>
  );
}

export function LoginForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState<ActionState | null, FormData>(loginAction, null);

  return (
    <div>
      <h1 className="font-display text-[1.8rem] text-fg">Welcome back</h1>
      <p className="mt-2 text-[13.5px] text-muted">
        Sign in to your member portal to continue your learning.
      </p>

      <form action={formAction} className="mt-7 space-y-4">
        <input type="hidden" name="next" value={next} />
        {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}

        <Field
          label="Email address"
          name="email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
        />
        <Field
          label="Password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
        />
        <Field
          label="Authenticator code"
          name="totp"
          hint="Only required if you have enabled two-step verification."
          autoComplete="one-time-code"
          maxLength={6}
        />
        <Field
          label="Recovery code"
          name="recoveryCode"
          hint="Lost your authenticator? Enter one of your saved recovery codes instead. Each code works once."
          autoComplete="one-time-code"
        />
        <div className="flex items-center justify-between">
          <Check name="remember" label="Keep me signed in" defaultChecked />
          <Link href="/contact" className="text-[12px] font-medium text-gold-deep hover:underline">
            Forgot password?
          </Link>
        </div>
        <SubmitButton pending={pending} label="Sign in" pendingLabel="Signing in…" />
      </form>

      <p className="mt-6 text-center text-[13px] text-muted">
        New to the Embassy?{" "}
        <Link href="/register" className="font-semibold text-gold-deep hover:underline">
          Create an account
        </Link>
      </p>
      <p className="mt-3 text-center text-[11.5px] text-muted">
        Password reset is handled by the church office while email delivery is being configured.
      </p>
    </div>
  );
}

export function RegisterForm() {
  const [state, formAction, pending] = useActionState<ActionState | null, FormData>(registerAction, null);

  return (
    <div>
      <h1 className="font-display text-[1.8rem] text-fg">Join the Embassy family</h1>
      <p className="mt-2 text-[13.5px] text-muted">
        Create your member account. It takes about a minute.
      </p>

      <form action={formAction} className="mt-7 space-y-4">
        {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}

        <Field
          label="Full name"
          name="fullName"
          required
          autoComplete="name"
          placeholder="e.g. Ama Mensah"
          error={state?.fieldErrors?.fullName}
        />
        <Field
          label="Email address"
          name="email"
          type="email"
          required
          autoComplete="email"
          error={state?.fieldErrors?.email}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Phone" name="phone" type="tel" autoComplete="tel" placeholder="+233 …" />
          <Field label="City" name="city" autoComplete="address-level2" />
        </div>
        <Field
          label="Country"
          name="country"
          defaultValue="Ghana"
          autoComplete="country-name"
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Password"
            name="password"
            type="password"
            required
            autoComplete="new-password"
            hint="At least 10 characters, with a letter and a number."
            error={state?.fieldErrors?.password}
          />
          <Field
            label="Confirm password"
            name="confirmPassword"
            type="password"
            required
            autoComplete="new-password"
            error={state?.fieldErrors?.confirmPassword}
          />
        </div>

        <Check
          name="leaderboardConsent"
          label="Show my name on the monthly leaderboard"
          hint="Optional. Without this you appear as “A member of the Embassy”. You can change this later."
        />
        <Check
          name="acceptTerms"
          label={
            <>
              I agree to the{" "}
              <Link href="/legal/terms" className="link-underline text-gold-deep">
                terms of use
              </Link>{" "}
              and{" "}
              <Link href="/legal/privacy" className="link-underline text-gold-deep">
                privacy notice
              </Link>
              .
            </>
          }
          error={state?.fieldErrors?.acceptTerms}
        />

        <SubmitButton pending={pending} label="Create my account" pendingLabel="Creating account…" />
      </form>

      <p className="mt-6 text-center text-[13px] text-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-semibold text-gold-deep hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

export function ChangePasswordForm({ firstTime = false }: { firstTime?: boolean }) {
  const [state, formAction, pending] = useActionState<ActionState | null, FormData>(
    changePasswordAction,
    null,
  );

  return (
    <div>
      <h1 className="font-display text-[1.7rem] text-fg">
        {firstTime ? "Set a new password" : "Change your password"}
      </h1>
      <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
        {firstTime
          ? "Your account is using a temporary password issued by the church. Please choose your own before continuing."
          : "For your security you will be signed out of all devices after changing your password."}
      </p>

      <form action={formAction} className="mt-7 space-y-4">
        {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}
        <Field
          label="Current password"
          name="currentPassword"
          type="password"
          required
          autoComplete="current-password"
          error={state?.fieldErrors?.currentPassword}
        />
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
        <SubmitButton pending={pending} label="Update password" pendingLabel="Updating…" />
      </form>
    </div>
  );
}
