"use client";

import { useCallback, useEffect, useState } from "react";
import { submitOwnAttendance } from "@/lib/actions/attendance-sync";
import {
  OfflineQueue,
  browserStorage,
  type CheckInStatus,
  type QueuedCheckIn,
  type SyncSummary,
} from "@/lib/attendance/offline-queue";

export type OpenSession = { id: string; title: string; occursOn: string; kind: string };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "The saved attendance queue could not be used.";
}

/**
 * Self check-in that works without a connection.
 *
 * The button writes to a queue on this device first, then tries to send. Losing the
 * connection between the two is not a lost check-in: it waits, and the counter says
 * how many are waiting. The queue is keyed by session, so a double tap, a retry
 * after a timeout, or a reload and a second attempt cannot record the member twice.
 *
 * Server rejections are different from connection failures. They stay on the device
 * with their reason, require an explicit retry or discard, and are never hidden by a
 * transient success message. Reconnecting triggers another attempt automatically.
 */
export function OfflineCheckIn({ sessions }: { sessions: OpenSession[] }) {
  const [queue, setQueue] = useState<OfflineQueue | null>(null);
  const [pending, setPending] = useState<QueuedCheckIn[]>([]);
  const [status, setStatus] = useState<CheckInStatus>("present");
  const [message, setMessage] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async (target: OfflineQueue) => {
    const items = await target.pending();
    setPending(items);
    return items;
  }, []);

  useEffect(() => {
    let active = true;
    const created = new OfflineQueue(browserStorage());
    setQueue(created);
    void created
      .pending()
      .then((items) => {
        if (active) setPending(items);
      })
      .catch((error) => {
        if (active) setStorageError(errorText(error));
      });
    return () => {
      active = false;
    };
  }, []);

  const sync = useCallback(
    async (target: OfflineQueue) => {
      setBusy(true);
      try {
        const summary: SyncSummary = await target.sync(async (items) => {
          const answer = await submitOwnAttendance(items);
          return answer.results;
        });
        await refresh(target);
        setMessage(describe(summary));
      } catch (error) {
        // A transport or storage failure must not become an unhandled rejection or
        // a false "sent" message. Items already saved on the device remain there.
        setMessage(`Could not finish sending: ${errorText(error)} Check your connection and try again.`);
        await refresh(target).catch((refreshError) => setStorageError(errorText(refreshError)));
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  useEffect(() => {
    const retryWhenOnline = () => {
      if (queue && pending.length > 0 && !busy) void sync(queue);
    };
    window.addEventListener("online", retryWhenOnline);
    return () => window.removeEventListener("online", retryWhenOnline);
  }, [queue, pending.length, busy, sync]);

  const checkIn = useCallback(
    async (session: OpenSession) => {
      if (!queue) return;
      setStorageError(null);
      try {
        const result = await queue.enqueue({ sessionId: session.id, status });
        await refresh(queue);

        if (!result.queued) {
          setMessage(result.message);
          return;
        }

        setMessage(`Saved on this device: ${session.title}. Sending…`);
        await sync(queue);
      } catch (error) {
        setMessage(`This check-in was not saved: ${errorText(error)} Nothing was deleted.`);
        await refresh(queue).catch((refreshError) => setStorageError(errorText(refreshError)));
      }
    },
    [queue, refresh, status, sync],
  );

  const retry = useCallback(
    async (item: QueuedCheckIn) => {
      if (!queue) return;
      try {
        await queue.retry(item.id);
        await refresh(queue);
        setMessage("Sending the check-in again…");
        await sync(queue);
      } catch (error) {
        setMessage(`Could not retry this check-in: ${errorText(error)}`);
      }
    },
    [queue, refresh, sync],
  );

  const discard = useCallback(
    async (item: QueuedCheckIn) => {
      const title = sessions.find((session) => session.id === item.sessionId)?.title ?? "this gathering";
      if (!window.confirm(`Discard the saved check-in for ${title}? This cannot be undone.`)) return;
      if (!queue) return;
      try {
        await queue.discard(item.id);
        await refresh(queue);
        setMessage("The saved check-in was discarded. No attendance was recorded.");
      } catch (error) {
        setMessage(`Could not discard this check-in: ${errorText(error)}`);
      }
    },
    [queue, refresh, sessions],
  );

  if (sessions.length === 0 && pending.length === 0) {
    return (
      <p className="text-[12px] leading-relaxed text-muted">
        There is no open gathering to check in to. Attendance for a service is recorded by the office and
        appears above; self check-in opens when a service or programme is added to the register.
      </p>
    );
  }

  const attention = pending.filter((item) => item.needsAttention);

  return (
    <div className="space-y-4">
      {storageError && (
        <p role="alert" className="rounded-md border border-danger-bd bg-danger-bg p-3 text-[12px] text-danger-fg">
          {storageError} Your original saved data has not been deleted.
        </p>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-[12px] text-muted">
          <span className="mb-1 block">I am</span>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value === "late" ? "late" : "present")}
            className="rounded-md border border-line bg-bg px-2.5 py-1.5 text-[13px] text-fg"
          >
            <option value="present">present</option>
            <option value="late">arriving late</option>
          </select>
        </label>
        {queue && pending.length > 0 && attention.length < pending.length ? (
          <button
            type="button"
            onClick={() => void sync(queue)}
            disabled={busy}
            className="rounded-md border border-line px-3 py-1.5 text-[12px] text-fg disabled:opacity-50"
          >
            {busy ? "Sending…" : `Send ${pending.length - attention.length} waiting`}
          </button>
        ) : null}
      </div>

      {sessions.length > 0 && (
        <ul className="space-y-2">
          {sessions.map((session) => {
            const waiting = pending.some((item) => item.sessionId === session.id);
            return (
              <li key={session.id} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13px] text-fg">
                  {session.title}
                  <span className="ml-2 text-[11px] text-muted">
                    {session.occursOn} · {session.kind}
                  </span>
                </span>
                {waiting ? (
                  <span className="rounded-full border border-line px-2.5 py-1 text-[11px] text-muted">
                    saved on this device
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void checkIn(session)}
                    disabled={busy || Boolean(storageError)}
                    className="rounded-md bg-accent px-3 py-1.5 text-[12px] font-semibold text-accent-fg disabled:opacity-50"
                  >
                    Check in
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {attention.length > 0 && (
        <section aria-labelledby="attendance-needs-attention" className="rounded-md border border-warn-bd p-3">
          <h3 id="attendance-needs-attention" className="text-[12.5px] font-semibold text-fg">
            Check-ins that need attention
          </h3>
          <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
            The church did not accept these, or repeated attempts failed. They remain saved on this device.
          </p>
          <ul className="mt-3 space-y-3">
            {attention.map((item) => (
              <li key={item.id} className="rounded-md bg-subtle p-3">
                <p className="text-[12px] font-medium text-fg">
                  {sessions.find((session) => session.id === item.sessionId)?.title ?? "Previous gathering"}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted">
                  {item.lastError ?? "Sending has not completed."}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void retry(item)}
                    disabled={busy}
                    className="rounded-md border border-line px-2.5 py-1 text-[11.5px] text-fg disabled:opacity-50"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => void discard(item)}
                    disabled={busy}
                    className="rounded-md border border-line px-2.5 py-1 text-[11.5px] text-danger-fg disabled:opacity-50"
                  >
                    Discard
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p aria-live="polite" role="status" className="min-h-[1.25rem] text-[11.5px] leading-relaxed text-muted">
        {message ??
          (pending.length > 0
            ? `${pending.length} check-in${pending.length === 1 ? "" : "s"} saved on this device and not yet sent.`
            : "Your check-in is saved on this device first, so it survives a dropped connection.")}
      </p>
    </div>
  );
}

function describe(summary: SyncSummary): string {
  const parts: string[] = [];
  if (summary.recorded > 0) parts.push(`${summary.recorded} recorded`);
  if (summary.duplicates > 0) parts.push(`${summary.duplicates} already recorded`);
  if (summary.rejected.length > 0) {
    parts.push(`${summary.rejected.length} not accepted: ${summary.rejected[0]?.message ?? ""}`.trim());
  }
  if (summary.pending > 0) parts.push(`${summary.pending} still waiting on this device`);
  if (summary.needsAttention > 0) {
    parts.push(`${summary.needsAttention} need attention — review them below`);
  }
  if (summary.stoppedBy === "network") {
    parts.push("the connection dropped, so nothing was lost; retry when you are back online");
  }
  return parts.length > 0 ? `${parts.join("; ")}.` : "Nothing was waiting to send.";
}
