"use client";

import { FormShell, Field } from "./form-shell";
import { submitContactMessage } from "@/lib/actions/public";

const SUBJECTS = [
  { value: "General enquiry", label: "General enquiry" },
  { value: "Visiting the church", label: "Visiting the church" },
  { value: "Pastoral care", label: "Pastoral care" },
  { value: "Joining a ministry", label: "Joining a ministry" },
  { value: "Teaching Academy", label: "Teaching Academy" },
  { value: "Media", label: "Media enquiry" },
  { value: "Other", label: "Something else" },
];

export function ContactForm() {
  return (
    <FormShell action={submitContactMessage} submitLabel="Send message">
      {(state) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Your name"
              name="fullName"
              required
              autoComplete="name"
              error={state.fieldErrors?.fullName}
            />
            <Field
              label="Email address"
              name="email"
              type="email"
              required
              autoComplete="email"
              error={state.fieldErrors?.email}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone" name="phone" type="tel" autoComplete="tel" />
            <Field label="Subject" name="subject" type="select" options={SUBJECTS} />
          </div>
          <Field
            label="Message"
            name="message"
            type="textarea"
            required
            rows={6}
            placeholder="How can we help?"
            error={state.fieldErrors?.message}
          />
        </>
      )}
    </FormShell>
  );
}
