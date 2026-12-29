"use server";

/**
 * Public form actions: visitor planning, contact messages, prayer requests,
 * event registration and profile preferences.
 *
 * Prayer visibility controls the application's staff view. The optional
 * testimony preference does not publish the request.
 */
import { q, queryOne } from "@/lib/db";
import { ensureMigrated } from "@/lib/db/migrate";
import { getActor } from "@/lib/auth/session";
import { requestContext } from "@/lib/auth/session";
import { rateLimit } from "@/lib/ratelimit";
import { recordActivity } from "@/lib/audit";
import { actionErrorMessage } from "@/lib/auth/guards";
import { appStore } from "@/lib/messages/app-store";
import { bestEffort } from "@/lib/messages/resilience";
import { configuredEmailTransport } from "@/lib/messages/email";
import { createContactMessage, deliverDue, notifyMessageHandlers, recordWriteFailure } from "@/lib/messages/store";
import { MESSAGE_CATEGORIES, isMessageCategory, newReference } from "@/lib/messages/types";
import { HONEYPOT_FIELD, STARTED_AT_FIELD, inspectSubmission } from "@/lib/messages/spam";
import {
  validateVisitRequestInput,
  type VisitRequestInput,
} from "@/lib/ops/visit-requests";
import { isContactPreference } from "@/lib/ops/visitors-shared";
import { WEEKLY_SERVICES } from "@/lib/church";

export interface FormState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
  reference?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

/**
 * The one reply a saved contact message gets.
 *
 * A trapped (bot) submission is given this exact text and a reference that was
 * never stored, so the two cases are indistinguishable from outside: a bot cannot
 * tell whether it was blocked, and a visitor is never told anything untrue about
 * a message that was saved. Keeping it in one constant is what guarantees that
 * the two paths cannot drift apart.
 */
const CONTACT_SAVED_MESSAGE =
  "Your message has been saved and given the reference below. Nobody has read it yet — " +
  "the church office picks messages up from its inbox and replies to the email address you " +
  "gave. Please keep the reference in case you need to follow up.";

async function throttle(scope: string, limit: number, windowSeconds: number): Promise<boolean> {
  const { ipHash } = await requestContext();
  return rateLimit(`${scope}:${ipHash ?? "unknown"}`, limit, windowSeconds).allowed;
}

export async function submitVisitRequest(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  try {
    await ensureMigrated();
    if (!(await throttle("visit", 4, 60 * 60))) {
      return { ok: false, message: "You have sent several requests already. Please try again later." };
    }

    // Match the public contact form: rate-limit first, then silently discard bots.
    const trap = inspectSubmission({
      honeypot: formData.get(HONEYPOT_FIELD),
      startedAt: formData.get(STARTED_AT_FIELD),
    });
    if (trap.automated) {
      console.warn(`[visit] discarded an automated submission (${trap.reason})`);
      return { ok: true, message: "Thank you — your visit request has been received.", reference: newReference() };
    }

    const rawPreference = String(formData.get("contactPreference") ?? "either").trim() || "either";
    const input: VisitRequestInput = {
      fullName: String(formData.get("fullName") ?? "").trim(),
      email: String(formData.get("email") ?? "").trim() || null,
      phone: String(formData.get("phone") ?? "").trim() || null,
      branchId: String(formData.get("branchId") ?? "").trim() || null,
      serviceLabel: String(formData.get("serviceLabel") ?? "").trim() || null,
      visitDate: String(formData.get("visitDate") ?? "").trim() || null,
      partySize: Number(String(formData.get("partySize") ?? "1").trim() || "1"),
      needsPrayer: formData.get("needsPrayer") === "on",
      notes: String(formData.get("notes") ?? "").trim() || null,
      consentFollowUp: formData.get("consentFollowUp") === "on",
      contactPreference: rawPreference,
    };

    const fieldErrors = validateVisitRequestInput(input);
    if (input.serviceLabel && !WEEKLY_SERVICES.some((service) => service.name === input.serviceLabel)) {
      const approved = await queryOne<{ id: string }>(
        `SELECT id FROM service_times
          WHERE label = $1 AND is_published = true AND content_status = 'verified'
          LIMIT 1`,
        [input.serviceLabel],
      );
      if (!approved) fieldErrors.serviceLabel = "Choose a published church gathering.";
    }
    if (Object.keys(fieldErrors).length > 0) {
      return { ok: false, message: "Please check the highlighted fields.", fieldErrors };
    }

    const consent = input.consentFollowUp === true;
    const contactPreference = consent && isContactPreference(rawPreference) ? rawPreference : "none";
    const rows = await q<{ id: string }>(
      `INSERT INTO visit_requests
         (full_name, email, phone, branch_id, service_label, visit_date, party_size,
          needs_prayer, notes, consent_follow_up, contact_preference)
       VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        input.fullName.trim(),
        input.email?.trim() || null,
        input.phone?.trim() || null,
        input.branchId || null,
        input.serviceLabel?.trim() || null,
        input.visitDate || null,
        input.partySize ?? 1,
        input.needsPrayer === true,
        input.notes?.trim() || null,
        consent,
        contactPreference,
      ],
    );

    await recordActivity(null, {
      action: "visit.request",
      entityType: "visit_request",
      entityId: rows[0]?.id,
      // Do not copy a visitor's name or contact details into the audit log.
      summary: "New visit request received",
    });

    return {
      ok: true,
      message: consent
        ? "Thank you — your visit request is saved. With your permission, the welcome team can use the contact details you provided."
        : "Thank you — your visit request is saved. We will not contact you about it because you did not agree to follow-up.",
      reference: rows[0]?.id?.slice(0, 8).toUpperCase(),
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function submitContactMessage(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  try {
    await ensureMigrated();
    if (!(await throttle("contact", 4, 60 * 60))) {
      return { ok: false, message: "You have sent several messages already. Please try again later." };
    }

    /*
     * Bot traps, after the throttle so an automated submission still spends the
     * sender's hourly allowance — the rate limit is a control here, not a
     * courtesy. A trapped submission is answered exactly like a saved one and
     * written nowhere: no row, no notification, no audit entry, no mark on the
     * visitor's record. The log line carries the reason and nothing else.
     */
    const trap = inspectSubmission({
      honeypot: formData.get(HONEYPOT_FIELD),
      startedAt: formData.get(STARTED_AT_FIELD),
    });
    if (trap.automated) {
      console.warn(`[contact] discarded an automated submission (${trap.reason})`);
      return { ok: true, message: CONTACT_SAVED_MESSAGE, reference: newReference() };
    }

    const fullName = String(formData.get("fullName") ?? "").trim();
    const email = String(formData.get("email") ?? "").trim();
    const phone = String(formData.get("phone") ?? "").trim() || null;
    const rawCategory = String(formData.get("category") ?? "general").trim();
    const message = String(formData.get("message") ?? "").trim();

    const fieldErrors: Record<string, string> = {};
    if (fullName.length < 2) fieldErrors.fullName = "Please enter your name.";
    if (!EMAIL_PATTERN.test(email)) fieldErrors.email = "Please enter a valid email address.";
    if (message.length < 10) fieldErrors.message = "Please tell us a little more (at least 10 characters).";
    if (message.length > 5000) fieldErrors.message = "Please keep your message under 5,000 characters.";
    if (!isMessageCategory(rawCategory)) fieldErrors.category = "Please choose what your message is about.";
    if (Object.keys(fieldErrors).length > 0) {
      return { ok: false, message: "Please check the highlighted fields.", fieldErrors };
    }

    const category = isMessageCategory(rawCategory) ? rawCategory : "general";
    const subject =
      MESSAGE_CATEGORIES.find((entry) => entry.key === category)?.label ?? "General enquiry";

    /*
     * Save first, then queue. `createContactMessage` writes the message and its
     * notification row in that order, so a mail problem can never cost the
     * church a message — the failure this phase exists to remove.
     */
    const saved = await createContactMessage(appStore, {
      fullName,
      email,
      phone,
      subject,
      message,
      category,
    });

    /*
     * Attempt delivery. With no provider configured (decision X15 is open) this
     * is a deliberate no-op that leaves the queued notification pending; it is
     * wrapped so nothing about email can turn a saved message into an error.
     */
    try {
      await deliverDue(appStore, { transport: configuredEmailTransport() });
    } catch {
      /* The message is saved. Delivery can be retried from the inbox. */
    }

    /*
     * Secondary. The message is saved; if the audit log is unavailable the
     * visitor must still be told the truth — that their message was accepted.
     * The failure is written down for the office instead of being swallowed.
     */
    const activityLogged = await bestEffort(() =>
      recordActivity(null, {
        action: "message.received",
        entityType: "contact_message",
        entityId: saved.id,
        // Reference only: the log must never hold the message or the sender's details.
        summary: `Contact message ${saved.reference} saved`,
      }),
    );
    if (!activityLogged) {
      await recordWriteFailure(appStore, {
        messageId: saved.id,
        reference: saved.reference,
        kind: "activity",
        error: new Error("activity log insert rejected"),
      });
    }

    /*
     * Consume the count the store returns. The visitor is never told any of
     * this — their message is saved, which is what the confirmation says — but
     * the administrator inbox shows the record, and one safe line reaches the
     * server log. The line carries the reference (a handle the visitor already
     * holds) and the failing writes by name; never the message, the name, the
     * email address or the phone number.
     */
    const kinds = [...saved.failureKinds, ...(activityLogged ? [] : ["activity" as const])];
    if (kinds.length > 0) {
      console.error(
        `[contact] message ${saved.reference} was saved but ${kinds.join(", ")} could not be recorded; ` +
          "the visitor was told it was saved.",
      );
    }

    // In-app alerts are secondary to the saved message and never expose its contents.
    const adminAlertRecorded = await bestEffort(() =>
      notifyMessageHandlers(appStore, { id: saved.id, reference: saved.reference }),
    );
    if (!adminAlertRecorded) {
      console.error(
        `[contact] message ${saved.reference} was saved but administrator in-app alerts could not be recorded; ` +
          "the message remains available in the contact inbox.",
      );
    }
    return {
      ok: true,
      /*
       * Honest wording: saved, not delivered, and not yet read. The reference is
       * what the office will ask for. Shared with the trapped (bot) path above so
       * the two responses are identical by construction.
       */
      message: CONTACT_SAVED_MESSAGE,
      reference: saved.reference,
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function submitPrayerRequest(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  try {
    await ensureMigrated();
    if (!(await throttle("prayer", 6, 60 * 60))) {
      return { ok: false, message: "You have sent several requests already. Please try again later." };
    }

    const actor = await getActor();
    const requesterLabel = actor?.fullName ?? (String(formData.get("name") ?? "").trim() || null);
    const body = String(formData.get("body") ?? "").trim();
    const visibility = String(formData.get("visibility") ?? "pastoral_team");
    const consentPublish = formData.get("consentPublish") === "on";

    const allowedVisibility = ["pastoral_team", "private"];
    if (!allowedVisibility.includes(visibility)) {
      return { ok: false, message: "Please choose who may read your request." };
    }
    if (body.length < 8) {
      return { ok: false, message: "Please share a little more so we can pray specifically." };
    }

    await q(
      `INSERT INTO prayer_requests (profile_id, requester_label, body, visibility, consent_publish)
       VALUES ($1, $2, $3, $4, $5)`,
      [actor?.id ?? null, requesterLabel, body, visibility, consentPublish],
    );

    return {
      ok: true,
      message:
        visibility === "private"
          ? "Your request has been received in confidence and will be read by the Head Pastor only. It is never shown publicly."
          : "Your request has been received in confidence. The pastoral team will pray with you. This request is never shown publicly.",
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function updateProfilePreferences(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  try {
    const actor = await getActor();
    if (!actor) return { ok: false, message: "Please sign in again." };

    const displayName = String(formData.get("displayName") ?? "").trim() || null;
    const leaderboardConsent = formData.get("leaderboardConsent") === "on";
    const phone = String(formData.get("phone") ?? "").trim() || null;
    const city = String(formData.get("city") ?? "").trim() || null;

    if (displayName && displayName.length > 40) {
      return { ok: false, fieldErrors: { displayName: "Keep your display name under 40 characters." } };
    }

    await q(
      `UPDATE profiles
          SET display_name = $2, leaderboard_consent = $3, phone = $4, city = $5, updated_at = now()
        WHERE id = $1`,
      [actor.id, displayName, leaderboardConsent, phone, city],
    );

    await recordActivity(actor, {
      action: "profile.preferences_update",
      entityType: "profile",
      entityId: actor.id,
      summary: `Leaderboard visibility ${leaderboardConsent ? "enabled" : "disabled"}`,
    });

    return { ok: true, message: "Your preferences have been saved." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function registerForEvent(
  _prev: FormState | null,
  formData: FormData,
): Promise<FormState> {
  try {
    const actor = await getActor();
    if (!actor) return { ok: false, message: "Please sign in to register for an event." };
    const eventId = String(formData.get("eventId") ?? "");
    const guests = Math.max(0, Math.min(20, Number(formData.get("guests") ?? 0) || 0));
    const notes = String(formData.get("notes") ?? "").trim() || null;

    const event = await queryOne<{ id: string; capacity: number | null; title: string }>(
      "SELECT id, capacity, title FROM events WHERE id = $1 AND is_published = true",
      [eventId],
    );
    if (!event) return { ok: false, message: "That event is not open for registration." };

    if (event.capacity != null) {
      const count = await queryOne<{ total: number }>(
        "SELECT COALESCE(SUM(1 + guests), 0)::int AS total FROM event_registrations WHERE event_id = $1 AND status = 'confirmed'",
        [event.id],
      );
      if ((count?.total ?? 0) + 1 + guests > event.capacity) {
        return { ok: false, message: "This event has reached capacity. Please contact the events desk." };
      }
    }

    await q(
      `INSERT INTO event_registrations (event_id, profile_id, guests, notes)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (event_id, profile_id) DO UPDATE
         SET guests = EXCLUDED.guests, notes = EXCLUDED.notes`,
      [event.id, actor.id, guests, notes],
    );

    await q(
      `INSERT INTO notifications (profile_id, kind, title, body, href)
       VALUES ($1, 'event', $2, $3, '/portal/events')`,
      [
        actor.id,
        `Registered: ${event.title}`,
        `You are registered${guests > 0 ? ` with ${guests} guest${guests === 1 ? "" : "s"}` : ""}. We look forward to seeing you.`,
      ],
    );

    return { ok: true, message: `You are registered for ${event.title}.` };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}
