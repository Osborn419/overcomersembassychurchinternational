"use client";

import { FormShell, Field } from "./form-shell";
import { submitContactMessage } from "@/lib/actions/public";
import { HONEYPOT_FIELD, STARTED_AT_FIELD } from "@/lib/messages/spam";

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

/**
 * `startedAt` is the server's clock at render time (`/contact` is
 * `force-dynamic`, so it is fresh on every request). It travels back with the
 * submission so the server can measure how long the form was on screen; see
 * `src/lib/messages/spam.ts`. It is passed in rather than read from
 * `Date.now()` here so the form also works for a visitor without JavaScript —
 * the value is already in the HTML.
 */
export function ContactForm({ startedAt }: { startedAt: number }) {
  return (
    <FormShell action={submitContactMessage} submitLabel="Send message">
      {(state) => (
        <>
          {/*
           * Honeypot. Registered as an ordinary text field so a form-filling bot
           * completes it, but hidden from sight, from the tab order and from
           * assistive technology, so no person can reach it — a filled field can
           * therefore only have come from a machine. Password managers are told
           * to leave it alone. Nothing here is ever shown to a visitor.
           */}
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

          {/* Render time, checked on the server. Not a secret — the trap needs no secret. */}
          <input type="hidden" name={STARTED_AT_FIELD} value={startedAt} />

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
