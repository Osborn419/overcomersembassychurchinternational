"use server";

/**
 * Server actions for the church-operations workstreams: attendance, the visitor
 * register, the Live section, the FAQ, testimonies and the giving ledger.
 *
 * Every action re-checks its permission on the server. The pages that render the
 * forms also hide them from roles that cannot use them, but that is presentation
 * only — a hand-crafted POST still meets `requirePermission` here.
 *
 * Audit entries never carry pastoral or financial detail: they name the entity and
 * the action, so the activity log can be reviewed by governance without becoming
 * a second copy of the sensitive data.
 */
import { revalidatePath } from "next/cache";
import { q, queryOne, transaction } from "@/lib/db";
import { getActor } from "@/lib/auth/session";
import { actionErrorMessage } from "@/lib/auth/guards";
import { recordActivity } from "@/lib/audit";
import { type PermissionKey, requirePermission } from "@/lib/rbac";
import {
  isAttendanceKind,
  isAttendanceStatus,
  validateSessionInput,
} from "@/lib/ops/attendance";
import {
  createFollowUp,
  createVisit,
  createVisitorRecord,
  findDuplicateVisitor,
  isFollowUpChannel,
  isFollowUpTaskStatus,
  matchingProfile,
  recordFollowUpOutcome,
  reassignFollowUp,
  validateFollowUpInput,
  validateOutcome,
  validateVisitInput,
  validateVisitorInput,
  type FollowUpChannel,
  type FollowUpTaskStatus,
} from "@/lib/ops/visitors";
import { isAllowedVideoUrl, validateStreamInput, type LiveState } from "@/lib/ops/live";
import { validateFaqInput } from "@/lib/ops/faq";
import { canPublish, type TestimonyStatus } from "@/lib/ops/testimonies";
import {
  parseAmountToPesewas,
  receiptNumber,
  validateGivingInput,
} from "@/lib/ops/finance";
import { registerVisitRequestRecord } from "@/lib/ops/visit-request-registration";

export interface OpsState {
  ok: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
}

async function guard(permission: PermissionKey) {
  const actor = await getActor();
  return requirePermission(actor, permission);
}

const text = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();
const nullable = (formData: FormData, key: string) => text(formData, key) || null;

/* ------------------------------------------------------------- attendance */

export async function createAttendanceSession(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("attendance.manage");
    const kind = text(formData, "kind");
    const title = text(formData, "title");
    const occursOn = text(formData, "occursOn");
    const notes = nullable(formData, "notes");

    const fieldErrors = validateSessionInput({ kind, title, occursOn, notes });
    if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };
    if (!isAttendanceKind(kind)) return { ok: false, message: "Unknown gathering type." };

    const existing = await queryOne<{ id: string }>(
      `SELECT id FROM attendance_sessions WHERE occurs_on = $1::date AND lower(title) = lower($2)`,
      [occursOn, title],
    );
    if (existing) return { ok: false, message: "A register already exists for that gathering and date." };

    const rows = await q<{ id: string }>(
      `INSERT INTO attendance_sessions (kind, title, occurs_on, notes, created_by)
       VALUES ($1, $2, $3::date, $4, $5) RETURNING id`,
      [kind, title, occursOn, notes, actor.id],
    );
    const id = rows[0]?.id;
    await recordActivity(actor, {
      action: "attendance.session_created",
      entityType: "attendance_session",
      entityId: id,
      summary: `Attendance register opened for ${title} on ${occursOn}`,
    });
    revalidatePath("/admin/attendance");
    revalidatePath("/admin/reports");
    return { ok: true, message: "Register opened." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function checkIn(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("attendance.manage");
    const sessionId = text(formData, "sessionId");
    const profileId = nullable(formData, "profileId");
    const guestName = nullable(formData, "guestName");
    const status = text(formData, "status") || "present";
    const note = nullable(formData, "note");

    if (!isAttendanceStatus(status)) return { ok: false, message: "Unknown attendance status." };
    const session = await queryOne<{ id: string; title: string }>(
      `SELECT id, title FROM attendance_sessions WHERE id = $1`,
      [sessionId],
    );
    if (!session) return { ok: false, message: "Register not found." };

    if (!profileId && !guestName) {
      return { ok: false, fieldErrors: { guestName: "Choose a member or enter the guest's name." } };
    }

    if (profileId) {
      const member = await queryOne<{ id: string; full_name: string; status: string }>(
        `SELECT id, full_name, status FROM profiles WHERE id = $1`,
        [profileId],
      );
      if (!member) return { ok: false, message: "Member not found." };
      if (member.status !== "active") {
        return { ok: false, message: "That account is not active, so it cannot be checked in." };
      }
      // A repeat tap updates the status instead of creating a second row; the
      // partial unique index is the real guard against duplicates.
      await q(
        `INSERT INTO attendance_records (session_id, profile_id, display_name, status, is_guest, recorded_by, note)
         VALUES ($1, $2, $3, $4, false, $5, $6)
         ON CONFLICT (session_id, profile_id) WHERE profile_id IS NOT NULL
         DO UPDATE SET status = EXCLUDED.status, note = COALESCE(EXCLUDED.note, attendance_records.note)`,
        [sessionId, profileId, member.full_name, status, actor.id, note],
      );
    } else {
      await q(
        `INSERT INTO attendance_records (session_id, display_name, status, is_guest, recorded_by, note)
         VALUES ($1, $2, $3, true, $4, $5)`,
        [sessionId, guestName, status, actor.id, note],
      );
    }

    await recordActivity(actor, {
      action: "attendance.recorded",
      entityType: "attendance_session",
      entityId: sessionId,
      summary: `Attendance marked ${status} at ${session.title}`,
    });
    revalidatePath(`/admin/attendance/${sessionId}`);
    revalidatePath("/admin/attendance");
    return { ok: true, message: "Recorded." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/**
 * A correction is a deliberate, audited act: the old status is read first and
 * written into the activity log, so "who changed this to present" is answerable.
 */
export async function correctAttendance(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("attendance.manage");
    const recordId = text(formData, "recordId");
    const status = text(formData, "status");
    const reason = text(formData, "reason");
    if (!isAttendanceStatus(status)) return { ok: false, message: "Unknown status." };
    if (reason.length < 4) return { ok: false, fieldErrors: { reason: "Say why the record is being corrected." } };

    const record = await queryOne<{ session_id: string; status: string; display_name: string }>(
      `SELECT session_id, status, display_name FROM attendance_records WHERE id = $1`,
      [recordId],
    );
    if (!record) return { ok: false, message: "Record not found." };

    await q(`UPDATE attendance_records SET status = $2, note = $3 WHERE id = $1`, [
      recordId,
      status,
      reason,
    ]);
    await recordActivity(actor, {
      action: "attendance.corrected",
      entityType: "attendance_record",
      entityId: recordId,
      summary: `${record.display_name}: ${record.status} → ${status} (${reason})`,
    });
    revalidatePath(`/admin/attendance/${record.session_id}`);
    return { ok: true, message: "Correction saved." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function removeAttendanceRecord(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("attendance.manage");
    const recordId = text(formData, "recordId");
    const record = await queryOne<{ session_id: string; display_name: string }>(
      `SELECT session_id, display_name FROM attendance_records WHERE id = $1`,
      [recordId],
    );
    if (!record) return { ok: false, message: "Record not found." };
    await q(`DELETE FROM attendance_records WHERE id = $1`, [recordId]);
    await recordActivity(actor, {
      action: "attendance.removed",
      entityType: "attendance_record",
      entityId: recordId,
      summary: `Removed ${record.display_name} from a register`,
    });
    revalidatePath(`/admin/attendance/${record.session_id}`);
    return { ok: true, message: "Removed." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/* ---------------------------------------------------------------- visitors */

export async function recordVisitor(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("visitors.manage");
    const input = {
      fullName: text(formData, "fullName"),
      phone: nullable(formData, "phone"),
      email: nullable(formData, "email"),
      firstVisitOn: text(formData, "firstVisitOn"),
      gathering: nullable(formData, "gathering"),
      invitedBy: nullable(formData, "invitedBy"),
      heardAbout: nullable(formData, "heardAbout"),
      contactPreference: text(formData, "contactPreference") || "either",
      consentFollowUp: formData.get("consentFollowUp") === "on",
    };
    const fieldErrors = validateVisitorInput(input);
    if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

    /*
     * Duplicate check before the insert, on the identifiers a church actually
     * holds: the same email, or the same phone number written differently. The
     * reply names the existing card rather than creating a second one, and says
     * nothing about it that the caller did not already supply.
     */
    const duplicate = await findDuplicateVisitor(input);
    if (duplicate) {
      return {
        ok: false,
        message: `${duplicate.fullName} is already on the register, first visit ${duplicate.firstVisitOn}. Open that card to log another visit instead of adding a duplicate.`,
      };
    }

    const saved = await createVisitorRecord({ ...input, createdBy: actor.id });
    if (!saved) return { ok: false, message: "The visitor could not be saved. Please try again." };

    /*
     * The first visit is not a row in visitor_visits — it is `first_visit_on` on
     * the register. Writing it in both places would make every guest's visit
     * count one too high, so it is written once, here.
     */
    await recordActivity(actor, {
      action: "visitor.recorded",
      entityType: "visitor",
      entityId: saved.id,
      // No name, phone or email in the log.
      summary: "Visitor added to the first-time guest register",
    });
    revalidatePath("/admin/visitors");
    revalidatePath(`/admin/visitors/${saved.id}`);
    revalidatePath("/admin/reports");
    return { ok: true, message: "Visitor recorded. Their card is on the register." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function registerVisitRequest(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("visitors.manage");
    const result = await transaction((tx) =>
      registerVisitRequestRecord({
        requestId: text(formData, "requestId"),
        actualFirstVisitOn: text(formData, "actualFirstVisitOn"),
        createdBy: actor.id,
        store: { query: tx.query },
      }),
    );
    if (!result.ok) return result;

    if (!result.alreadyLinked) {
      await recordActivity(actor, {
        action: "visit.request_registered",
        entityType: "visit_request",
        entityId: text(formData, "requestId"),
        // The register link and request id are enough; no personal details in the log.
        summary: result.returnVisitRecorded
          ? "Visit request linked and the return visit recorded"
          : "Visit request linked to the guest register",
      });
    }
    revalidatePath("/admin/visitors");
    revalidatePath(`/admin/visitors/${result.visitorId}`);
    revalidatePath("/admin/reports");
    return {
      ok: true,
      message: result.alreadyLinked
        ? "This request was already linked to the guest register."
        : result.returnVisitRecorded
          ? "The return visit was recorded and the request was linked to the existing guest card."
          : "The actual visit was added to the guest register and the request was linked.",
    };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function updateVisitorFollowUp(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("visitors.manage");
    const id = text(formData, "id");
    const status = text(formData, "status");
    const note = nullable(formData, "note");
    const owner = nullable(formData, "followUpOwner");
    const convert = formData.get("convert") === "on";
    if (!["new", "contacted", "visited_again", "converted", "closed"].includes(status)) {
      return { ok: false, message: "Unknown follow-up status." };
    }

    const visitor = await queryOne<{ email: string | null; consent_follow_up: boolean; converted_profile_id: string | null }>(
      `SELECT email, consent_follow_up, converted_profile_id FROM visitor_records WHERE id = $1`,
      [id],
    );
    if (!visitor) return { ok: false, message: "Visitor not found." };
    if (!visitor.consent_follow_up && status !== "closed") {
      return {
        ok: false,
        message: "This visitor did not consent to follow-up. Record them as closed, or contact them another way.",
      };
    }

    let convertedProfileId = visitor.converted_profile_id;
    if (convert) {
      if (status !== "converted") {
        return { ok: false, message: "Mark the outcome as “Now a member” to link the member record." };
      }
      const match = await matchingProfile(visitor.email);
      if (!match) {
        return {
          ok: false,
          message:
            "No registered member uses this visitor's email. Ask them to register, then link the record — this page will not create an account for them.",
        };
      }
      convertedProfileId = match.id;
    }

    await q(
      `UPDATE visitor_records
          SET follow_up_status = $2, follow_up_note = $3, follow_up_owner = $4,
              follow_up_at = now(), converted_profile_id = $5, updated_at = now()
        WHERE id = $1`,
      [id, status, note, owner, convertedProfileId],
    );
    await recordActivity(actor, {
      action: "visitor.followed_up",
      entityType: "visitor",
      entityId: id,
      summary: `Visitor follow-up set to ${status}${convertedProfileId ? " and linked to a member" : ""}`,
    });
    revalidatePath("/admin/visitors");
    return { ok: true, message: "Follow-up saved." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/**
 * Log one attendance for a guest who came back.
 *
 * The unique index on (visitor_id, visited_on) decides, not this code: a second
 * submission for the same day is a no-op and is reported as one, so the register
 * cannot count a double-click as two visits.
 */
export async function recordVisitorVisit(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("visitors.manage");
    const visitorId = text(formData, "visitorId");
    const input = {
      visitedOn: text(formData, "visitedOn"),
      gathering: nullable(formData, "gathering"),
      note: nullable(formData, "note"),
    };
    const fieldErrors = validateVisitInput(input);
    if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

    const visitor = await queryOne<{ id: string; first_visit_on: string }>(
      `SELECT id, to_char(first_visit_on, 'YYYY-MM-DD') AS first_visit_on
         FROM visitor_records WHERE id = $1`,
      [visitorId],
    );
    if (!visitor) return { ok: false, message: "That visitor is not on the register." };
    if (input.visitedOn < visitor.first_visit_on) {
      return {
        ok: false,
        fieldErrors: { visitedOn: `That is before their first visit (${visitor.first_visit_on}).` },
      };
    }

    const result = await createVisit({ visitorId, ...input, createdBy: actor.id });
    if (!result.created) {
      return { ok: false, message: "That visit is already on this card — nothing was counted twice." };
    }

    await recordActivity(actor, {
      action: "visitor.visited_again",
      entityType: "visitor",
      entityId: visitorId,
      summary: "Return visit logged on the guest register",
    });
    revalidatePath("/admin/visitors");
    revalidatePath(`/admin/visitors/${visitorId}`);
    revalidatePath("/admin/reports");
    return { ok: true, message: "Visit logged. They now count as a returning visitor." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/**
 * Put a follow-up on someone's list, with a date.
 *
 * Refused outright when the visitor did not consent: the register may hold a
 * record of the visit, but it may not become a contact list.
 */
export async function scheduleVisitorFollowUp(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("visitors.manage");
    const visitorId = text(formData, "visitorId");
    const input = {
      channel: text(formData, "channel"),
      dueOn: nullable(formData, "dueOn"),
      ownerId: nullable(formData, "ownerId"),
      note: nullable(formData, "note"),
    };
    const fieldErrors = validateFollowUpInput(input);
    if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

    const visitor = await queryOne<{ id: string; consent_follow_up: boolean }>(
      `SELECT id, consent_follow_up FROM visitor_records WHERE id = $1`,
      [visitorId],
    );
    if (!visitor) return { ok: false, message: "That visitor is not on the register." };
    if (!visitor.consent_follow_up) {
      return {
        ok: false,
        message:
          "This visitor did not agree to be contacted, so no follow-up can be scheduled. Record the consent first if they change their mind.",
      };
    }

    const channel: FollowUpChannel = isFollowUpChannel(input.channel) ? input.channel : "call";
    const saved = await createFollowUp({
      visitorId,
      ownerId: input.ownerId,
      channel,
      dueOn: input.dueOn,
      note: input.note,
      createdBy: actor.id,
    });
    if (!saved) return { ok: false, message: "The follow-up could not be saved. Please try again." };

    await recordActivity(actor, {
      action: "visitor.follow_up_scheduled",
      entityType: "visitor",
      entityId: visitorId,
      summary: `Follow-up scheduled by ${channel}${input.dueOn ? ` for ${input.dueOn}` : ""}`,
    });
    revalidatePath("/admin/visitors");
    revalidatePath(`/admin/visitors/${visitorId}`);
    return { ok: true, message: "Follow-up scheduled." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** What happened on a scheduled follow-up: contacted, completed, or back to pending. */
export async function recordVisitorFollowUpOutcome(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("visitors.manage");
    const followUpId = text(formData, "followUpId");
    const input = { status: text(formData, "status"), outcome: nullable(formData, "outcome") };
    const fieldErrors = validateOutcome(input);
    if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

    const status: FollowUpTaskStatus = isFollowUpTaskStatus(input.status) ? input.status : "pending";
    const row = await queryOne<{ visitor_id: string }>(
      `SELECT visitor_id FROM visitor_follow_ups WHERE id = $1`,
      [followUpId],
    );
    if (!row) return { ok: false, message: "That follow-up is no longer on the register." };

    const updated = await recordFollowUpOutcome({ id: followUpId, status, outcome: input.outcome });
    if (!updated) return { ok: false, message: "The outcome could not be saved. Please try again." };

    await recordActivity(actor, {
      action: "visitor.followed_up",
      entityType: "visitor",
      entityId: row.visitor_id,
      // The outcome text is pastoral detail; the log records the fact, not the words.
      summary: `Follow-up marked ${status}`,
    });
    revalidatePath("/admin/visitors");
    revalidatePath(`/admin/visitors/${row.visitor_id}`);
    return { ok: true, message: status === "completed" ? "Follow-up completed." : "Follow-up updated." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/** Move a follow-up to a different church worker. */
export async function assignVisitorFollowUp(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("visitors.manage");
    const followUpId = text(formData, "followUpId");
    const ownerId = nullable(formData, "ownerId");

    const row = await queryOne<{ visitor_id: string }>(
      `SELECT visitor_id FROM visitor_follow_ups WHERE id = $1`,
      [followUpId],
    );
    if (!row) return { ok: false, message: "That follow-up is no longer on the register." };

    const updated = await reassignFollowUp({ id: followUpId, ownerId });
    if (!updated) return { ok: false, message: "The assignment could not be saved." };

    await recordActivity(actor, {
      action: "visitor.follow_up_reassigned",
      entityType: "visitor",
      entityId: row.visitor_id,
      summary: ownerId ? "Follow-up reassigned" : "Follow-up returned to the unassigned list",
    });
    revalidatePath("/admin/visitors");
    revalidatePath(`/admin/visitors/${row.visitor_id}`);
    return { ok: true, message: "Follow-up reassigned." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/* -------------------------------------------------------------------- live */

export async function saveStream(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("live.manage");
    const id = nullable(formData, "id");
    const title = text(formData, "title");
    const embedUrl = nullable(formData, "embedUrl");
    const watchUrl = nullable(formData, "watchUrl");
    const recordingUrl = nullable(formData, "recordingUrl");
    const posterUrl = nullable(formData, "posterUrl");
    const scheduledStart = nullable(formData, "scheduledStart");
    const scheduledEnd = nullable(formData, "scheduledEnd");

    const fieldErrors = validateStreamInput({
      title,
      embedUrl,
      watchUrl,
      recordingUrl,
      posterUrl,
      scheduledStart,
      scheduledEnd,
    });
    if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

    const provider = watchUrl && watchUrl.includes("facebook") ? "facebook" : watchUrl && watchUrl.includes("vimeo") ? "vimeo" : "youtube";
    if (id) {
      await q(
        `UPDATE live_streams
            SET title = $2, provider = $3, embed_url = $4, watch_url = $5, recording_url = $6,
                poster_url = $7, scheduled_start = $8::timestamptz, scheduled_end = $9::timestamptz,
                updated_at = now()
          WHERE id = $1`,
        [id, title, provider, embedUrl, watchUrl, recordingUrl, posterUrl, scheduledStart, scheduledEnd],
      );
    } else {
      await q(
        `INSERT INTO live_streams
           (title, provider, embed_url, watch_url, recording_url, poster_url, scheduled_start, scheduled_end, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz, $9)`,
        [title, provider, embedUrl, watchUrl, recordingUrl, posterUrl, scheduledStart, scheduledEnd, actor.id],
      );
    }
    await recordActivity(actor, {
      action: id ? "live.updated" : "live.created",
      entityType: "live_stream",
      entityId: id ?? undefined,
      summary: `Live stream “${title}” saved`,
    });
    revalidatePath("/admin/live");
    revalidatePath("/live");
    return { ok: true, message: "Stream saved." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function setStreamState(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("live.manage");
    const id = text(formData, "id");
    const state = text(formData, "state") as LiveState;
    const publish = formData.get("publish") === "on";
    if (!["upcoming", "live", "off_air", "recorded"].includes(state)) {
      return { ok: false, message: "Unknown live state." };
    }
    const stream = await queryOne<{ title: string; embed_url: string | null; watch_url: string | null }>(
      `SELECT title, embed_url, watch_url FROM live_streams WHERE id = $1`,
      [id],
    );
    if (!stream) return { ok: false, message: "Stream not found." };

    // Going live without a link would put an empty player in front of the church.
    if (state === "live" && publish && !stream.embed_url && !stream.watch_url) {
      return { ok: false, message: "Add the stream link before taking this live." };
    }
    if (publish && stream.embed_url && !isAllowedVideoUrl(stream.embed_url)) {
      return { ok: false, message: "The saved embed link is not an approved video URL." };
    }

    await q(
      `UPDATE live_streams SET state = $2, is_published = $3, updated_at = now() WHERE id = $1`,
      [id, state, publish],
    );
    await recordActivity(actor, {
      action: "live.state_changed",
      entityType: "live_stream",
      entityId: id,
      summary: `“${stream.title}” set to ${state}${publish ? " and published" : " (unpublished)"}`,
    });
    revalidatePath("/admin/live");
    revalidatePath("/live");
    return { ok: true, message: "Live section updated." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/* --------------------------------------------------------------------- faq */

export async function saveFaq(_prev: OpsState | null, formData: FormData): Promise<OpsState> {
  try {
    const actor = await guard("faq.manage");
    const id = nullable(formData, "id");
    const question = text(formData, "question");
    const answer = text(formData, "answer");
    const category = text(formData, "category") || "general";
    const sortOrder = Number(text(formData, "sortOrder") || "100");

    const fieldErrors = validateFaqInput({ question, answer, category });
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
      fieldErrors.sortOrder = "Use a whole number between 0 and 9999.";
    }
    if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

    if (id) {
      const existing = await queryOne<{ id: string }>(
        `SELECT id FROM faqs WHERE id = $1`,
        [id],
      );
      if (!existing) return { ok: false, message: "FAQ answer not found." };

      // Editing any existing answer requires a fresh review before it can be public.
      await q(
        `UPDATE faqs
            SET question = $2, answer = $3, category = $4, sort_order = $5,
                status = 'draft', published_at = NULL, reviewed_by = NULL, updated_at = now()
          WHERE id = $1`,
        [id, question, answer, category, sortOrder],
      );
    } else {
      await q(
        `INSERT INTO faqs (question, answer, category, sort_order, created_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [question, answer, category, sortOrder, actor.id],
      );
    }
    await recordActivity(actor, {
      action: id ? "faq.updated" : "faq.created",
      entityType: "faq",
      entityId: id ?? undefined,
      summary: "FAQ answer saved",
    });
    revalidatePath("/admin/faq");
    revalidatePath("/faq");
    return { ok: true, message: "Saved." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function setFaqStatus(_prev: OpsState | null, formData: FormData): Promise<OpsState> {
  try {
    const actor = await guard("faq.manage");
    const id = text(formData, "id");
    const requestedStatus = text(formData, "status");
    if (!id || !["draft", "published"].includes(requestedStatus)) {
      return { ok: false, message: "Choose a valid FAQ answer and status." };
    }
    const existing = await queryOne<{ id: string }>(`SELECT id FROM faqs WHERE id = $1`, [id]);
    if (!existing) return { ok: false, message: "FAQ answer not found." };
    const publish = requestedStatus === "published";
    await q(
      `UPDATE faqs
          SET status = $2, published_at = CASE WHEN $2 = 'published' THEN COALESCE(published_at, now()) ELSE NULL END,
              reviewed_by = $3, updated_at = now()
        WHERE id = $1`,
      [id, publish ? "published" : "draft", actor.id],
    );
    await recordActivity(actor, {
      action: publish ? "faq.published" : "faq.unpublished",
      entityType: "faq",
      entityId: id,
      summary: publish ? "FAQ answer published" : "FAQ answer returned to draft",
    });
    revalidatePath("/admin/faq");
    revalidatePath("/faq");
    return { ok: true, message: publish ? "Published." : "Moved back to draft." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/* -------------------------------------------------------------- testimonies */

export async function reviewTestimony(
  _prev: OpsState | null,
  formData: FormData,
): Promise<OpsState> {
  try {
    const actor = await guard("testimonies.review");
    const id = text(formData, "id");
    const decision = text(formData, "decision") as TestimonyStatus;
    const note = nullable(formData, "reviewNote");
    if (!["approved", "published", "private", "rejected"].includes(decision)) {
      return { ok: false, message: "Unknown decision." };
    }

    const row = await queryOne<{ consent_public: boolean; status: string; body: string }>(
      `SELECT consent_public, status, body FROM testimonies WHERE id = $1`,
      [id],
    );
    if (!row) return { ok: false, message: "Testimony not found." };

    if (decision === "published" && !canPublish({ consentPublic: row.consent_public, status: "approved" })) {
      return {
        ok: false,
        message: row.consent_public
          ? "Approve the testimony before publishing it."
          : "The author did not consent to public sharing. Keep it private to the pastoral team.",
      };
    }

    await q(
      `UPDATE testimonies
          SET status = $2, review_note = $3, reviewed_by = $4,
              published_at = CASE WHEN $2 = 'published' THEN COALESCE(published_at, now()) ELSE published_at END,
              updated_at = now()
        WHERE id = $1`,
      [id, decision, note, actor.id],
    );
    await recordActivity(actor, {
      action: `testimony.${decision}`,
      entityType: "testimony",
      entityId: id,
      // Never the testimony text.
      summary: `Testimony marked ${decision}`,
    });
    revalidatePath("/admin/testimonies");
    revalidatePath("/testimonies");
    return { ok: true, message: "Decision saved." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/* ----------------------------------------------------------------- finance */

export async function recordGiving(_prev: OpsState | null, formData: FormData): Promise<OpsState> {
  try {
    const actor = await guard("finance.manage");
    const input = {
      donorName: nullable(formData, "donorName"),
      donorPhone: nullable(formData, "donorPhone"),
      method: text(formData, "method"),
      amount: text(formData, "amount"),
      category: text(formData, "category"),
      paidOn: text(formData, "paidOn"),
      transactionRef: nullable(formData, "transactionRef"),
      note: nullable(formData, "note"),
    };
    const fieldErrors = validateGivingInput(input);
    if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

    const amount = parseAmountToPesewas(input.amount);
    if ("error" in amount) return { ok: false, fieldErrors: { amount: amount.error } };

    if (input.transactionRef) {
      const duplicate = await queryOne<{ id: string }>(
        `SELECT id FROM giving_records WHERE transaction_ref = $1`,
        [input.transactionRef],
      );
      if (duplicate) return { ok: false, message: "That transaction reference is already recorded." };
    }

    // Receipt numbers are per-day sequence numbers. A concurrent insert can take
    // the number first, so the unique index is retried a few times rather than
    // handing the treasurer a duplicate receipt.
    let inserted: { id: string; receipt_no: string } | null = null;
    for (let attempt = 0; attempt < 5 && !inserted; attempt += 1) {
      const seqRow = await queryOne<{ next: number }>(
        `SELECT COALESCE(MAX(NULLIF(regexp_replace(receipt_no, '^.*-', ''), '')::int), 0) + 1 AS next
           FROM giving_records WHERE paid_on = $1::date`,
        [input.paidOn],
      );
      const receipt = receiptNumber(input.paidOn, (seqRow?.next ?? 1) + attempt);
      const rows = await q<{ id: string; receipt_no: string }>(
        `INSERT INTO giving_records
           (donor_name, donor_phone, method, amount_pesewas, category, transaction_ref, paid_on, status, receipt_no, note, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7::date, 'recorded', $8, $9, $10)
         ON CONFLICT (receipt_no) DO NOTHING
         RETURNING id, receipt_no`,
        [
          input.donorName,
          input.donorPhone,
          input.method,
          amount.pesewas,
          input.category,
          input.transactionRef,
          input.paidOn,
          receipt,
          input.note,
          actor.id,
        ],
      );
      if (rows[0]) inserted = rows[0];
    }
    if (!inserted) return { ok: false, message: "Could not allocate a receipt number. Try again." };

    await recordActivity(actor, {
      action: "giving.recorded",
      entityType: "giving_record",
      entityId: inserted.id,
      // Amount and donor stay out of the activity log.
      summary: "Giving recorded against a Mobile Money reference",
    });
    revalidatePath("/admin/giving");
    revalidatePath("/admin/reports");
    return { ok: true, message: `Recorded. Receipt ${inserted.receipt_no}.` };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

/**
 * Verification is the step that turns a hand-typed line into money the church has
 * checked against the MTN statement. It always records who verified it and when.
 */
export async function verifyGiving(_prev: OpsState | null, formData: FormData): Promise<OpsState> {
  try {
    const actor = await guard("finance.manage");
    const id = text(formData, "id");
    const reverse = formData.get("unverify") === "on";
    const existing = await queryOne<{ status: string; method: string }>(
      `SELECT status, method FROM giving_records WHERE id = $1`,
      [id],
    );
    if (!existing) return { ok: false, message: "Record not found." };
    /*
     * Online-provider rows are verified by the payment service from a
     * provider-verified outcome — never by hand. Allowing a manual tick here
     * would let an unverified online payment read as verified money.
     */
    if (existing.method === "provider") {
      return { ok: false, message: "Online payments are verified through the provider, not by hand. Use Reconcile on the online payment." };
    }
    if (existing.status === "failed") return { ok: false, message: "A failed record cannot be verified." };

    await q(
      `UPDATE giving_records
          SET status = $2,
              verified_by = CASE WHEN $2 = 'verified' THEN $3 ELSE NULL END,
              verified_at = CASE WHEN $2 = 'verified' THEN now() ELSE NULL END,
              updated_at = now()
        WHERE id = $1`,
      [id, reverse ? "recorded" : "verified", actor.id],
    );
    await recordActivity(actor, {
      action: reverse ? "giving.verification_removed" : "giving.verified",
      entityType: "giving_record",
      entityId: id,
      summary: reverse ? "Giving verification removed" : "Giving verified against the statement",
    });
    revalidatePath("/admin/giving");
    return { ok: true, message: reverse ? "Verification removed." : "Verified." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}


/* ----------------------------------------------------------- ministries */

/**
 * Ministry records are public church information. They are editable by the
 * ministry/content administrators, but a public listing must be explicitly
 * marked verified before it can be published.
 */
export async function saveMinistry(_prev: OpsState | null, formData: FormData): Promise<OpsState> {
  try {
    const actor = await guard("ministries.manage");
    const id = nullable(formData, "id");
    const name = text(formData, "name");
    const summary = text(formData, "summary");
    const body = nullable(formData, "body");
    const leaderName = nullable(formData, "leaderName");
    const contactEmail = nullable(formData, "contactEmail");
    const contentStatus = text(formData, "contentStatus") || "placeholder";
    const publish = formData.get("publish") === "on";
    const sortOrderRaw = text(formData, "sortOrder") || "100";
    const sortOrder = Number(sortOrderRaw);

    const fieldErrors: Record<string, string> = {};
    if (name.length < 3 || name.length > 100) fieldErrors.name = "Use a ministry name between 3 and 100 characters.";
    if (summary.length < 15 || summary.length > 280) fieldErrors.summary = "Write a short introduction between 15 and 280 characters.";
    if (body && body.length > 4000) fieldErrors.body = "Keep the full description under 4000 characters.";
    if (leaderName && leaderName.length > 120) fieldErrors.leaderName = "Keep the leader name under 120 characters.";
    if (contactEmail && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail) || contactEmail.length > 254)) {
      fieldErrors.contactEmail = "Enter a valid public email address.";
    }
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
      fieldErrors.sortOrder = "Use a whole number between 0 and 9999.";
    }
    if (!["placeholder", "verified"].includes(contentStatus)) {
      return { ok: false, message: "Choose a valid content verification status." };
    }
    if (publish && contentStatus !== "verified") {
      return { ok: false, message: "Verify the ministry details before publishing them." };
    }
    if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

    const slug = name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 80);
    if (!slug) return { ok: false, fieldErrors: { name: "Use a name that can form a public page address." } };

    const duplicate = await queryOne<{ id: string }>(
      `SELECT id FROM ministries WHERE slug = $1 AND ($2::text IS NULL OR id::text <> $2)`,
      [slug, id],
    );
    if (duplicate) {
      return { ok: false, fieldErrors: { name: "A ministry with this name already exists. Edit that listing instead." } };
    }

    let entityId = id;
    if (id) {
      const existing = await queryOne<{ id: string }>("SELECT id FROM ministries WHERE id = $1", [id]);
      if (!existing) return { ok: false, message: "Ministry listing not found." };
      await q(
        `UPDATE ministries
            SET slug = $2, name = $3, summary = $4, body = $5, leader_name = $6,
                contact_email = $7, is_published = $8, content_status = $9,
                sort_order = $10, updated_at = now()
          WHERE id = $1`,
        [id, slug, name, summary, body, leaderName, contactEmail, publish, contentStatus, sortOrder],
      );
    } else {
      const rows = await q<{ id: string }>(
        `INSERT INTO ministries
          (slug, name, summary, body, leader_name, contact_email, is_published, content_status, sort_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [slug, name, summary, body, leaderName, contactEmail, publish, contentStatus, sortOrder],
      );
      entityId = rows[0]?.id ?? null;
    }

    await recordActivity(actor, {
      action: id ? "ministry.updated" : "ministry.created",
      entityType: "ministry",
      entityId: entityId ?? undefined,
      summary: `${id ? "Updated" : "Created"} ministry “${name}” (${publish ? "published" : "draft"})`,
    });
    revalidatePath("/admin/ministries");
    revalidatePath("/ministries");
    return { ok: true, message: publish ? "Ministry saved and published." : "Ministry draft saved." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}

export async function setMinistryStatus(_prev: OpsState | null, formData: FormData): Promise<OpsState> {
  try {
    const actor = await guard("ministries.manage");
    const id = text(formData, "id");
    const status = text(formData, "status");
    if (!id || !["draft", "published"].includes(status)) {
      return { ok: false, message: "Choose a valid ministry and publication status." };
    }

    const ministry = await queryOne<{ name: string; content_status: string }>(
      "SELECT name, content_status FROM ministries WHERE id = $1",
      [id],
    );
    if (!ministry) return { ok: false, message: "Ministry listing not found." };
    if (status === "published" && ministry.content_status !== "verified") {
      return { ok: false, message: "Verify the ministry details before publishing them." };
    }

    const publish = status === "published";
    await q(
      "UPDATE ministries SET is_published = $2, updated_at = now() WHERE id = $1",
      [id, publish],
    );
    await recordActivity(actor, {
      action: publish ? "ministry.published" : "ministry.unpublished",
      entityType: "ministry",
      entityId: id,
      summary: `${publish ? "Published" : "Unpublished"} ministry “${ministry.name}”`,
    });
    revalidatePath("/admin/ministries");
    revalidatePath("/ministries");
    return { ok: true, message: publish ? "Ministry published." : "Ministry unpublished." };
  } catch (error) {
    return { ok: false, message: actionErrorMessage(error) };
  }
}
