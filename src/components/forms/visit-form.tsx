"use client";

import { FormShell, Field, Check } from "./form-shell";
import { submitVisitRequest } from "@/lib/actions/public";

export function VisitForm({ branches }: { branches: { value: string; label: string }[] }) {
  return (
    <FormShell action={submitVisitRequest} submitLabel="Let us know I'm coming" pendingLabel="Sending…">
      {(state) => (
        <>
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
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Expected date" name="visitDate" type="date" />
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
            label="Anything we should know?"
            name="notes"
            type="textarea"
            rows={3}
            placeholder="Children with you, accessibility needs, or a prayer request for the team."
          />

          <Check
            name="needsPrayer"
            label="I would like someone to pray with me"
            hint="A member of the pastoral team will reach out privately."
          />
        </>
      )}
    </FormShell>
  );
}
