/**
 * Email transport for contact-message notifications.
 *
 * **Nothing is sent today, on purpose.** Decision X15 (email provider and
 * sending domain) is still open, so no provider is configured, no credential
 * exists and no mail leaves the platform. The delivery pipeline in `store.ts`
 * is complete and tested against this interface, which means the day the church
 * approves a provider and a sending domain, exactly one function changes:
 * `configuredEmailTransport()`.
 *
 * Rules encoded here rather than left to prose:
 *   • the provider is chosen by the server, never by a request parameter;
 *   • credentials live in environment variables and are never returned to a
 *     browser or written to a log;
 *   • an unconfigured transport is a *state*, not an error — queued
 *     notifications stay `pending` and are never marked failed for it.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  /** So a reply goes to the visitor, not to the church's own address. */
  replyTo?: string;
  /** OECI reference, echoed in the body so a reply can be matched up. */
  reference: string;
  /**
   * Stable per notification. A provider that supports idempotency keys uses this
   * to collapse a duplicate caused by a crash between "accepted" and "recorded";
   * a provider that does not will send twice. See `deliverDue()` for the exact
   * semantics — exactly-once delivery is not promised.
   */
  idempotencyKey?: string;
}

export interface EmailTransport {
  /** A stable name for records; never include credentials. */
  readonly name: string;
  send(message: EmailMessage): Promise<{ providerMessageId?: string }>;
}

export interface EmailProviderStatus {
  configured: boolean;
  /** Safe to show to an administrator: no secrets, just what is missing. */
  summary: string;
  /** The decision that has to be taken before anything can be sent. */
  blockedBy: string;
}

/**
 * The one place a real provider would be wired in.
 *
 * Intentionally returns `null`: no provider has been approved, no domain has
 * been verified and no credential has been issued. Returning a "fake" transport
 * here would let the platform claim deliveries that never happened, which is the
 * defect this phase exists to remove.
 */
export function configuredEmailTransport(): EmailTransport | null {
  return null;
}

export function emailProviderStatus(): EmailProviderStatus {
  const transport = configuredEmailTransport();
  if (transport) {
    return {
      configured: true,
      summary: `Sending through ${transport.name}.`,
      blockedBy: "",
    };
  }
  return {
    configured: false,
    summary:
      "Email sending is not configured. Messages are saved, shown in the administrator inbox and queued — nothing is emailed, and nothing claims to be.",
    blockedBy:
      "Decision X15 is open: the church must approve an email provider and a sending domain (SPF, DKIM and DMARC) before any message can be sent.",
  };
}

/** Why a queued notification has not been sent yet — shown verbatim in the inbox. */
export const PROVIDER_NOT_CONFIGURED =
  "Email sending is not configured yet: no provider has been chosen and no sending domain is verified (decision X15 is open).";
