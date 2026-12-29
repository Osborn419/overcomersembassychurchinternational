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
 *  2. **Nothing is dropped silently.** A rejected check-in stays on the device for
 *     review. A browser that keeps failing keeps its items with an attempt count,
 *     and after `maxAttempts` the item is marked as needing attention instead of
 *     disappearing. A full queue refuses new items rather than overwriting old
 *     ones. Only an explicit `discard()` removes an item.
 *
 * This module is deliberately free of DOM and React: storage is injected, so the
 * whole thing is exercised in node tests, and the browser supplies localStorage.
 * Storage failures are surfaced; malformed or unavailable storage is never
 * interpreted as an empty queue.
 */

export type CheckInStatus = "present" | "late";

export type QueuedCheckIn = {
  /** Idempotency key: one per member per session by default. */
  id: string;
  sessionId: string;
  status: CheckInStatus;
  /** When the member actually checked in, ISO 8601. Not when the sync ran. */
  checkedInAt: string;
  enqueuedAt: string;
  attempts: number;
  lastError: string | null;
  /** True once attempts reached maxAttempts or the server rejected the item. */
  needsAttention: boolean;
  /** Optional administrative capture fields. Self check-in leaves these empty. */
  profileId?: string | null;
  guestName?: string | null;
  note?: string | null;
};

export type QueueStorage = {
  load(): Promise<QueuedCheckIn[]>;
  save(items: QueuedCheckIn[]): Promise<void>;
};

export type EnqueueInput = {
  /** Optional stable key for administrative captures; defaults to session:<id>. */
  id?: string;
  sessionId: string;
  status?: CheckInStatus;
  checkedInAt?: string;
  profileId?: string | null;
  guestName?: string | null;
  note?: string | null;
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
  items: Array<{
    id: string;
    sessionId: string;
    status: CheckInStatus;
    checkedInAt: string;
    profileId?: string | null;
    guestName?: string | null;
    note?: string | null;
  }>,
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
const optionalText = (value: unknown): value is string | null | undefined =>
  value === undefined || value === null || typeof value === "string";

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

    const id = (input.id ?? checkInKey(sessionId)).trim();
    if (!id || id.length > 160) {
      return { queued: false, reason: "invalid", message: "The check-in id is invalid." };
    }

    const status = input.status ?? "present";
    if (status !== "present" && status !== "late") {
      return { queued: false, reason: "invalid", message: "The status must be present or late." };
    }

    const checkedInAt = input.checkedInAt ?? this.now().toISOString();
    if (!ISO.test(checkedInAt) || Number.isNaN(Date.parse(checkedInAt))) {
      return { queued: false, reason: "invalid", message: "The check-in time is not a timestamp." };
    }
    if (input.profileId && input.guestName) {
      return {
        queued: false,
        reason: "invalid",
        message: "Choose either a member or a guest, not both.",
      };
    }

    const items = await this.storage.load();
    const existing = items.find((item) => item.id === id);
    if (existing) {
      return {
        queued: false,
        reason: "duplicate",
        message: "This attendance capture is already waiting to be sent.",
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
      profileId: input.profileId ?? null,
      guestName: input.guestName?.trim() || null,
      note: input.note?.trim() || null,
    };

    // If this save fails, the error reaches the caller and no success is claimed.
    await this.storage.save([...items, item]);
    return { queued: true, item };
  }

  /**
   * Sends what it can, in the order the member recorded it.
   *
   * A thrown batch is a transport failure: its items get an attempt and the sync
   * stops, because the next batch would fail the same way. A returned `rejected`
   * outcome is a decision by the server. The item stays on the device with the
   * reason and needs attention; it is never silently discarded.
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
            profileId: item.profileId ?? null,
            guestName: item.guestName ?? null,
            note: item.note ?? null,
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

        const reason = outcome.message ?? "the church office did not accept this check-in";
        rejected.push({ id: item.id, message: reason });
        keep.push({
          ...item,
          attempts: item.attempts + 1,
          lastError: reason,
          needsAttention: true,
        });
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

  /** Explicitly retry an item that was rejected or marked for attention. */
  async retry(id: string): Promise<boolean> {
    const items = await this.storage.load();
    const existing = items.find((item) => item.id === id);
    if (!existing) return false;
    await this.storage.save(
      items.map((item) =>
        item.id === id
          ? { ...item, attempts: 0, lastError: null, needsAttention: false }
          : item,
      ),
    );
    return true;
  }

  /** Removes an item only after the member explicitly decides to discard it. */
  async discard(id: string): Promise<void> {
    const items = await this.storage.load();
    await this.storage.save(items.filter((item) => item.id !== id));
  }

  async clear(): Promise<void> {
    await this.storage.save([]);
  }
}

/**
 * The browser's storage. A private window without localStorage, a refused
 * storage permission, malformed JSON, or a quota failure throws to the caller.
 * Returning an empty array in those cases could make the interface forget real
 * check-ins, so this module never does that.
 */
export function browserStorage(key = "oeci.attendance.queue.v1"): QueueStorage {
  return {
    async load() {
      let raw: string | null;
      try {
        raw = globalThis.localStorage.getItem(key);
      } catch {
        throw new Error("This browser could not read the saved attendance queue. Your device storage may be unavailable.");
      }
      if (!raw) return [];

      let value: unknown;
      try {
        value = JSON.parse(raw);
      } catch {
        throw new Error("The saved attendance queue could not be read. Its original data was left untouched; contact support before clearing browser storage.");
      }
      if (!Array.isArray(value) || value.some((item) => !validStoredItem(item))) {
        throw new Error("The saved attendance queue is damaged. Its original data was left untouched; contact support before clearing browser storage.");
      }
      return value.map((item) => ({ ...item }));
    },
    async save(items) {
      try {
        globalThis.localStorage.setItem(key, JSON.stringify(items));
      } catch {
        throw new Error("This browser could not save the attendance queue. Nothing was deleted; free storage or try another browser before continuing.");
      }
    },
  };
}

function validStoredItem(item: unknown): item is QueuedCheckIn {
  if (typeof item !== "object" || item === null) return false;
  const candidate = item as Partial<QueuedCheckIn>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    typeof candidate.sessionId === "string" &&
    (candidate.status === "present" || candidate.status === "late") &&
    typeof candidate.checkedInAt === "string" &&
    !Number.isNaN(Date.parse(candidate.checkedInAt)) &&
    typeof candidate.enqueuedAt === "string" &&
    typeof candidate.attempts === "number" &&
    Number.isInteger(candidate.attempts) &&
    candidate.attempts >= 0 &&
    (typeof candidate.lastError === "string" || candidate.lastError === null) &&
    typeof candidate.needsAttention === "boolean" &&
    optionalText(candidate.profileId) &&
    optionalText(candidate.guestName) &&
    optionalText(candidate.note)
  );
}
