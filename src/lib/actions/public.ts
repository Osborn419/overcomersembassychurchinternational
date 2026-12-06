"use server";

/**
 * Public form actions: visitor planning, contact messages, prayer requests,
 * event registration and profile preferences.
 *
 * Privacy: prayer requests are never exposed publicly. The visibility field
 * controls who inside the church can read them, and publishing requires an
 * explicit, separate consent flag plus pastoral approval.
 */
import { q, queryOne } from "@/lib/db";
import { ensureMigrated } from "@/lib/db/migrate";
import { getActor } from "@/lib/auth/session";
import { requestContext } from "@/lib/auth/session";
import { rateLimit } from "@/lib/ratelimit";
import { recordActivity } from "@/lib/audit";
import { actionErrorMessage } from "@/lib/auth/guards";

export interface FormState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
  reference?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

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

    const fullName = String(formData.get("fullName") ?? "").trim();
    const email = String(formData.get("email") ?? "").trim() || null;
    const phone = String(formData.get("phone") ?? "").trim() || null;
    const visitDate = String(formData.get("visitDate") ?? "").trim() || null;
    const partySize = Number(formData.get("partySize") ?? 1) || 1;
    const needsPrayer = formData.get("needsPrayer") === "on";
    const notes = String(formData.get("notes") ?? "").trim() || null;
    const branchId = String(formData.get("branchId") ?? "").trim() || null;

    const fieldErrors: Record<string, string> = {};
    if (fullName.length < 2) fieldErrors.fullName = "Please tell us your name.";
    if (!email && !phone) fieldErrors.contact = "Please give us an email address or a phone number.";
    if (email && !EMAIL_PATTERN.test(email)) fieldErrors.email = "That email address does not look right.";
    if (partySize < 1 || partySize > 50) fieldErrors.partySize = "Please enter between 1 and 50 people.";
    if (Object.keys(fieldErrors).length > 0) {
      return { ok: false, message: "Please check the highlighted fields.", fieldErrors };
    }

    const rows = await q<{ id: string }>(
      `INSERT INTO visit_requests
         (full_name, email, phone, branch_id, visit_date, party_size, needs_prayer, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [fullName, email, phone, branchId, visitDate, partySize, needsPrayer, notes],
    );

    await recordActivity(null, {
      action: "visit.request",
      entityType: "visit_request",
      entityId: rows[0]?.id,
      summary: `New visit request from ${fullName}`,
    });

    return {
      ok: true,
      message:
        "Thank you — your visit is noted. A member of our welcome team will reach out before you come.",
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
    const fullName = String(formData.get("fullName") ?? "").trim();
    const email = String(formData.get("email") ?? "").trim();
    const phone = String(formData.get("phone") ?? "").trim() || null;
    const subject = String(formData.get("subject") ?? "").trim() || "General enquiry";
    const message = String(formData.get("message") ?? "").trim();

    const fieldErrors: Record<string, string> = {};
    if (fullName.length < 2) fieldErrors.fullName = "Please enter your name.";
    if (!EMAIL_PATTERN.test(email)) fieldErrors.email = "Please enter a valid email address.";
    if (message.length < 10) fieldErrors.message = "Please tell us a little more (at least 10 characters).";
    if (Object.keys(fieldErrors).length > 0) {
      return { ok: false, message: "Please check the highlighted fields.", fieldErrors };
    }

    const rows = await q<{ id: string }>(
      `INSERT INTO contact_messages (full_name, email, phone, subject, message)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [fullName, email, phone, subject, message],
    );

    return {
      ok: true,
      message: "Message received. The church office will respond as soon as possible.",
      reference: rows[0]?.id?.slice(0, 8).toUpperCase(),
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
