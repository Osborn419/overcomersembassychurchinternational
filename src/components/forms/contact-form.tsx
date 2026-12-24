"use client";

import { FormShell, Field } from "./form-shell";
import { submitContactMessage } from "@/lib/actions/public";

/**
 * Categories, not free-text subjects: every category has a defined route inside
 * the church, so a message cannot be saved into a category nothing watches.
 * Pastoral care is deliberately absent — that belongs to the private prayer
 * form, not to the general inbox.
 */
const CATEGORIES = [
  { value: "general", label: "General enquiry" },
  { value: "first_time_visitor", label: "First-time visitor" },
  { value: "service_info", label: "Service information" },
  { value: "programme_event", label: "Programme or event" },
  { value: "giving", label: "Giving" },
  { value: "other", label: "Something else" },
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
            <Field label="Phone (optional)" name="phone" type="tel" autoComplete="tel" />
            <Field
              label="What is it about?"
              name="category"
              type="select"
              options={CATEGORIES}
              error={state.fieldErrors?.category}
            />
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
