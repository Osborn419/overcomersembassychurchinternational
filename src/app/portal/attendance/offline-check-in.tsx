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

/**
 * Self check-in that works without a connection.
 *
 * The button writes to a queue on this device first, then tries to send. Losing the
 * connection between the two is not a lost check-in: it waits, and the counter says
 * how many are waiting. The queue is keyed by session, so a double tap, a retry
 * after a timeout, or a reload and a second attempt cannot record the member twice —
 * the server answers "duplicate" and the queue clears the item.
 */
export function OfflineCheckIn({ sessions }: { sessions: OpenSession[] }) {
  const [queue, setQueue] = useState<OfflineQueue | null>(null);
  const [pending, setPending] = useState<QueuedCheckIn[]>([]);
  const [status, setStatus] = useState<CheckInStatus>("present");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async (target: OfflineQueue) => {
    setPending(await target.pending());
  }, []);

  useEffect(() => {
    const created = new OfflineQueue(browserStorage());
    setQueue(created);
    void refresh(created);
  }, [refresh]);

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
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  const checkIn = useCallback(
    async (session: OpenSession) => {
      if (!queue) return;
      const result = await queue.enqueue({ sessionId: session.id, status });
      await refresh(queue);

      if (!result.queued) {
        setMessage(result.message);
        return;
      }

      setMessage(`Saved on this device: ${session.title}. Sending…`);
      await sync(queue);
    },
    [queue, refresh, status, sync],
  );

  if (sessions.length === 0) {
    return (
      <p className="text-[12px] leading-relaxed text-muted">
        There is no open gathering to check in to. Attendance for a service is recorded by the office and
        appears above; self check-in opens when a service or programme is added to the register.
      </p>
    );
  }

  return (
    <div className="space-y-3">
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
        {queue && pending.length > 0 ? (
          <button
            type="button"
            onClick={() => sync(queue)}
            disabled={busy}
            className="rounded-md border border-line px-3 py-1.5 text-[12px] text-fg disabled:opacity-50"
          >
            {busy ? "Sending…" : `Send ${pending.length} waiting`}
          </button>
        ) : null}
      </div>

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
                  waiting to send
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => checkIn(session)}
                  disabled={busy}
                  className="rounded-md bg-accent px-3 py-1.5 text-[12px] font-semibold text-accent-fg disabled:opacity-50"
                >
                  Check in
                </button>
              )}
            </li>
          );
        })}
      </ul>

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
    parts.push(`${summary.needsAttention} need attention — send them again when you have signal`);
  }
  if (summary.stoppedBy === "network") {
    parts.push("the connection dropped, so nothing was lost; it will send when you are back");
  }
  return parts.length > 0 ? `${parts.join("; ")}.` : "Nothing was waiting to send.";
}
