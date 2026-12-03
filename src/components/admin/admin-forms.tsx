"use client";

import { useActionState, useState } from "react";
import { Notice } from "@/components/ui";
import { Field, Check } from "@/components/forms/form-shell";
import {
  createAdministrator,
  changeAdministratorRole,
  removeAdministrator,
  resetAdministratorPassword,
  setMemberStatus,
  saveSettings,
  type AdminState,
} from "@/lib/actions/admin";

export function CreateAdministratorForm({ roles }: { roles: { value: string; label: string }[] }) {
  const [state, action, pending] = useActionState<AdminState | null, FormData>(createAdministrator, null);

  return (
    <form action={action} className="space-y-4">
      {state?.ok && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-[13px] font-semibold text-emerald-900">{state.message}</p>
          {state.secret && (
            <div className="mt-2 rounded-lg bg-white px-3 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-stone">
                One-time password
              </p>
              <code className="mt-1 block break-all text-[13px] font-semibold tracking-[0.08em] text-ink">
                {state.secret}
              </code>
            </div>
          )}
        </div>
      )}
      {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" name="fullName" required error={state?.fieldErrors?.fullName} />
        <Field label="Email address" name="email" type="email" required error={state?.fieldErrors?.email} />
      </div>
      <Field label="Role" name="role" type="select" options={roles} required error={state?.fieldErrors?.role} />
      <p className="text-[11.5px] leading-relaxed text-stone">
        The new administrator receives a one-time password that must be changed at first sign-in.
        Their access is limited to the permissions of the role you choose.
      </p>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Creating…" : "Create administrator"}
      </button>
    </form>
  );
}

export function RoleChangeForm({
  profileId,
  currentRole,
  roles,
}: {
  profileId: string;
  currentRole: string;
  roles: { value: string; label: string }[];
}) {
  const [state, action, pending] = useActionState<AdminState | null, FormData>(
    changeAdministratorRole,
    null,
  );
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="profileId" value={profileId} />
      <select name="role" defaultValue={currentRole} className="field-input !min-h-9 !w-auto !py-1.5 !text-[12px]">
        {roles.map((role) => (
          <option key={role.value} value={role.value}>
            {role.label}
          </option>
        ))}
      </select>
      <button type="submit" className="btn btn-outline btn-sm" disabled={pending}>
        {pending ? "Saving…" : "Update role"}
      </button>
      {state && !state.ok && state.message && (
        <p className="w-full text-[11px] text-rose-700">{state.message}</p>
      )}
      {state?.ok && <p className="w-full text-[11px] text-emerald-700">{state.message}</p>}
    </form>
  );
}

export function RemoveAdminForm({ profileId }: { profileId: string }) {
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState<AdminState | null, FormData>(removeAdministrator, null);
  if (state?.ok) return <p className="text-[11px] text-emerald-700">{state.message}</p>;
  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className="text-[11.5px] font-semibold text-rose-700 hover:underline">
        Remove access
      </button>
    );
  }
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="profileId" value={profileId} />
      <span className="text-[11px] text-stone">Revert to member?</span>
      <button type="submit" className="text-[11.5px] font-semibold text-rose-700" disabled={pending}>
        {pending ? "Removing…" : "Confirm"}
      </button>
      <button type="button" onClick={() => setConfirming(false)} className="text-[11.5px] text-stone">
        Cancel
      </button>
      {state && !state.ok && state.message && <p className="w-full text-[11px] text-rose-700">{state.message}</p>}
    </form>
  );
}

export function ResetPasswordForm({ profileId }: { profileId: string }) {
  const [state, action, pending] = useActionState<AdminState | null, FormData>(
    resetAdministratorPassword,
    null,
  );
  return (
    <form action={action} className="inline">
      <input type="hidden" name="profileId" value={profileId} />
      <button type="submit" className="text-[11.5px] font-medium text-stone hover:text-ink" disabled={pending}>
        {pending ? "Resetting…" : "Reset password"}
      </button>
      {state?.ok && state.secret && (
        <span className="ml-2 rounded bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-emerald-800">
          {state.secret}
        </span>
      )}
    </form>
  );
}

export function MemberStatusForm({ profileId, status }: { profileId: string; status: string }) {
  const [state, action, pending] = useActionState<AdminState | null, FormData>(setMemberStatus, null);
  const next = status === "active" ? "suspended" : "active";
  return (
    <form action={action} className="inline">
      <input type="hidden" name="profileId" value={profileId} />
      <input type="hidden" name="status" value={next} />
      <button
        type="submit"
        disabled={pending}
        className={`text-[11.5px] font-semibold ${next === "suspended" ? "text-rose-700" : "text-emerald-700"} hover:underline`}
      >
        {pending ? "…" : next === "suspended" ? "Suspend" : "Reactivate"}
      </button>
      {state && !state.ok && state.message && (
        <span className="ml-1 text-[10.5px] text-rose-700">{state.message}</span>
      )}
    </form>
  );
}

export function SaveSettingsForm({
  current,
}: {
  current: {
    timezone: string;
    participationPoints: number;
    perfectBonus: number;
    firstAttemptPassBonus: number;
    minimumPoints: number;
    publicByDefault: boolean;
    registrationsOpen: boolean;
  };
}) {
  const [state, action, pending] = useActionState<AdminState | null, FormData>(saveSettings, null);

  return (
    <form action={action} className="space-y-5">
      {state?.ok && <Notice tone="success">{state.message}</Notice>}
      {state && !state.ok && state.message && <Notice tone="error">{state.message}</Notice>}

      <div>
        <label htmlFor="timezone" className="field-label">
          Reporting timezone
        </label>
        <select id="timezone" name="timezone" defaultValue={current.timezone} className="field-input">
          <option value="Africa/Accra">Africa/Accra (GMT — default)</option>
          <option value="Africa/Lagos">Africa/Lagos (WAT)</option>
          <option value="Africa/Abidjan">Africa/Abidjan (GMT)</option>
          <option value="Africa/Johannesburg">Africa/Johannesburg (SAST)</option>
          <option value="Europe/London">Europe/London</option>
          <option value="America/New_York">America/New_York</option>
        </select>
        <p className="mt-1 text-[11px] text-stone">
          Monthly periods, certificates and announcement dates use this timezone. Changing it does not
          rewrite periods that have already been approved.
        </p>
      </div>

      <fieldset className="rounded-lg border border-line p-4">
        <legend className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-stone/70">
          Recognition scoring
        </legend>
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <Field
            label="Participation points per attempt"
            name="participationPoints"
            type="number"
            min={0}
            max={1000}
            defaultValue={current.participationPoints}
          />
          <Field
            label="Perfect score bonus"
            name="perfectBonus"
            type="number"
            min={0}
            max={1000}
            defaultValue={current.perfectBonus}
          />
          <Field
            label="First-attempt pass bonus"
            name="firstAttemptPassBonus"
            type="number"
            min={0}
            max={1000}
            defaultValue={current.firstAttemptPassBonus}
          />
          <Field
            label="Minimum points to appear"
            name="minimumPoints"
            type="number"
            min={0}
            max={1000}
            defaultValue={current.minimumPoints}
            hint="Members below this total are not ranked."
          />
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-stone">
          Every attempt also contributes the member&apos;s best percentage for that quiz. The leaderboard
          ranks participation in learning — it is never a measure of spiritual worth.
        </p>
      </fieldset>

      <fieldset className="space-y-3 rounded-lg border border-line p-4">
        <legend className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-stone/70">
          Privacy &amp; access
        </legend>
        <Check
          name="publicByDefault"
          label="Show the monthly leaderboard on the public website"
          defaultChecked={current.publicByDefault}
          hint="Only members who consent to public display are ever named."
        />
        <Check
          name="registrationsOpen"
          label="Allow new member registrations"
          defaultChecked={current.registrationsOpen}
        />
      </fieldset>

      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? "Saving…" : "Save settings"}
      </button>
    </form>
  );
}
