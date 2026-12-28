/**
 * The rules that decide whether a published announcement is shown again.
 *
 * These are pure functions with no DOM and no React, so they can be pinned
 * directly. The behaviour the owner asked for — one showing per browser, a new
 * announcement after an old one was dismissed, an edited announcement shown
 * again — is all decided here, and a regression in it is invisible in a
 * screenshot but obvious to a visitor.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ANNOUNCEMENT_DISMISSAL_KEY,
  MAX_RETAINED_DISMISSALS,
  type AnnouncementDismissalStorage,
  announcementDismissalKey,
  dismissAnnouncement,
  isAnnouncementDismissed,
  parseDismissalStore,
  readDismissalStore,
  selectAnnouncementForPopup,
  serialiseDismissalStore,
  writeDismissalStore,
} from "./popup-dismissal";

/** An in-memory stand-in for `localStorage` that never throws. */
function memoryStore(): AnnouncementDismissalStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => void data.set(key, String(value)),
    removeItem: (key) => void data.delete(key),
  };
}

/** A store that fails every operation, as a blocked or private window does. */
const brokenStore: AnnouncementDismissalStorage = {
  getItem: () => {
    throw new Error("storage is disabled");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
  removeItem: () => {
    throw new Error("storage is disabled");
  },
};

const A = { id: "announcement-a", revision: 0 };
const B = { id: "announcement-b", revision: 0 };

/* ------------------------------------------------------------------ identity */

test("the identity is the announcement and its revision", () => {
  assert.equal(announcementDismissalKey(A), "announcement-a@0");
  assert.equal(announcementDismissalKey({ ...A, revision: 3 }), "announcement-a@3");
  assert.notEqual(
    announcementDismissalKey(A),
    announcementDismissalKey({ ...A, revision: 1 }),
    "an edit must not look like the announcement that was dismissed",
  );
});

test("a missing or malformed revision falls back to zero rather than breaking the key", () => {
  assert.equal(announcementDismissalKey({ id: "x" }), "x@0");
  assert.equal(announcementDismissalKey({ id: "x", revision: null }), "x@0");
  assert.equal(announcementDismissalKey({ id: "x", revision: NaN as unknown as number }), "x@0");
  assert.equal(announcementDismissalKey({ id: "x", revision: -5 }), "x@0");
  assert.equal(announcementDismissalKey({ id: "x", revision: 2.9 }), "x@2");
});

/* ------------------------------------------------------------------ parsing */

test("parsing tolerates empty, corrupt and unexpected stored values", () => {
  assert.deepEqual(parseDismissalStore(null), {});
  assert.deepEqual(parseDismissalStore(""), {});
  assert.deepEqual(parseDismissalStore("not json"), {});
  assert.deepEqual(parseDismissalStore("[]"), {});
  assert.deepEqual(parseDismissalStore("42"), {});
  assert.deepEqual(parseDismissalStore('{"a@0":1}'), { "a@0": 1 });
});

test("parsing drops entries that are not usable dismissal timestamps", () => {
  const parsed = parseDismissalStore('{"a@0":0,"b@1":-5,"c@2":"nope","d@3":null,"e@4":1700000000000}');
  assert.equal(parsed["a@0"], 0, "zero is retained but can never count as a dismissal");
  assert.equal(parsed["b@1"], undefined, "a negative value cannot be a dismissal time");
  assert.equal(parsed["c@2"], undefined);
  assert.equal(parsed["d@3"], undefined);
  assert.equal(parsed["e@4"], 1700000000000);

  // ...which is the point: a stored zero must never suppress an announcement.
  assert.equal(isAnnouncementDismissed({ id: "a", revision: 0 }, parsed), false);
});

/* ------------------------------------------------------------------ selection */

test("the newest published announcement is selected first", () => {
  const selection = selectAnnouncementForPopup([A, B], {});
  assert.equal(selection, A);
});

test("an empty announcement list selects nothing", () => {
  assert.equal(selectAnnouncementForPopup([], {}), null);
  assert.equal(selectAnnouncementForPopup(null, {}), null);
  assert.equal(selectAnnouncementForPopup(undefined, {}), null);
});

test("a dismissed announcement is not selected again on a later visit", () => {
  const dismissed = dismissAnnouncement(A, {});
  assert.equal(isAnnouncementDismissed(A, dismissed), true);
  assert.equal(selectAnnouncementForPopup([A, B], dismissed), B);
});

test("when the newest is dismissed the next published one is offered", () => {
  let store = dismissAnnouncement(A, {});
  assert.equal(selectAnnouncementForPopup([A, B], store), B);

  store = dismissAnnouncement(B, store);
  assert.equal(selectAnnouncementForPopup([A, B], store), null, "both seen — nothing to show");
});

test("a newly published announcement appears even after an earlier one was dismissed", () => {
  const store = dismissAnnouncement(A, {});
  const C = { id: "announcement-c", revision: 0 };
  assert.equal(
    selectAnnouncementForPopup([C, A], store),
    C,
    "a different identity must not be treated as already seen",
  );
});

test("an edited announcement is shown again as an updated announcement", () => {
  const store = dismissAnnouncement(A, {});
  const edited = { ...A, revision: 1 };
  assert.equal(isAnnouncementDismissed(edited, store), false);
  assert.equal(selectAnnouncementForPopup([edited], store), edited);
  // ...and the previous revision stays recorded, so the original stays dismissed.
  assert.equal(isAnnouncementDismissed(A, store), true);
});

test("dismissing is pure and never mutates the map it was given", () => {
  const before = {};
  const after = dismissAnnouncement(A, before, 1_700_000_000_000);
  assert.deepEqual(before, {}, "the input map must be untouched");
  assert.deepEqual(after, { "announcement-a@0": 1_700_000_000_000 });
});

test("the retained dismissal map is bounded", () => {
  let store: Record<string, number> = {};
  for (let i = 0; i < MAX_RETAINED_DISMISSALS + 12; i += 1) {
    store = dismissAnnouncement({ id: `announcement-${i}`, revision: 0 }, store, i + 1);
  }
  const keys = Object.keys(store);
  assert.equal(keys.length, MAX_RETAINED_DISMISSALS, "the store must not grow without limit");
  // The oldest entries are the ones forgotten.
  assert.equal(store["announcement-0@0"], undefined);
  // The most recent dismissal is always kept.
  assert.equal(store[`announcement-${MAX_RETAINED_DISMISSALS + 11}@0`], MAX_RETAINED_DISMISSALS + 12);
});

/* ------------------------------------------------------------------ storage */

test("a dismissal round-trips through the storage adapter", () => {
  const storage = memoryStore();
  writeDismissalStore(storage, dismissAnnouncement(A, {}, 1_700_000_000_000));

  const stored = storage.data.get(ANNOUNCEMENT_DISMISSAL_KEY);
  assert.equal(stored, serialiseDismissalStore({ "announcement-a@0": 1_700_000_000_000 }));

  // A fresh read of the same store must answer exactly as the write promised.
  const reloaded = readDismissalStore(storage);
  assert.equal(isAnnouncementDismissed(A, reloaded), true);
  assert.equal(selectAnnouncementForPopup([A, B], reloaded), B);
});

test("an unavailable or throwing store never breaks selection", () => {
  assert.deepEqual(readDismissalStore(brokenStore), {}, "a throwing store reads as no dismissals");
  assert.equal(selectAnnouncementForPopup([A], readDismissalStore(brokenStore)), A);
  assert.deepEqual(readDismissalStore(null), {});
  assert.deepEqual(readDismissalStore(undefined), {});

  // Writing must not throw either — a quota error cannot become a page error.
  assert.doesNotThrow(() => writeDismissalStore(brokenStore, { "a@0": 1 }));
  assert.doesNotThrow(() => writeDismissalStore(null, { "a@0": 1 }));
  assert.doesNotThrow(() => writeDismissalStore(undefined, { "a@0": 1 }));
});

test("a corrupt stored value degrades to showing the announcement", () => {
  const storage = memoryStore();
  storage.data.set(ANNOUNCEMENT_DISMISSAL_KEY, "{{{{{ not json");
  assert.deepEqual(readDismissalStore(storage), {});
  assert.equal(selectAnnouncementForPopup([A], readDismissalStore(storage)), A);
});
