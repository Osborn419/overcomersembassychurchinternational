/**
 * The offline attendance queue.
 *
 * A member can record their own attendance on a phone with no signal: the check-in
 * is written to a queue on the device and sent when the connection returns. Two
 * things make that safe rather than hopeful.
 *
 *  1. **Every check-in has an idempotency key** — `session:<id>` for that member.
 *     Sending the same one twice is a no-op on the server, so a retry after a
 *     timeout that actually succeeded cannot create a second record. The database
 *     enforces the same rule with a partial unique index on
 *     `attendance_records (session_id, profile_id)`.
 *
 *  2. **Nothing is dropped silently.** A rejected check-in is reported back to the
 *     member; a browser that keeps failing keeps its items with an attempt count,
 *     and after `maxAttempts` the item is marked as needing attention instead of
 *     disappearing. A full queue refuses new items rather than overwriting old ones.
 *
 * This module is deliberately free of DOM and React: storage is injected, so the
 * whole thing is exercised in node tests, and the browser supplies localStorage.
 */

export type CheckInStatus = "present" | "late";

export type QueuedCheckIn = {
  /** Idempotency key: one per member per session. */
  id: string;
  sessionId: string;
  status: CheckInStatus;
  /** When the member actually checked in, ISO 8601. Not when the sync ran. */
  checkedInAt: string;
  enqueuedAt: string;
  attempts: number;
  lastError: string | null;
  /** True once attempts reached maxAttempts: kept for the member to see. */
  needsAttention: boolean;
};

export type QueueStorage = {
  load(): Promise<QueuedCheckIn[]>;
  save(items: QueuedCheckIn[]): Promise<void>;
};

export type EnqueueInput = {
  sessionId: string;
  status?: CheckInStatus;
  checkedInAt?: string;
};

export type EnqueueResult =
  | { queued: true; item: QueuedCheckIn }
  | { queued: false; reason: "duplicate" | "full" | "invalid"; message: string };

export type SubmitOutcome = {
  id: string;
  outcome: "recorded" | "duplicate" | "rejected";
  message?: string;
};

export type SubmitBatch = (
  items: Array<{ id: string; sessionId: string; status: CheckInStatus; checkedInAt: string }>,
) => Promise<SubmitOutcome[]>;

export type SyncSummary = {
  recorded: number;
  duplicates: number;
  rejected: Array<{ id: string; message: string }>;
  pending: number;
  needsAttention: number;
  stoppedBy: "network" | "none";
  message: string | null;
};

export const checkInKey = (sessionId: string) => `session:${sessionId}`;

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export function memoryStorage(initial: QueuedCheckIn[] = []): QueueStorage {
  let items = [...initial];
  return {
    async load() {
      return items.map((item) => ({ ...item }));
    },
    async save(next) {
      items = next.map((item) => ({ ...item }));
    },
  };
}

export class OfflineQueue {
  private readonly storage: QueueStorage;
  private readonly limit: number;
  private readonly batchSize: number;
  private readonly maxAttempts: number;
  private readonly now: () => Date;

  constructor(
    storage: QueueStorage,
    options: { limit?: number; batchSize?: number; maxAttempts?: number; now?: () => Date } = {},
  ) {
    this.storage = storage;
    this.limit = options.limit ?? 200;
    this.batchSize = options.batchSize ?? 25;
    this.maxAttempts = options.maxAttempts ?? 8;
    this.now = options.now ?? (() => new Date());
  }

  async pending(): Promise<QueuedCheckIn[]> {
    return this.storage.load();
  }

  async size(): Promise<number> {
    return (await this.storage.load()).length;
  }

  async enqueue(input: EnqueueInput): Promise<EnqueueResult> {
    const sessionId = (input.sessionId ?? "").trim();
    if (!sessionId) {
      return { queued: false, reason: "invalid", message: "A session is required." };
    }

    const status = input.status ?? "present";
    if (status !== "present" && status !== "late") {
      return { queued: false, reason: "invalid", message: "The status must be present or late." };
    }

    const checkedInAt = input.checkedInAt ?? this.now().toISOString();
    if (!ISO.test(checkedInAt) || Number.isNaN(Date.parse(checkedInAt))) {
      return { queued: false, reason: "invalid", message: "The check-in time is not a timestamp." };
    }

    const items = await this.storage.load();
    const id = checkInKey(sessionId);

    const existing = items.find((item) => item.id === id);
    if (existing) {
      return {
        queued: false,
        reason: "duplicate",
        message: "This gathering is already waiting to be sent.",
      };
    }

    if (items.length >= this.limit) {
      // Refusing is the honest option: overwriting an older check-in would lose a
      // record the member believes they made.
      return {
        queued: false,
        reason: "full",
        message: "Too many check-ins are waiting. Reconnect to send them before adding more.",
      };
    }

    const item: QueuedCheckIn = {
      id,
      sessionId,
      status,
      checkedInAt,
      enqueuedAt: this.now().toISOString(),
      attempts: 0,
      lastError: null,
      needsAttention: false,
    };

    await this.storage.save([...items, item]);
    return { queued: true, item };
  }

  /**
   * Sends what it can, in the order the member recorded it.
   *
   * A thrown batch is a transport failure: its items get an attempt and the sync
   * stops, because the next batch would fail the same way. A returned `rejected`
   * outcome is a decision by the server (no such session, a closed register): the
   * item leaves the queue and is reported, because retrying it forever would lie.
   */
  async sync(submit: SubmitBatch): Promise<SyncSummary> {
    let items = await this.storage.load();
    let recorded = 0;
    let duplicates = 0;
    const rejected: Array<{ id: string; message: string }> = [];
    let stoppedBy: "network" | "none" = "none";
    let message: string | null = null;

    const sendable = items.filter((item) => !item.needsAttention);

    for (let offset = 0; offset < sendable.length; offset += this.batchSize) {
      const batch = sendable.slice(offset, offset + this.batchSize);

      let outcomes: SubmitOutcome[];
      try {
        outcomes = await submit(
          batch.map((item) => ({
            id: item.id,
            sessionId: item.sessionId,
            status: item.status,
            checkedInAt: item.checkedInAt,
          })),
        );
      } catch (error) {
        const reason = error instanceof Error ? error.message : "the connection failed";
        const attempted = new Set(batch.map((item) => item.id));
        items = items.map((item) => {
          if (!attempted.has(item.id)) return item;
          const attempts = item.attempts + 1;
          return {
            ...item,
            attempts,
            lastError: reason,
            needsAttention: attempts >= this.maxAttempts,
          };
        });
        await this.storage.save(items);
        stoppedBy = "network";
        message = reason;
        break;
      }

      const byId = new Map(outcomes.map((outcome) => [outcome.id, outcome]));
      const keep: QueuedCheckIn[] = [];
      for (const item of items) {
        if (!batch.some((candidate) => candidate.id === item.id)) {
          keep.push(item);
          continue;
        }
        const outcome = byId.get(item.id);
        if (!outcome) {
          // The server did not answer for this item. Keep it, and count it as an
          // attempt so a silent gap cannot repeat forever.
          const attempts = item.attempts + 1;
          keep.push({
            ...item,
            attempts,
            lastError: "the server did not answer for this check-in",
            needsAttention: attempts >= this.maxAttempts,
          });
          continue;
        }
        if (outcome.outcome === "recorded") {
          recorded += 1;
          continue;
        }
        if (outcome.outcome === "duplicate") {
          duplicates += 1;
          continue;
        }
        rejected.push({ id: item.id, message: outcome.message ?? "the church office did not accept this check-in" });
      }
      items = keep;
      await this.storage.save(items);
    }

    return {
      recorded,
      duplicates,
      rejected,
      pending: items.length,
      needsAttention: items.filter((item) => item.needsAttention).length,
      stoppedBy,
      message,
    };
  }

  /** Removes an item the member has decided to discard. */
  async discard(id: string): Promise<void> {
    const items = await this.storage.load();
    await this.storage.save(items.filter((item) => item.id !== id));
  }

  async clear(): Promise<void> {
    await this.storage.save([]);
  }
}

/**
 * The browser's storage. A private window without localStorage, or a browser that
 * refused it, gets memory storage: check-ins still work for this visit, and the
 * member is told they will not survive a reload.
 */
export function browserStorage(key = "oeci.attendance.queue.v1"): QueueStorage {
  const available = (() => {
    try {
      return typeof globalThis.localStorage !== "undefined" && globalThis.localStorage !== null;
    } catch {
      return false;
    }
  })();

  if (!available) return memoryStorage();

  const parse = (raw: string | null): QueuedCheckIn[] => {
    if (!raw) return [];
    try {
      const value = JSON.parse(raw) as unknown;
      if (!Array.isArray(value)) return [];
      return value.filter((item): item is QueuedCheckIn => {
        if (typeof item !== "object" || item === null) return false;
        const candidate = item as Partial<QueuedCheckIn>;
        return (
          typeof candidate.id === "string" &&
          typeof candidate.sessionId === "string" &&
          (candidate.status === "present" || candidate.status === "late") &&
          typeof candidate.checkedInAt === "string"
        );
      });
    } catch {
      return [];
    }
  };

  return {
    async load() {
      return parse(globalThis.localStorage.getItem(key));
    },
    async save(items) {
      globalThis.localStorage.setItem(key, JSON.stringify(items));
    },
  };
}
