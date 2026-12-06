"use client";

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
      footnote="Prayer requests are stored securely and are never shown publicly. The pastoral team is bound by confidentiality."
    >
      {(state) => (
        <>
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
            <legend className="field-label">Who may read this?</legend>
            <div className="space-y-2">
              {[
                {
                  value: "pastoral_team",
                  label: "The pastoral team only",
                  hint: "Recommended. A pastor or authorised pastoral worker will read and pray.",
                },
                {
                  value: "private",
                  label: "Keep it especially private",
                  hint: "Read by the Head Pastor only. Other pastors and administrators cannot open it, and every read is recorded.",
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
            label="I would be willing for this testimony to be shared (with my name hidden) if it is answered"
            hint="Optional. Even with consent, nothing is published without a pastor's review and your final confirmation."
          />
        </>
      )}
    </FormShell>
  );
}
