"use server";

/**
 * Administrator actions for contact messages.
 *
 * Every action here is authorised **server-side** by `assertPermission`, which
 * reads the database-backed session, refuses a member outright, refuses an
 * administrator without `messages.manage`, and refuses a super admin who has not
 * enrolled two-step verification. Hiding a button is a convenience; this is the
 * control.
 *
 * Privacy rules that hold for every action:
 *   • the activity log records the reference and the action, never the message;
 *   • an internal note is stored on the message and is never emailed anywhere;
 *   • nothing deletes a message. "Archived" is a state, not a removal.
 */
import { revalidatePath } from "next/cache";
import { actionErrorMessage, assertPermission } from "@/lib/auth/guards";
import { recordActivity } from "@/lib/audit";
import { bestEffort } from "@/lib/messages/resilience";
import { rolesWithPermission, type Actor } from "@/lib/rbac";
import { appStore } from "@/lib/messages/app-store";
import { configuredEmailTransport, emailProviderStatus } from "@/lib/messages/email";
import {
  MessageActionError,
  addNote,
  assignMessage,
  deliverDue,
  enqueueNotifications,
  getMessage,
  requestDeliveryRetry,
  resolveWriteFailures,
  setCategory,
  setStatus,
} from "@/lib/messages/store";
import { isMessageCategory, isMessageStatus } from "@/lib/messages/types";

export interface MessageAdminState {
  ok: boolean;
  message?: string;
}

const ELIGIBLE_ROLES = rolesWithPermission("messages.manage");

function refresh(id?: string) {
  revalidatePath("/admin/messages");
  if (id) revalidatePath(`/admin/messages/${id}`);
  revalidatePath("/admin");
}

function describe(error: unknown): string {
  if (error instanceof MessageActionError) return error.message;
  return actionErrorMessage(error);
}

/** Reference only — a log must never become a second copy of the message. */
async function logAction(actor: Actor, id: string, action: string, summary: string) {
  const message = await getMessage(appStore, id);
  await recordActivity(actor, {
    action,
    entityType: "contact_message",
    entityId: id,
    summary: `Contact message ${message?.reference ?? id.slice(0, 8)} — ${summary}`,
  });
}

export async function updateMessageStatus(
  _prev: MessageAdminState | null,
  formData: FormData,
): Promise<MessageAdminState> {
  try {
    const actor = await assertPermission("messages.manage");
    const id = String(formData.get("messageId") ?? "");
    const status = String(formData.get("status") ?? "");
    if (!isMessageStatus(status)) return { ok: false, message: "Unknown status." };

    await setStatus(appStore, id, status, actor);
    await logAction(actor, id, "message.status", `marked ${status.replace("_", " ")}`);
    refresh(id);
    return { ok: true, message: "Saved." };
  } catch (error) {
    return { ok: false, message: describe(error) };
  }
}

export async function assignMessageTo(
  _prev: MessageAdminState | null,
  formData: FormData,
): Promise<MessageAdminState> {
  try {
    const actor = await assertPermission("messages.manage");
    const id = String(formData.get("messageId") ?? "");
    const raw = String(formData.get("assigneeId") ?? "").trim();
    const assigneeId = raw === "" ? null : raw;

    const name = await assignMessage(appStore, id, assigneeId, actor, ELIGIBLE_ROLES);
    await logAction(actor, id, "message.assigned", name ? `assigned to ${name}` : "unassigned");
    refresh(id);
    return { ok: true, message: name ? `Assigned to ${name}.` : "Unassigned." };
  } catch (error) {
    return { ok: false, message: describe(error) };
  }
}

export async function changeMessageCategory(
  _prev: MessageAdminState | null,
  formData: FormData,
): Promise<MessageAdminState> {
  try {
    const actor = await assertPermission("messages.manage");
    const id = String(formData.get("messageId") ?? "");
    const category = String(formData.get("category") ?? "");
    if (!isMessageCategory(category)) return { ok: false, message: "Unknown category." };

    await setCategory(appStore, id, category, actor);
    await logAction(actor, id, "message.category", `categorised as ${category}`);
    refresh(id);
    return { ok: true, message: "Category saved." };
  } catch (error) {
    return { ok: false, message: describe(error) };
  }
}

export async function addMessageNote(
  _prev: MessageAdminState | null,
  formData: FormData,
): Promise<MessageAdminState> {
  try {
    const actor = await assertPermission("messages.manage");
    const id = String(formData.get("messageId") ?? "");
    const body = String(formData.get("body") ?? "");

    await addNote(appStore, id, body, actor);
    await logAction(actor, id, "message.note", "added an internal note");
    refresh(id);
    return { ok: true, message: "Note added — visible to the church office only." };
  } catch (error) {
    return { ok: false, message: describe(error) };
  }
}

/**
 * Ask the queue to try an unpublished notification again.
 *
 * Honest by construction: with no provider configured (X15 open) this reports
 * that the notification is waiting rather than pretending it was sent.
 */
export async function retryMessageNotification(
  _prev: MessageAdminState | null,
  formData: FormData,
): Promise<MessageAdminState> {
  try {
    const actor = await assertPermission("messages.manage");
    const id = String(formData.get("messageId") ?? "");
    const outboxId = String(formData.get("outboxId") ?? "");

    if (!outboxId) {
      // No notification row exists (queueing failed at submission): create it.
      const message = await getMessage(appStore, id);
      if (!message) return { ok: false, message: "Message not found." };
      const queued = await enqueueNotifications(appStore, {
        id: message.id,
        reference: message.reference ?? id.slice(0, 8),
        category: message.category ?? "general",
      });
      refresh(id);
      return {
        ok: true,
        message: queued > 0 ? `Notification queued (${queued}).` : "A notification was already queued.",
      };
    }

    const queued = await requestDeliveryRetry(appStore, outboxId, actor);
    await logAction(actor, id, "delivery.retry_requested", "asked for another delivery attempt");
    refresh(id);
    return {
      ok: true,
      message: queued
        ? "Queued for another attempt. Email sending is not configured yet, so it will wait."
        : "That notification could not be queued again.",
    };
  } catch (error) {
    return { ok: false, message: describe(error) };
  }
}

/**
 * Process due notifications now. Used by the inbox button and the acceptance
 * test; with no provider it reports the honest reason and changes nothing.
 */
export async function processMessageQueue(
  _prev: MessageAdminState | null,
  _formData: FormData,
): Promise<MessageAdminState> {
  try {
    await assertPermission("messages.manage");
    const status = emailProviderStatus();
    if (!status.configured) {
      return { ok: true, message: status.summary };
    }
    const report = await deliverDue(appStore, { transport: configuredEmailTransport() });
    refresh();
    return {
      ok: true,
      message: `Queue processed: ${report.sent} sent, ${report.failed} failed, ${report.abandoned} abandoned.`,
    };
  } catch (error) {
    return { ok: false, message: describe(error) };
  }
}

/**
 * Acknowledge the record of a failed secondary write.
 *
 * The failure itself is already visible in the inbox; this only says a person
 * has seen it. The row is kept — `resolved_at` is set, nothing is deleted — so
 * the fact that a message was saved without its handling history is never lost.
 */
export async function acknowledgeWriteFailures(
  _prev: MessageAdminState | null,
  formData: FormData,
): Promise<MessageAdminState> {
  try {
    const actor = await assertPermission("messages.manage");
    const ids = formData
      .getAll("failureId")
      .map((value) => String(value).trim())
      .filter(Boolean);
    if (ids.length === 0) return { ok: false, message: "Nothing to acknowledge." };

    const resolved = await resolveWriteFailures(appStore, { ids, actorId: actor.id });
    await bestEffort(() =>
      recordActivity(actor, {
        action: "message.write_failure.reviewed",
        entityType: "contact_message",
        // No reference, no content: a count is enough for the audit trail.
        summary: `${resolved} secondary write failure(s) marked as reviewed`,
      }),
    );
    refresh();
    return { ok: true, message: resolved === 1 ? "Marked as reviewed." : `${resolved} marked as reviewed.` };
  } catch (error) {
    return { ok: false, message: describe(error) };
  }
}
