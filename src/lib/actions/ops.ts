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
import { q, queryOne } from "@/lib/db";
import { getActor } from "@/lib/auth/session";
import { actionErrorMessage } from "@/lib/auth/guards";
import { recordActivity } from "@/lib/audit";
import { type PermissionKey, requirePermission } from "@/lib/rbac";
import {
  isAttendanceKind,
  isAttendanceStatus,
  validateSessionInput,
} from "@/lib/ops/attendance";
import { validateVisitorInput, matchingProfile } from "@/lib/ops/visitors";
import { isAllowedVideoUrl, validateStreamInput, type LiveState } from "@/lib/ops/live";
import { validateFaqInput } from "@/lib/ops/faq";
import { canPublish, type TestimonyStatus } from "@/lib/ops/testimonies";
import {
  parseAmountToPesewas,
  receiptNumber,
  validateGivingInput,
} from "@/lib/ops/finance";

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
      consentFollowUp: formData.get("consentFollowUp") === "on",
    };
    const fieldErrors = validateVisitorInput(input);
    if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

    // Guard against a double-submit creating two cards for the same person.
    const duplicate = await queryOne<{ id: string }>(
      `SELECT id FROM visitor_records
        WHERE first_visit_on = $1::date
          AND lower(full_name) = lower($2)
          AND COALESCE(phone, '') = COALESCE($3, '')`,
      [input.firstVisitOn, input.fullName, input.phone],
    );
    if (duplicate) return { ok: false, message: "This visitor is already on the register for that date." };

    const rows = await q<{ id: string }>(
      `INSERT INTO visitor_records
         (full_name, phone, email, first_visit_on, gathering, invited_by, consent_follow_up, created_by)
       VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8) RETURNING id`,
      [
        input.fullName,
        input.phone,
        input.email,
        input.firstVisitOn,
        input.gathering,
        input.invitedBy,
        input.consentFollowUp,
        actor.id,
      ],
    );
    await recordActivity(actor, {
      action: "visitor.recorded",
      entityType: "visitor",
      entityId: rows[0]?.id,
      // No phone or email in the log.
      summary: "Visitor added to the first-time guest register",
    });
    revalidatePath("/admin/visitors");
    revalidatePath("/admin/reports");
    return { ok: true, message: "Visitor recorded." };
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
    if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

    if (id) {
      await q(
        `UPDATE faqs SET question = $2, answer = $3, category = $4, sort_order = $5, updated_at = now() WHERE id = $1`,
        [id, question, answer, category, Number.isFinite(sortOrder) ? sortOrder : 100],
      );
    } else {
      await q(
        `INSERT INTO faqs (question, answer, category, sort_order, created_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [question, answer, category, Number.isFinite(sortOrder) ? sortOrder : 100, actor.id],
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
    const publish = text(formData, "status") === "published";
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
    const existing = await queryOne<{ status: string }>(`SELECT status FROM giving_records WHERE id = $1`, [id]);
    if (!existing) return { ok: false, message: "Record not found." };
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
