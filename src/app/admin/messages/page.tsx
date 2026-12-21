import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { Badge, Notice } from "@/components/ui";
import { AcknowledgeWriteFailuresForm, ProcessQueueForm } from "@/components/admin/message-forms";
import { formatInTimezone } from "@/lib/academy/periods";
import { appStore } from "@/lib/messages/app-store";
import { emailProviderStatus } from "@/lib/messages/email";
import {
  WRITE_FAILURE_LABELS,
  deliveryHealth,
  listMessages,
  listWriteFailures,
  messageCounts,
  writeFailureCount,
} from "@/lib/messages/store";
import {
  MESSAGE_CATEGORIES,
  categoryLabel,
  nextStatuses,
  statusLabel,
} from "@/lib/messages/types";

export const metadata = { title: "Contact messages" };
export const dynamic = "force-dynamic";

function deliveryBadge(row: {
  notifications_total: number;
  notifications_sent: number;
  notifications_pending: number;
  notifications_failed: number;
}) {
  if (row.notifications_total === 0) return <Badge tone="pending">No notification queued</Badge>;
  if (row.notifications_failed > 0) return <Badge tone="warn">Email failed</Badge>;
  if (row.notifications_pending > 0) return <Badge tone="pending">Email pending</Badge>;
  if (row.notifications_sent > 0) return <Badge tone="success">Email sent</Badge>;
  return <Badge tone="neutral">Email queued</Badge>;
}

function statusTone(status: string): "gold" | "success" | "neutral" | "ink" {
  if (status === "new") return "gold";
  if (status === "in_progress") return "ink";
  if (status === "responded") return "success";
  return "neutral";
}

export default async function MessagesAdminPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    status?: string;
    category?: string;
    unread?: string;
    from?: string;
    to?: string;
  }>;
}) {
  await requireAdmin("messages.manage");
  const params = await searchParams;
  const search = (params.q ?? "").trim();
  const status = params.status ?? "";
  const category = params.category ?? "";
  const unreadOnly = params.unread === "1";
  const from = params.from ?? "";
  const to = params.to ?? "";

  /*
   * Sequential on purpose. PGlite is a single connection and serialises queries
   * anyway, so parallelising these buys nothing and, in development, upsets the
   * embedded driver's buffer transfer.
   */
  const counts = await messageCounts(appStore);
  const health = await deliveryHealth(appStore);
  const provider = emailProviderStatus();
  const rows = await listMessages(appStore, { search, status, category, unreadOnly, from, to, limit: 100 });
  const failedWrites = await listWriteFailures(appStore, 10);
  const failedWriteTotal = await writeFailureCount(appStore);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl text-fg">Contact messages</h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
            Messages sent through the website contact form. Every message is saved before anything
            is attempted, so nothing here can be lost because an email failed. Personal data —
            access is logged.
          </p>
        </div>
        <ProcessQueueForm />
      </header>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: "Total", value: counts.total },
          { label: "Unread", value: counts.unread },
          { label: "New", value: counts.new },
          { label: "In progress", value: counts.inProgress },
          { label: "Responded", value: counts.responded },
          { label: "Archived", value: counts.archived },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border border-rule bg-surface px-3 py-2.5">
            <p className="text-[10.5px] uppercase tracking-[0.14em] text-muted">{stat.label}</p>
            <p className="mt-0.5 font-display text-lg text-fg">{stat.value}</p>
          </div>
        ))}
      </div>

      {!provider.configured && (
        <Notice tone="warning" title="Email sending is not configured yet">
          <p>{provider.summary}</p>
          <p className="mt-1.5">
            {health.pending + health.sending} notification
            {health.pending + health.sending === 1 ? "" : "s"} waiting in the queue, held safely.
            Nothing is marked as sent.
          </p>
          <p className="mt-1.5 text-[12px] opacity-80">{provider.blockedBy}</p>
        </Notice>
      )}

      {failedWriteTotal > 0 && (
        <Notice tone="warning" title="Some messages were saved without a complete record">
          <p>
            {failedWriteTotal} message{failedWriteTotal === 1 ? "" : "s"} reached the inbox, but a
            secondary write — the handling history, the notification queue, or the activity log —
            did not succeed at the time. The message itself is saved and readable; nothing was lost.
            These are shown so the gap is known rather than assumed.
          </p>
          <ul className="mt-2 space-y-1 text-[12px]">
            {failedWrites.map((failure) => (
              <li key={failure.id}>
                {failure.message_id ? (
                  <Link href={`/admin/messages/${failure.message_id}`} className="underline">
                    {failure.reference ?? "message"}
                  </Link>
                ) : (
                  <span>{failure.reference ?? "message"}</span>
                )}{" "}
                — {WRITE_FAILURE_LABELS[failure.kind] ?? failure.kind} could not be written
                {failure.detail ? ` (${failure.detail})` : ""}
              </li>
            ))}
          </ul>
          {failedWriteTotal > failedWrites.length && (
            <p className="mt-1.5 text-[12px] opacity-80">
              Showing the {failedWrites.length} most recent of {failedWriteTotal}.
            </p>
          )}
          <AcknowledgeWriteFailuresForm ids={failedWrites.map((failure) => failure.id)} />
        </Notice>
      )}

      {(health.failed > 0 || health.abandoned > 0) && (
        <Notice tone="error" title="Some notifications need attention">
          {health.failed} failed and {health.abandoned} abandoned. The messages themselves are saved
          and listed below — open one to read it and see what happened.
        </Notice>
      )}

      <form method="get" className="flex flex-wrap items-end gap-2">
        <input
          name="q"
          defaultValue={search}
          placeholder="Search name, email, subject or reference"
          aria-label="Search messages"
          className="field-input !min-h-9 !w-64 !py-1.5 !text-[12.5px]"
        />
        <select
          name="status"
          defaultValue={status}
          aria-label="Filter by status"
          className="field-input !min-h-9 !w-auto !py-1.5 !text-[12.5px]"
        >
          <option value="">Any status</option>
          <option value="new">New</option>
          <option value="in_progress">In progress</option>
          <option value="responded">Responded</option>
          <option value="archived">Archived</option>
        </select>
        <select
          name="category"
          defaultValue={category}
          aria-label="Filter by category"
          className="field-input !min-h-9 !w-auto !py-1.5 !text-[12.5px]"
        >
          <option value="">Any category</option>
          {MESSAGE_CATEGORIES.map((entry) => (
            <option key={entry.key} value={entry.key}>
              {entry.label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-[12px] text-muted">
          <input type="checkbox" name="unread" value="1" defaultChecked={unreadOnly} />
          Unread only
        </label>
        <label className="text-[11.5px] text-muted">
          From
          <input
            type="date"
            name="from"
            defaultValue={from}
            className="field-input ml-1.5 !min-h-9 !w-auto !py-1.5 !text-[12px]"
          />
        </label>
        <label className="text-[11.5px] text-muted">
          To
          <input
            type="date"
            name="to"
            defaultValue={to}
            className="field-input ml-1.5 !min-h-9 !w-auto !py-1.5 !text-[12px]"
          />
        </label>
        <button type="submit" className="btn btn-outline btn-sm">
          Apply
        </button>
        <Link href="/admin/messages" className="text-[12px] text-muted underline">
          Clear
        </Link>
      </form>

      <ul className="space-y-2.5">
        {rows.map((row) => (
          <li key={row.id}>
            <Link
              href={`/admin/messages/${row.id}`}
              className="block rounded-xl border border-rule bg-surface p-4 transition hover:border-gold/60"
            >
              <div className="flex flex-wrap items-center gap-2">
                {row.first_read_at === null && (
                  <span
                    aria-label="Unread"
                    className="h-2 w-2 rounded-full bg-gold"
                    title="Unread"
                  />
                )}
                <span className="font-mono text-[11.5px] text-muted">
                  {row.reference ?? row.id.slice(0, 8).toUpperCase()}
                </span>
                <p className="text-[13px] font-semibold text-fg">{row.full_name}</p>
                <Badge tone={statusTone(row.status)}>{statusLabel(row.status)}</Badge>
                <Badge tone="neutral">{categoryLabel(row.category)}</Badge>
                {deliveryBadge(row)}
                {row.assigned_name && (
                  <span className="text-[11px] text-muted">Assigned: {row.assigned_name}</span>
                )}
                <span className="ml-auto text-[10.5px] text-muted">
                  {formatInTimezone(row.created_at)}
                </span>
              </div>
              <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-relaxed text-ink/80">
                {row.subject ?? categoryLabel(row.category)} — {row.message.slice(0, 160)}
              </p>
              {nextStatuses(row.status).length === 0 && (
                <p className="mt-1 text-[11px] text-muted">Closed</p>
              )}
            </Link>
          </li>
        ))}
        {rows.length === 0 && (
          <li className="card p-8 text-center text-[12.5px] text-muted">
            No messages match these filters.
          </li>
        )}
      </ul>

      {rows.length > 0 && (
        <p className="text-[11.5px] text-muted">
          Showing {rows.length} message{rows.length === 1 ? "" : "s"} (newest first, up to 100).
        </p>
      )}
    </div>
  );
}
