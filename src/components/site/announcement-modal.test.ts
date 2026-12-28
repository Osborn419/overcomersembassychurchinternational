/**
 * The pop-up's presentation, checked against the component's own source.
 *
 * The component decides in the browser (it must read `localStorage`), so a
 * server render is always empty by design and cannot be asserted on. What can be
 * pinned without a browser — and what the browser check cannot prove either —
 * are the promises the markup must keep: the whole message rendered, no
 * truncation anywhere, the accessibility contract, the responsive height limit,
 * and the fact that it renders nothing when there is nothing to show.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SOURCE = readFileSync(new URL("./announcement-modal.tsx", import.meta.url), "utf8");

/** The body region, where the announcement text lives (opening div through the footer). */
const BODY_START = SOURCE.lastIndexOf("<div", SOURCE.indexOf("data-announcement-popup-body"));
const BODY_END = SOURCE.indexOf("From the church office");
const BODY = SOURCE.slice(BODY_START, BODY_END);

test("the announcement text is rendered whole, with no truncation anywhere", () => {
  // The body and the title are both rendered as plain, wrapping text.
  assert.match(BODY, /whitespace-pre-wrap break-words/);
  assert.match(SOURCE, /whitespace-pre-wrap break-words font-display/, "the title wraps too");
  assert.doesNotMatch(
    SOURCE,
    /\b(?:truncate|line-clamp-\d+|whitespace-nowrap|text-ellipsis)\b/,
    "a long announcement must never be clipped",
  );
  // The body region scrolls internally; it does not hide overflow.
  assert.match(BODY, /overflow-y-auto/);
  assert.doesNotMatch(BODY, /overflow-hidden/);
});

test("the announcement body region has a height limit so a long message scrolls", () => {
  assert.match(BODY, /max-h-\[min\(60vh,26rem\)\]/);
});

test("the modal is an accessible dialog with a labelled close control", () => {
  assert.match(SOURCE, /role="dialog"/);
  assert.match(SOURCE, /aria-modal="true"/);
  assert.match(SOURCE, /aria-labelledby=\{titleId\}/);
  assert.match(SOURCE, /aria-label="Close announcement"/);
  assert.match(SOURCE, /useId\(\)/, "the accessible name is unique per instance");
  assert.match(SOURCE, /<button\s+ref=\{closeButtonRef\}\s+type="button"/);
});

test("Escape closes the modal and focus is managed", () => {
  assert.match(SOURCE, /event\.key === "Escape"/);
  assert.match(SOURCE, /event\.preventDefault\(\);[\s\S]{0,80}close\(\)/);
  // Focus goes in, is trapped, and comes back.
  assert.match(SOURCE, /closeButtonRef\.current\?\.focus\(\)/);
  assert.match(SOURCE, /event\.key !== "Tab"/, "Tab is trapped inside the dialog");
  assert.match(SOURCE, /restoreFocusRef\.current\?\.focus\(\)/);
  assert.match(SOURCE, /document\.activeElement/, "the previously focused element is remembered");
});

test("background scrolling is prevented while the modal is open", () => {
  assert.match(SOURCE, /body\.style\.overflow = "hidden"/);
  // ...and restored, so closing leaves the page exactly as it was.
  assert.match(SOURCE, /body\.style\.overflow = previousOverflow/);
  assert.match(SOURCE, /body\.style\.paddingRight = previousPaddingRight/);
});

test("the overlay click and the Close button both dismiss", () => {
  assert.match(SOURCE, /onMouseDown=\{\(event\)/);
  assert.match(SOURCE, /if \(event\.target === event\.currentTarget\) close\(\)/);
  assert.match(SOURCE, /<button type="button" onClick=\{close\}/);
});

test("the dismissal is written before the modal is hidden", () => {
  const close = SOURCE.slice(
    SOURCE.indexOf("const close = useCallback"),
    SOURCE.indexOf("// Focus, background scroll and Escape"),
  );
  assert.match(close, /dismissAnnouncement\(candidate, current\)/);
  // The write happens inside the state updater, which React runs while the
  // dismissal is being applied — before the render that removes the panel.
  const updater = close.indexOf("const next = dismissAnnouncement");
  const write = close.indexOf("writeDismissalStore(resolvedStorage, next)");
  assert.ok(updater !== -1 && write !== -1, "the dismissal path is present");
  assert.ok(updater < write, "the store is updated before it is written");
  // The write happens *inside* the state updater, which React runs before it
  // commits the dismissal that unmounts the panel — so the choice is on disk
  // before the modal is hidden.
  assert.ok(
    close.slice(close.indexOf("setDismissals((current) =>"), updater).includes("setDismissals((current) =>"),
    "the dismissal is written from within the state update that closes the modal",
  );
});

test("the modal is rendered by the public layout, not by the homepage", () => {
  const layout = readFileSync(new URL("../../app/(site)/layout.tsx", import.meta.url), "utf8");
  const page = readFileSync(new URL("../../app/(site)/page.tsx", import.meta.url), "utf8");
  assert.match(layout, /<AnnouncementModal announcements=\{announcements\} \/>/);
  assert.doesNotMatch(page, /AnnouncementTicker/, "the inline homepage presentation is removed");
  assert.doesNotMatch(page, /AnnouncementModal/, "it is offered once, from the layout");
});

test("the modal is not offered in admin or portal areas", () => {
  const adminLayout = readFileSync(new URL("../../app/admin/layout.tsx", import.meta.url), "utf8");
  const portalLayout = readFileSync(new URL("../../app/portal/layout.tsx", import.meta.url), "utf8");
  for (const layout of [adminLayout, portalLayout]) {
    assert.doesNotMatch(layout, /AnnouncementModal/);
  }
});

test("the presentation is navy and gold with a dark overlay", () => {
  // The header is the church's navy in both colour themes, so the pop-up reads as
  // a premium navy-and-gold panel whichever theme the visitor uses.
  assert.match(SOURCE, /bg-\[#101b30\]/, "the header uses the church's navy");
  assert.match(SOURCE, /text-\[color:var\(--color-gold\)\]/, "gold accents");
  assert.match(SOURCE, /bg-\[rgba\(10,14,28,0\.72\)\]/, "a dark overlay, not a browser alert");
  assert.match(SOURCE, /animate-modal-in/, "restrained motion, reduced by the prefers-reduced-motion rule");
  assert.doesNotMatch(SOURCE, /\balert\(/, "never a browser alert");
});

test("the modal is centred and constrained on both mobile and desktop", () => {
  assert.match(SOURCE, /flex items-end justify-center/, "bottom-anchored on narrow screens");
  assert.match(SOURCE, /sm:items-center/, "centred from the small breakpoint up");
  assert.match(SOURCE, /max-w-xl/, "a readable measure on desktop");
  assert.match(SOURCE, /w-full/, "full width within the overlay padding on a phone");
});

test("the modal shows nothing when there is no announcement", () => {
  assert.match(SOURCE, /if \(!visible \|\| !candidate\) return null/);
  assert.match(SOURCE, /const visible = ready && !offeredThisVisit && candidate !== null/);
});

test("one announcement per visit, even when several are waiting", () => {
  // Closing the newest must not slide the next one in immediately; the next
  // announcement is offered on the next page load instead.
  assert.match(SOURCE, /setOfferedThisVisit\(true\)/);
  const close = SOURCE.slice(
    SOURCE.indexOf("const close = useCallback"),
    SOURCE.indexOf("// Focus, background scroll and Escape"),
  );
  assert.match(close, /setOfferedThisVisit\(true\)/);
});
