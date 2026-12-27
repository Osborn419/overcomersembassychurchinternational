/**
 * Bot traps for the public contact form.
 *
 * Two traps, no third-party service, no cost and no data collected from the
 * visitor:
 *
 *   • a **honeypot** — a field that a person never sees, never focuses and never
 *     types into, but that a form-filling bot completes because it looks like any
 *     other field;
 *   • a **time-trap** — the form is rendered with the server's clock, and a
 *     submission that arrives faster than a human can fill six fields is
 *     discarded.
 *
 * Both traps are silent on purpose. A trapped submission gets exactly the answer
 * a saved message gets, and nothing is written, so a bot learns nothing about
 * which check caught it and cannot tune around it.
 *
 * Ordering matters and is enforced in `submitContactMessage`: the per-IP throttle
 * runs *before* these traps, so an automated submission still spends the sender's
 * allowance. The traps add a filter; they never replace the rate limit.
 *
 * Why the trap is checked on the server: a browser-side check is a hint, not a
 * control. The hidden fields are input, and every input is validated where the
 * decision is made.
 */

/** Looks like a field a small business site might have; people never see it. */
export const HONEYPOT_FIELD = "website";

/** The server's render time, carried through the form so the server can time it. */
export const STARTED_AT_FIELD = "formStartedAt";

/**
 * One second.
 *
 * Scripted posts arrive in tens of milliseconds; a person typing a name, an email
 * and a message does not finish in under a second. The window was two seconds in
 * the first cut and a real browser test submitted a genuine message inside it —
 * which is the failure this number exists to prevent. A false positive silently
 * loses a visitor's enquiry, so the trap is set as close to the machine/human
 * boundary as it can be while still catching the naive bots it is for.
 */
export const MIN_FILL_MILLISECONDS = 1_000;

export type TrapReason = "honeypot" | "missing-timestamp" | "impossible-timestamp" | "too-fast";

export type TrapVerdict = { automated: false } | { automated: true; reason: TrapReason };

/**
 * Decide whether a submission looks automated.
 *
 * A missing or unparseable timestamp is treated as automated: the field is
 * rendered by the server on every request (`/contact` is `force-dynamic`), so a
 * genuine browser — with or without JavaScript — always sends one back.
 */
export function inspectSubmission(input: {
  honeypot?: unknown;
  startedAt?: unknown;
  /** Injectable clock, so the check is testable without sleeping. */
  now?: number;
}): TrapVerdict {
  const honeypot = typeof input.honeypot === "string" ? input.honeypot.trim() : "";
  if (honeypot.length > 0) return { automated: true, reason: "honeypot" };

  /* FormData always hands back a string; a caller that parsed one may pass a number. */
  const raw =
    typeof input.startedAt === "number"
      ? input.startedAt
      : typeof input.startedAt === "string"
        ? input.startedAt.trim()
        : "";
  const startedAt = raw === "" ? Number.NaN : Number(raw);
  if (!Number.isFinite(startedAt) || startedAt <= 0) {
    return { automated: true, reason: "missing-timestamp" };
  }

  const elapsed = (input.now ?? Date.now()) - startedAt;
  /* A timestamp from the future was not minted by this server. */
  if (elapsed < 0) return { automated: true, reason: "impossible-timestamp" };
  if (elapsed < MIN_FILL_MILLISECONDS) return { automated: true, reason: "too-fast" };

  return { automated: false };
}
