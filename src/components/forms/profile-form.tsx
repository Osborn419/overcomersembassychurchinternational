"use client";

import { useActionState } from "react";
import { updateProfilePreferences, type FormState } from "@/lib/actions/public";
import { Notice } from "@/components/ui";
import { Field, Check } from "./form-shell";

export function ProfilePreferencesForm({
  profile,
  branches,
}: {
  profile: {
    fullName: string;
    email: string;
    phone: string | null;
    city: string | null;
    displayName: string | null;
    leaderboardConsent: boolean;
  };
  branches: { value: string; label: string }[];
}) {
  const [state, action, pending] = useActionState<FormState | null, FormData>(
    updateProfilePreferences,
    null,
  );

  return (
    <form action={action} className="space-y-4">
      {state?.ok && <Notice tone="success">{state.message}</Notice>}
      {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}

      <Field label="Full name" name="fullNameDisplay" defaultValue={profile.fullName} />
      <Field label="Email address" name="emailDisplay" defaultValue={profile.email} hint="Contact the church office to change your sign-in email." />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone" name="phone" type="tel" defaultValue={profile.phone ?? ""} />
        <Field label="City" name="city" defaultValue={profile.city ?? ""} />
      </div>
      <Field
        label="Leaderboard display name"
        name="displayName"
        defaultValue={profile.displayName ?? ""}
        placeholder="e.g. Ama M."
        hint="Used only when leaderboard visibility is on. Leave blank to use your first name and last initial."
        error={state?.fieldErrors?.displayName}
      />
      <Check
        name="leaderboardConsent"
        defaultChecked={profile.leaderboardConsent}
        label="Show my name in the members’ monthly ranking"
        hint="Without this you appear as “A member of the Embassy”. Your points still count."
      />

      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Saving…" : "Save preferences"}
      </button>
      <p className="text-[11px] text-muted">
        Branch assignment: {branches.length > 0 ? "ask the membership team to move you between branches." : "branches are being confirmed."}
      </p>
    </form>
  );
}
