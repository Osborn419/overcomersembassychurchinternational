import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";
import { rolesWithPermission } from "@/lib/rbac";
import { Badge, Notice } from "@/components/ui";
import {
  MessageAssignForm,
  MessageCategoryForm,
  MessageNoteForm,
  MessageRetryForm,
  MessageStatusForm,
} from "@/components/admin/message-forms";
import { formatInTimezone } from "@/lib/academy/periods";
import { appStore } from "@/lib/messages/app-store";
import { emailProviderStatus } from "@/lib/messages/email";
import {
  CATEGORY_OPTIONS,
  WRITE_FAILURE_LABELS,
  eligibleAssignees,
  getMessage,
  getNotes,
  getTimeline,
  markRead,
  notificationsFor,
  writeFailuresForMessage,
} from "@/lib/messages/store";

import {
  MESSAGE_CATEGORIES,
  categoryLabel,
  nextStatuses,
  outboxLabel,
  statusLabel,
} from "@/lib/messages/types";

export const metadata = { title: "Message" };
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Human text for a handling event; never includes the message body. */
function eventLabel(action: string): string {
  switch (action) {
    case "message.received":
      return "Message received and saved";
    case "message.read":
      return "Opened by an administrator";
    case "message.status":
      return "Handling status changed";
    case "message.assigned":
      return "Assignment changed";
    case "message.category":
      return "Category changed";
    case "message.note":
      return "Internal note added";
    case "delivery.queued":
      return "Email notification queued";
    case "delivery.queue_failed":
      return "Email notification could not be queued";
    case "delivery.sent":
      return "Email notification sent";
    case "delivery.failed":
      return "Email notification failed — will retry";
    case "delivery.abandoned":
      return "Email notification abandoned";
    case "delivery.retry_requested":
      return "Another delivery attempt requested";
    default:
      return action;
  }
}

export default async function MessageDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const actor = await requireAdmin("messages.manage");
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const initial = await getMessage(appStore, id);
  if (!initial) notFound();

  /*
   * Reading a message is itself a recorded act, and only happens once. The
   * message is then re-read, so what the page shows is the timestamp the
   * database actually holds rather than the value from before the write — the
   * first view must not say "Not read yet" about a read it just performed.
   */
  await markRead(appStore, id, actor);
  const message = (await getMessage(appStore, id)) ?? initial;

  // Sequential: one embedded connection, so parallel queries gain nothing.
  const notes = await getNotes(appStore, id);
  const timeline = await getTimeline(appStore, id);
  const notifications = await notificationsFor(appStore, id);
  const assignees = await eligibleAssignees(appStore, rolesWithPermission("messages.manage"));
  const writeFailures = await writeFailuresForMessage(appStore, id);
  const provider = emailProviderStatus();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/messages" className="text-[12px] text-muted underline">
          ← All messages
        </Link>
        <span className="font-mono text-[12px] text-muted">
          {message.reference ?? message.id.slice(0, 8).toUpperCase()}
        </span>
        <Badge tone={message.status === "new" ? "gold" : message.status === "in_progress" ? "ink" : message.status === "responded" ? "success" : "neutral"}>
          {statusLabel(message.status)}
        </Badge>
        <Badge tone="neutral">{categoryLabel(message.category)}</Badge>
        <span className="ml-auto text-[11px] text-muted">
          Received {formatInTimezone(message.created_at)}
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <section className="card p-5">
            <h1 className="font-display text-xl text-fg">
              {message.subject ?? categoryLabel(message.category)}
            </h1>
            <dl className="mt-3 grid gap-2 text-[12.5px] sm:grid-cols-2">
              <div>
                <dt className="text-[10.5px] uppercase tracking-[0.14em] text-muted">From</dt>
                <dd className="font-medium text-fg">{message.full_name}</dd>
              </div>
              <div>
                <dt className="text-[10.5px] uppercase tracking-[0.14em] text-muted">Email</dt>
                <dd className="break-all text-fg">
                  <a href={`mailto:${message.email}`} className="underline">
                    {message.email}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="text-[10.5px] uppercase tracking-[0.14em] text-muted">Phone</dt>
                <dd className="text-fg">{message.phone ?? "Not given"}</dd>
              </div>
              <div>
                <dt className="text-[10.5px] uppercase tracking-[0.14em] text-muted">First read</dt>
                <dd className="text-fg">
                  {message.first_read_at ? formatInTimezone(message.first_read_at) : "Not read yet"}
                </dd>
              </div>
            </dl>
            <div className="mt-4 rounded-xl border border-rule bg-subtle/40 p-4">
              <p className="whitespace-pre-line text-[13px] leading-relaxed text-fg-soft">
                {message.message}
              </p>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-muted">
              This message is private to the church office. Do not forward it, and do not copy it
              into a public channel. Reply to the sender from the office mailbox.
            </p>
          </section>

          <section className="card p-5">
            <h2 className="font-display text-lg text-fg">Internal follow-up notes</h2>
            <p className="mt-1 text-[12px] text-muted">
              Visible to administrators who can handle messages. Never shown to the visitor.
            </p>
            <ul className="mt-3 space-y-2">
              {notes.map((note) => (
                <li key={note.id} className="rounded-lg bg-subtle px-3 py-2 text-[12.5px]">
                  <p className="whitespace-pre-line text-fg-soft">{note.body}</p>
                  <p className="mt-1 text-[10.5px] text-muted">
                    {note.author_name ?? "Administrator"} · {formatInTimezone(note.created_at)}
                  </p>
                </li>
              ))}
              {notes.length === 0 && (
                <li className="text-[12px] text-muted">No notes yet.</li>
              )}
            </ul>
            <div className="mt-4">
              <MessageNoteForm messageId={message.id} />
            </div>
          </section>

          <section className="card p-5">
            <h2 className="font-display text-lg text-fg">Handling history</h2>
            <ol className="mt-3 space-y-2">
              {timeline.map((event) => (
                <li key={event.id} className="flex flex-wrap items-baseline gap-2 text-[12px]">
                  <span className="text-muted">{formatInTimezone(event.created_at)}</span>
                  <span className="font-medium text-fg">{eventLabel(event.action)}</span>
                  {event.detail && <span className="text-muted">— {event.detail}</span>}
                  {event.actor_name && (
                    <span className="text-[10.5px] text-muted">by {event.actor_name}</span>
                  )}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-4">
          <section className="card space-y-4 p-5">
            <MessageStatusForm
              messageId={message.id}
              nextStatuses={nextStatuses(message.status)}
            />
            <MessageAssignForm
              messageId={message.id}
              assignees={assignees}
              current={message.assigned_to}
            />
            <MessageCategoryForm
              messageId={message.id}
              current={message.category ?? "general"}
              categories={CATEGORY_OPTIONS}
            />
          </section>

          <section className="card p-5">
            <h2 className="font-display text-base text-fg">Email notification</h2>
            {!provider.configured && (
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
                {provider.summary}
              </p>
            )}
            <ul className="mt-3 space-y-2">
              {notifications.map((notification) => (
                <li key={notification.id} className="rounded-lg border border-rule px-3 py-2">
                  <p className="text-[12px] font-medium text-fg">
                    {outboxLabel(notification.state)}
                  </p>
                  <p className="break-all text-[11px] text-muted">{notification.recipient}</p>
                  <p className="mt-0.5 text-[10.5px] text-muted">
                    Attempts: {notification.attempts} of {notification.max_attempts}
                    {notification.sent_at
                      ? ` · sent ${formatInTimezone(notification.sent_at)}`
                      : ` · next attempt ${formatInTimezone(notification.next_attempt_at)}`}
                  </p>
                  {notification.last_error && (
                    <p className="mt-1 text-[10.5px] text-danger-fg">{notification.last_error}</p>
                  )}
                  <div className="mt-2">
                    <MessageRetryForm messageId={message.id} outboxId={notification.id} />
                  </div>
                </li>
              ))}
              {notifications.length === 0 && (
                <li className="space-y-2">
                  <p className="text-[11.5px] text-muted">
                    No notification is queued for this message.
                  </p>
                  <MessageRetryForm messageId={message.id} />
                </li>
              )}
            </ul>
          </section>

          {writeFailures.length > 0 && (
            <Notice tone="warning" title="Part of this message's record could not be written">
              <p>
                The message itself is saved and can be read here. One or more secondary writes did
                not succeed when it arrived, so the list below may be incomplete:
              </p>
              <ul className="mt-1.5 space-y-1 text-[12px]">
                {writeFailures.map((failure) => (
                  <li key={failure.id}>
                    {WRITE_FAILURE_LABELS[failure.kind] ?? failure.kind} —{" "}
                    {failure.resolved_at ? "reviewed" : "not yet reviewed"}
                    {failure.detail ? ` (${failure.detail})` : ""}
                  </li>
                ))}
              </ul>
            </Notice>
          )}

          <Notice tone="info" title="Who can see this">
            Only administrators with the <strong>Handle contact messages</strong> permission.
            Members, visitors and other administrators cannot reach this page.
          </Notice>
        </aside>
      </div>

      <p className="text-[11px] text-muted">
        Categories: {MESSAGE_CATEGORIES.map((entry) => entry.label).join(" · ")}
      </p>
    </div>
  );
}
