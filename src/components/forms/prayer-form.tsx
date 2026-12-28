"use client";

import { Notice } from "@/components/ui";
import { CHURCH } from "@/lib/church";
import { FormShell, Field, Check } from "./form-shell";
import { submitPrayerRequest } from "@/lib/actions/public";

export function PrayerForm({
  signedIn,
  defaultName,
}: {
  signedIn: boolean;
  defaultName: string;
}) {
  return (
    <FormShell
      action={submitPrayerRequest}
      submitLabel="Send to the pastoral team"
    >
      {(state) => (
        <>
          <Notice tone="info" title="For sensitive matters, please call">
            Ask to speak to the pastoral team on{" "}
            <a href={`tel:${CHURCH.contact.phoneDial}`} className="link-underline">{CHURCH.contact.phone}</a>
            {" "}rather than sharing sensitive details online.
          </Notice>
          {!signedIn && (
            <Field
              label="Your name"
              name="name"
              required
              autoComplete="name"
              placeholder="You may use a first name only"
            />
          )}
          {signedIn && (
            <p className="rounded-xl border border-rule bg-subtle px-3.5 py-2.5 text-[12.5px] text-muted">
              Submitting as <span className="font-semibold text-fg">{defaultName}</span> — signed
              in members can review their requests in the portal.
            </p>
          )}

          <Field
            label="What would you like prayer for?"
            name="body"
            type="textarea"
            required
            rows={6}
            placeholder="Share as much or as little as you wish."
            error={state.fieldErrors?.body}
          />

          <fieldset>
            <legend className="field-label">Who is this request for?</legend>
            <div className="space-y-2">
              {[
                {
                  value: "pastoral_team",
                  label: "Pastoral team",
                  hint: "Available to authorised pastoral staff in the website’s staff area.",
                },
                {
                  value: "private",
                  label: "Keep it especially private",
                  hint: "In the staff area, only the protected Head Pastor account can open it. Staff-area reads are recorded.",
                },
              ].map((option, index) => (
                <label
                  key={option.value}
                  className="flex cursor-pointer items-start gap-3 rounded-xl border border-rule bg-surface p-3.5 transition-colors hover:border-gold/50"
                >
                  <input
                    type="radio"
                    name="visibility"
                    value={option.value}
                    defaultChecked={index === 0}
                    className="mt-0.5 accent-[var(--t-accent)]"
                  />
                  <span>
                    <span className="block text-[13px] font-semibold text-fg">{option.label}</span>
                    <span className="mt-0.5 block text-[11.5px] leading-relaxed text-muted">
                      {option.hint}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <Check
            name="consentPublish"
            label="I’m open to discussing a separate anonymous testimony if my prayer is answered"
            hint="Optional. This does not publish your prayer request or give permission to publish a testimony."
          />
        </>
      )}
    </FormShell>
  );
}
