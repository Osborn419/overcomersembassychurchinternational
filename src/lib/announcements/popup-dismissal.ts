/**
 * Which published announcement a visitor has already dismissed, and which one
 * still has to be shown.
 *
 * Pure and framework-free on purpose: the modal is a client component, but the
 * rules that decide *whether* it may open are worth testing without a browser,
 * and they must be identical whether the store is available or not.
 *
 * The identity stored is not just the announcement's id. It is the id plus its
 * current revision:
 *
 *   - a different announcement is a different identity, so a newly published
 *     announcement still appears even when an earlier one was dismissed;
 *   - an edited announcement is the same id with a new revision, so it appears
 *     again as an updated announcement.
 *
 * Both facts are needed. Keying on the id alone would hide a correction; keying
 * on the content alone would re-open an unchanged announcement whenever its
 * wording shifted for an unrelated reason.
 *
 * Storage is treated as hostile-by-default: it may be missing, disabled by a
 * browser policy, full, or holding something this build never wrote. Every
 * function below therefore degrades to "show the announcement" rather than
 * throwing — the modal must never break the website it sits on.
 */

/** Versioned key, so a future change of shape cannot be misread as this one. */
export const ANNOUNCEMENT_DISMISSAL_KEY = "oeci.announcement.dismissed.v1";

/** Hard ceiling on retained entries; see the note on the map itself. */
export const MAX_RETAINED_DISMISSALS = 40;

export type AnnouncementDismissalStore = Readonly<Record<string, number>>;

/**
 * A minimal storage surface.
 *
 * Declaring the two methods we use — instead of `Storage` — keeps this module
 * honest about what it needs, and makes it trivial to pass a fake in tests and a
 * wrapped `window.localStorage` in the browser.
 */
export interface AnnouncementDismissalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The announcement fields the rules actually depend on. */
export interface AnnouncementDismissalIdentity {
  id: string;
  /** Defaults to 0, the value every pre-revision row carries. */
  revision?: number | null;
}

/**
 * The key an announcement occupies in the dismissal map.
 *
 * `revision` is coerced to a non-negative integer so that a malformed value
 * (null, a string, NaN) falls back to revision 0 rather than producing a key
 * that can never be matched again — which would make an announcement
 * un-dismissable forever.
 */
export function announcementDismissalKey(announcement: AnnouncementDismissalIdentity): string {
  const revision = Math.max(0, Math.trunc(Number(announcement.revision ?? 0)) || 0);
  return `${announcement.id}@${revision}`;
}

/**
 * Parse the stored map, discarding anything this build does not understand.
 *
 * Accepts only finite, non-negative integers, and only string keys. A corrupted
 * or hand-edited value therefore yields an empty (safe) map instead of an
 * exception or a bogus "already dismissed" answer.
 */
export function parseDismissalStore(raw: string | null | undefined): AnnouncementDismissalStore {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};

  const result: Record<string, number> = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    // Type-check before coercing: `Number(null)` is 0 and `Number([])` is 0, so
    // a coercion-first check would silently accept a null entry as a real (if
    // unusable) dismissal time. Only a JSON number is accepted here.
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) continue;
    result[key] = Math.trunc(value);
  }
  return result;
}

export function serialiseDismissalStore(store: AnnouncementDismissalStore): string {
  return JSON.stringify(store);
}

/** Whether this exact announcement revision has already been dismissed. */
export function isAnnouncementDismissed(
  announcement: AnnouncementDismissalIdentity | null | undefined,
  store: AnnouncementDismissalStore,
): boolean {
  if (!announcement) return false;
  const key = announcementDismissalKey(announcement);
  const dismissedAt = store[key];
  // `0` is a valid timestamp (1970) but never a dismissal this build records,
  // so a stored 0 is treated as absent rather than as a dismissal.
  return typeof dismissedAt === "number" && dismissedAt > 0;
}

/**
 * Record a dismissal and return the new map. Pure: it never mutates its input.
 *
 * The map is bounded on purpose. Without a bound, a church that publishes for
 * years would grow `localStorage` forever; with it, the oldest dismissals are
 * forgotten and — in the worst case — a long-since-seen announcement could be
 * shown once more. That is a deliberate trade: an occasional extra modal is
 * harmless, an unbounded store is not.
 */
export function dismissAnnouncement(
  announcement: AnnouncementDismissalIdentity,
  store: AnnouncementDismissalStore,
  now: number = Date.now(),
): Record<string, number> {
  const next: Record<string, number> = { ...store };
  next[announcementDismissalKey(announcement)] = now;

  const keys = Object.keys(next);
  if (keys.length <= MAX_RETAINED_DISMISSALS) return next;

  const overflow = keys.length - MAX_RETAINED_DISMISSALS;
  const oldest = keys
    .slice()
    .sort((a, b) => next[a]! - next[b]!)
    .slice(0, overflow);
  for (const key of oldest) delete next[key];
  return next;
}

/**
 * The announcement to show now: the most recent published one the visitor has
 * not already dismissed. `null` means "nothing to show".
 *
 * The input order is the publication order supplied by the content layer — the
 * recency ordering and the publication and expiry filters live in
 * `getAnnouncements`, not here. This function only walks that list and stops at
 * the first one that is still owed to the reader.
 */
export function selectAnnouncementForPopup<T extends AnnouncementDismissalIdentity>(
  announcements: readonly T[] | null | undefined,
  store: AnnouncementDismissalStore,
): T | null {
  if (!Array.isArray(announcements)) return null;
  for (const announcement of announcements) {
    if (!announcement?.id) continue;
    if (isAnnouncementDismissed(announcement, store)) continue;
    return announcement;
  }
  return null;
}

/**
 * Read the store, tolerating every failure mode of `localStorage`.
 *
 * Private browsing, a disabled-storage policy, a quota error and an exotic
 * throw from a shim all collapse to "no dismissals recorded", which means the
 * announcement is shown — the safe direction.
 */
export function readDismissalStore(
  storage: AnnouncementDismissalStorage | null | undefined,
): AnnouncementDismissalStore {
  if (!storage) return {};
  try {
    return parseDismissalStore(storage.getItem(ANNOUNCEMENT_DISMISSAL_KEY));
  } catch {
    return {};
  }
}

/** Write the store, tolerating a quota error or a disabled store. */
export function writeDismissalStore(
  storage: AnnouncementDismissalStorage | null | undefined,
  store: AnnouncementDismissalStore,
): void {
  if (!storage) return;
  try {
    storage.setItem(ANNOUNCEMENT_DISMISSAL_KEY, serialiseDismissalStore(store));
  } catch {
    // A full or disabled store must never surface as a page error. The modal
    // simply re-opens next time, which is the harmless direction.
  }
}
