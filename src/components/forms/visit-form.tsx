"use client";

import { FormShell, Field, Check } from "./form-shell";
import { submitVisitRequest } from "@/lib/actions/public";
import { CONTACT_PREFERENCES } from "@/lib/ops/visitors-shared";
import { HONEYPOT_FIELD, STARTED_AT_FIELD } from "@/lib/messages/spam";

export function VisitForm({
  branches,
  gatherings,
  startedAt,
}: {
  branches: { value: string; label: string }[];
  gatherings: { value: string; label: string }[];
  startedAt: number;
}) {
  return (
    <FormShell action={submitVisitRequest} submitLabel="Let us know I'm coming" pendingLabel="Sending…">
      {(state) => (
        <>
          <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label htmlFor={HONEYPOT_FIELD}>Website</label>
            <input
              id={HONEYPOT_FIELD}
              name={HONEYPOT_FIELD}
              type="text"
              tabIndex={-1}
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
            />
          </div>
          <input type="hidden" name={STARTED_AT_FIELD} value={startedAt} />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Your full name"
              name="fullName"
              required
              autoComplete="name"
              placeholder="e.g. Ama Mensah"
              error={state.fieldErrors?.fullName}
            />
            <Field
              label="Email address"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              error={state.fieldErrors?.email}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Phone or WhatsApp"
              name="phone"
              type="tel"
              autoComplete="tel"
              placeholder="+233 …"
              error={state.fieldErrors?.contact}
            />
            <Field
              label="Which branch?"
              name="branchId"
              type="select"
              options={[{ value: "", label: "Not sure yet" }, ...branches]}
              error={state.fieldErrors?.branchId}
            />
          </div>

          <Field
            label="Gathering you plan to attend"
            name="serviceLabel"
            type="select"
            options={[{ value: "", label: "Not sure yet" }, ...gatherings]}
            hint="Optional. Choose a published church gathering."
            error={state.fieldErrors?.serviceLabel}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Expected date" name="visitDate" type="date" error={state.fieldErrors?.visitDate} />
            <Field
              label="How many are coming?"
              name="partySize"
              type="number"
              min={1}
              max={50}
              defaultValue={1}
              required
              error={state.fieldErrors?.partySize}
            />
          </div>

          <Field
            label="How may we contact you?"
            name="contactPreference"
            type="select"
            options={CONTACT_PREFERENCES.filter((preference) => preference.value !== "none")}
            defaultValue="either"
            hint="Your choice is used only if you agree to follow-up below."
            error={state.fieldErrors?.contactPreference}
          />

          <Check
            name="consentFollowUp"
            label="I agree to be contacted about this visit."
            hint="Leave unticked if you do not want follow-up. We will not assume consent."
            error={state.fieldErrors?.consentFollowUp}
          />

          <Field
            label="Anything we should know?"
            name="notes"
            type="textarea"
            rows={3}
            placeholder="Children with you, accessibility needs, or a prayer request for the team."
          />

          <Check
            name="needsPrayer"
            label="I would like someone to pray with me"
            hint="With follow-up consent, the pastoral team can contact you privately."
          />
        </>
      )}
    </FormShell>
  );
}
