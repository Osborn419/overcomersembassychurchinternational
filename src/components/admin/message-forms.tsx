"use client";

/**
 * Administrator controls for one contact message.
 *
 * These are small client components so the page stays a server component: every
 * action posts to a server action that re-checks `messages.manage` against the
 * session. Nothing here decides whether the caller is allowed — it only decides
 * what is convenient to show.
 */
import { useActionState } from "react";
import {
  acknowledgeWriteFailures,
  addMessageNote,
  assignMessageTo,
  changeMessageCategory,
  processMessageQueue,
  retryMessageNotification,
  updateMessageStatus,
  type MessageAdminState,
} from "@/lib/actions/messages";

const STATUS_LABELS: Record<string, string> = {
  new: "Reopen as new",
  in_progress: "Mark in progress",
  responded: "Mark responded",
  archived: "Archive",
};

function Feedback({ state }: { state: MessageAdminState | null }) {
  if (!state?.message) return null;
  return (
    <p
      role="status"
      className={`text-[11.5px] ${state.ok ? "text-ok-fg" : "text-danger-fg"}`}
    >
      {state.message}
    </p>
  );
}

export function MessageStatusForm({
  messageId,
  nextStatuses,
}: {
  messageId: string;
  nextStatuses: string[];
}) {
  const [state, action, pending] = useActionState<MessageAdminState | null, FormData>(
    updateMessageStatus,
    null,
  );
  if (nextStatuses.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="field-label !mb-0 !text-[11px]">Handling</p>
      <div className="flex flex-wrap gap-2">
        {nextStatuses.map((status) => (
          <form key={status} action={action}>
            <input type="hidden" name="messageId" value={messageId} />
            <input type="hidden" name="status" value={status} />
            <button
              type="submit"
              className={`btn btn-sm ${status === "archived" ? "btn-outline" : "btn-primary"}`}
              disabled={pending}
            >
              {STATUS_LABELS[status] ?? status}
            </button>
          </form>
        ))}
      </div>
      <Feedback state={state} />
    </div>
  );
}

export function MessageAssignForm({
  messageId,
  assignees,
  current,
}: {
  messageId: string;
  assignees: { id: string; full_name: string }[];
  current: string | null;
}) {
  const [state, action, pending] = useActionState<MessageAdminState | null, FormData>(
    assignMessageTo,
    null,
  );
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="messageId" value={messageId} />
      <label htmlFor={`assign-${messageId}`} className="field-label !mb-0 !text-[11px]">
        Assigned to
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <select
          id={`assign-${messageId}`}
          name="assigneeId"
          defaultValue={current ?? ""}
          className="field-input !min-h-9 !w-auto !py-1.5 !text-[12px]"
        >
          <option value="">Unassigned</option>
          {assignees.map((assignee) => (
            <option key={assignee.id} value={assignee.id}>
              {assignee.full_name}
            </option>
          ))}
        </select>
        <button type="submit" className="btn btn-outline btn-sm" disabled={pending}>
          {pending ? "Saving…" : "Assign"}
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function MessageCategoryForm({
  messageId,
  current,
  categories,
}: {
  messageId: string;
  current: string;
  categories: { value: string; label: string }[];
}) {
  const [state, action, pending] = useActionState<MessageAdminState | null, FormData>(
    changeMessageCategory,
    null,
  );
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="messageId" value={messageId} />
      <label htmlFor={`category-${messageId}`} className="field-label !mb-0 !text-[11px]">
        Category
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <select
          id={`category-${messageId}`}
          name="category"
          defaultValue={current}
          className="field-input !min-h-9 !w-auto !py-1.5 !text-[12px]"
        >
          {categories.map((category) => (
            <option key={category.value} value={category.value}>
              {category.label}
            </option>
          ))}
        </select>
        <button type="submit" className="btn btn-outline btn-sm" disabled={pending}>
          {pending ? "Saving…" : "Save category"}
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function MessageNoteForm({ messageId }: { messageId: string }) {
  const [state, action, pending] = useActionState<MessageAdminState | null, FormData>(
    addMessageNote,
    null,
  );
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="messageId" value={messageId} />
      <label htmlFor={`note-${messageId}`} className="field-label !mb-0 !text-[11px]">
        Internal follow-up note
      </label>
      <textarea
        id={`note-${messageId}`}
        name="body"
        rows={3}
        maxLength={4000}
        required
        placeholder="What was done, and what still needs doing…"
        className="field-input !text-[12.5px]"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-outline btn-sm" disabled={pending}>
          {pending ? "Saving…" : "Add note"}
        </button>
        <span className="text-[11px] text-muted">
          Notes stay inside the church office. They are never emailed to the visitor.
        </span>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function MessageRetryForm({
  messageId,
  outboxId,
}: {
  messageId: string;
  outboxId?: string;
}) {
  const [state, action, pending] = useActionState<MessageAdminState | null, FormData>(
    retryMessageNotification,
    null,
  );
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="messageId" value={messageId} />
      {outboxId && <input type="hidden" name="outboxId" value={outboxId} />}
      <button type="submit" className="btn btn-outline btn-sm" disabled={pending}>
        {pending ? "Queueing…" : outboxId ? "Try again" : "Queue notification"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function ProcessQueueForm() {
  const [state, action, pending] = useActionState<MessageAdminState | null, FormData>(
    processMessageQueue,
    null,
  );
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <button type="submit" className="btn btn-outline btn-sm" disabled={pending}>
        {pending ? "Checking…" : "Process queue now"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

/**
 * "I have seen this" for a message whose handling history could not be written.
 *
 * The ids travel as hidden inputs so the server action acknowledges exactly the
 * rows the administrator was looking at, and re-checks `messages.manage` before
 * changing anything.
 */
export function AcknowledgeWriteFailuresForm({ ids }: { ids: string[] }) {
  const [state, action, pending] = useActionState<MessageAdminState | null, FormData>(
    acknowledgeWriteFailures,
    null,
  );
  if (ids.length === 0) return null;
  return (
    <form action={action} className="mt-2.5 flex flex-wrap items-center gap-2">
      {ids.map((id) => (
        <input key={id} type="hidden" name="failureId" value={id} />
      ))}
      <button type="submit" className="btn btn-outline btn-sm" disabled={pending}>
        Mark as reviewed
      </button>
      <Feedback state={state} />
    </form>
  );
}
