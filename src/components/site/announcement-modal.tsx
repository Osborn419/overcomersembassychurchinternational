"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { AnnouncementRecord } from "@/lib/content";
import { formatInTimezone } from "@/lib/academy/periods";
import { LogoMark } from "@/components/brand/logo";
import {
  ANNOUNCEMENT_DISMISSAL_KEY,
  type AnnouncementDismissalStorage,
  type AnnouncementDismissalStore,
  dismissAnnouncement,
  isAnnouncementDismissed,
  readDismissalStore,
  selectAnnouncementForPopup,
  writeDismissalStore,
} from "@/lib/announcements/popup-dismissal";

/**
 * The public announcement pop-up.
 *
 * A centred modal over a dark overlay, in the church's navy-and-gold palette. It
 * renders the most recent published announcement that the visitor has not
 * already dismissed, shows the whole message, and closes on Escape, on the close
 * control, on the overlay, or on a full-width "Close" button.
 *
 * Deliberate choices:
 *
 *   • The entire message is always in the DOM. A long announcement wraps and
 *     scrolls inside the panel — it is never truncated, clamped or hidden.
 *   • The server renders nothing. The modal is decided in the browser because it
 *     depends on `localStorage`; rendering a placeholder would either flash an
 *     empty box or risk showing content that should be suppressed.
 *   • Focus is moved into the panel, kept inside it, and returned to whatever had
 *     focus before, exactly as a dialog should behave.
 *   • Every storage failure degrades to "show the announcement". No exception
 *     from a private window, a quota error or a policy block may break the page.
 */

const ACCRA_TIMEZONE = "Africa/Accra";

export interface AnnouncementModalProps {
  /** Published announcements in publication order, newest first. */
  announcements: readonly AnnouncementRecord[];
  /**
   * Where dismissals are remembered. Injected so tests can drive the same code
   * path with an in-memory store; the browser default is `window.localStorage`.
   */
  storage?: AnnouncementDismissalStorage | null;
}

/** `window.localStorage` when it exists and can actually be used. */
function browserStorage(): AnnouncementDismissalStorage | null {
  try {
    if (typeof window === "undefined") return null;
    const storage = window.localStorage;
    if (!storage) return null;
    // Safari in private mode exposes the object but throws on write. Probe it
    // once, and remember only the store's identity — not the probe value.
    const probeKey = `${ANNOUNCEMENT_DISMISSAL_KEY}.probe`;
    storage.setItem(probeKey, "1");
    storage.removeItem(probeKey);
    return storage;
  } catch {
    return null;
  }
}

/** Focusable elements inside the panel, in document order. */
function focusableElements(root: HTMLElement): HTMLElement[] {
  const selector = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    '[tabindex]:not([tabindex="-1"])',
  ].join(",");
  return Array.from(root.querySelectorAll<HTMLElement>(selector)).filter(
    (element) => element.offsetParent !== null || element === root,
  );
}

export function AnnouncementModal({ announcements, storage }: AnnouncementModalProps) {
  const resolvedStorage = useMemo(
    () => (storage === undefined ? browserStorage() : storage),
    [storage],
  );
  const [dismissals, setDismissals] = useState<AnnouncementDismissalStore>({});
  const [ready, setReady] = useState(false);
  /**
   * Whether an announcement has already been offered during this visit.
   *
   * Separate from the dismissal map on purpose. Dismissal is remembered across
   * visits; this flag stops the *next* announcement from sliding in the moment
   * the previous one is closed, which would make dismissing feel like whack-a-
   * mole. The next announcement is therefore offered on the next page load.
   */
  const [offeredThisVisit, setOfferedThisVisit] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  const titleId = useId();

  // The server renders nothing; the decision is made once the browser is known.
  // Reading in an effect (rather than during render) keeps hydration honest —
  // the server cannot know what `localStorage` holds.
  useEffect(() => {
    setDismissals(readDismissalStore(resolvedStorage));
    setReady(true);
  }, [resolvedStorage]);

  const candidate = useMemo(
    () => selectAnnouncementForPopup(announcements, dismissals),
    [announcements, dismissals],
  );

  const visible = ready && !offeredThisVisit && candidate !== null;

  const close = useCallback(() => {
    // Mark the visit as served whether or not there was a candidate to
    // remember, so nothing can follow it in the same visit.
    setOfferedThisVisit(true);
    if (!candidate) return;
    // Remember the dismissal first: the choice must survive a reload, not just
    // the current render.
    setDismissals((current) => {
      if (isAnnouncementDismissed(candidate, current)) return current;
      const next = dismissAnnouncement(candidate, current);
      writeDismissalStore(resolvedStorage, next);
      return next;
    });
  }, [candidate, resolvedStorage]);

  // Focus, background scroll and Escape.
  useEffect(() => {
    if (!visible) return;

    // Remember what the visitor was on, so closing returns them to it.
    const previous = document.activeElement;
    if (previous instanceof HTMLElement) restoreFocusRef.current = previous;

    const { body } = document;
    const previousOverflow = body.style.overflow;
    const previousPaddingRight = body.style.paddingRight;
    // The scrollbar disappears when the body is locked; without compensation the
    // layout shifts sideways under the overlay.
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = "hidden";
    if (scrollbarWidth > 0) body.style.paddingRight = `${scrollbarWidth}px`;

    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== "Tab") return;

      const panel = panelRef.current;
      if (!panel) return;
      const focusable = focusableElements(panel);
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      // Tab from the last control wraps to the first, and Shift+Tab from the
      // first wraps to the last, so focus never escapes the dialog.
      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKeyDown, true);
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPaddingRight;
      restoreFocusRef.current?.focus();
      restoreFocusRef.current = null;
    };
  }, [visible, close]);

  if (!visible || !candidate) return null;

  const isImportant = candidate.importance === "high";

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center overflow-y-auto overscroll-contain bg-[rgba(10,14,28,0.72)] px-3 py-4 backdrop-blur-[2px] sm:items-center sm:px-6 sm:py-8"
      onMouseDown={(event) => {
        // Only a press that starts and ends on the overlay closes it; dragging
        // from the panel must not dismiss by accident.
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={[
          "relative w-full max-w-xl overflow-hidden rounded-2xl border border-[color:var(--color-gold)]/35",
          "bg-[color:var(--t-surface)] text-[color:var(--t-fg)] shadow-[0_24px_80px_-24px_rgba(0,0,0,0.65)]",
          "animate-modal-in",
        ].join(" ")}
      >
        {/*
          Navy header — the modal's signature surface. Deliberately the church's
          own navy in *both* colour themes rather than the theme-adaptive band
          token, so the pop-up reads as a premium navy-and-gold panel whether the
          visitor is in light or dark mode. The values are the site's existing
          dark-band palette, so nothing new is introduced.
        */}
        <div className="relative isolate flex items-start gap-3 overflow-hidden bg-[#101b30] px-5 pb-4 pt-5 text-[#f2f4f8] sm:px-6">
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-transparent via-[color:var(--color-gold)] to-transparent"
          />
          <span className="mt-0.5 shrink-0 text-[color:var(--color-gold)]">
            <LogoMark size={34} decorative />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[color:var(--color-gold)]">
              {isImportant ? "Important announcement" : "Announcement"}
            </p>
            <h2
              id={titleId}
              className="mt-1.5 whitespace-pre-wrap break-words font-display text-[19px] leading-snug text-[#f2f4f8] sm:text-[21px]"
            >
              {candidate.title}
            </h2>
            {candidate.publishAt && (
              <time
                dateTime={new Date(candidate.publishAt).toISOString()}
                className="mt-1.5 block text-[11px] text-[#a8b3c6]"
              >
                Published {formatInTimezone(candidate.publishAt, ACCRA_TIMEZONE)}
              </time>
            )}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={close}
            aria-label="Close announcement"
            className="-mr-1.5 -mt-1 shrink-0 rounded-full p-2 text-[#a8b3c6] transition-colors hover:bg-white/10 hover:text-[#f2f4f8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--color-gold)] focus-visible:ring-offset-2 focus-visible:ring-offset-[#101b30]"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden focusable="false">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/*
          The body is a scrolling region, not a clipped box: the whole message is
          in the DOM and a long one scrolls inside this area. Nothing is hidden.
        */}
        <div
          className="max-h-[min(60vh,26rem)] overflow-y-auto overscroll-contain px-5 py-5 sm:px-6"
          data-announcement-popup-body
        >
          <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed text-fg-soft">
            {candidate.body ?? ""}
          </p>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-rule bg-subtle px-5 py-3.5 sm:px-6">
          <p className="text-[10.5px] uppercase tracking-[0.16em] text-muted">
            {isImportant ? "Please take note" : "From the church office"}
          </p>
          <button type="button" onClick={close} className="btn btn-primary btn-sm">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
