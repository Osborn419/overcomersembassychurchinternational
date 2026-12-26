"use client";

import { FormShell, Field, Check } from "@/components/forms/form-shell";
import { submitTestimony } from "@/lib/actions/testimony";

export function TestimonyForm() {
  return (
    <FormShell
      action={submitTestimony}
      submitLabel="Send to the pastoral team"
      pendingLabel="Sending…"
      resetOnSuccess
      footnote="Your testimony is read by the pastoral team first. Nothing appears on this page without your consent and their approval."
    >
      {(state) => (
        <>
          <Field label="Name to use" name="authorName" required maxLength={80} error={state.fieldErrors?.authorName} />
          <Field label="Email" name="email" type="email" hint="Only so the pastoral team can reply, if you ask them to." />
          <Field label="Your testimony" name="body" type="textarea" rows={6} required maxLength={4000} error={state.fieldErrors?.body} />
          <Check
            name="consentPublic"
            label="I agree that, if the pastoral team approves, my testimony may be shared publicly with my name."
            hint="Leave unticked to send it privately to the pastoral team only."
            error={state.fieldErrors?.consentPublic}
          />
          <Check name="consentContact" label="The pastoral team may contact me about this testimony." />
          <div className="hidden" aria-hidden>
            <label>
              Website
              <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
        </>
      )}
    </FormShell>
  );
}
