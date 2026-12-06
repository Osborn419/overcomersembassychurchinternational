"use client";

import { useEffect } from "react";

/**
 * Publishes the preview notice's real height as `--preview-bar-h`.
 *
 * Why this exists: the notice wraps to two lines on a narrow screen and one line on
 * a wide one, so its height is 68px at 390px wide and 36px at 1440px. The site
 * header is `fixed` at `top: var(--preview-bar-h, 0px)` to sit directly beneath it,
 * and every anchor's `scroll-padding` depends on the same number.
 *
 * That variable used to be a constant `36px` written into the document element. On
 * a phone the bar is nearly twice that, so the header slid up underneath the notice
 * and the top of the church name was covered.
 *
 * A ResizeObserver is the honest way to do this: it re-measures on wrap, on font
 * load and on rotation, instead of hard-coding an answer that can only be right at
 * one width. It writes to the document element so that portalled and fixed
 * descendants — the header and the drawer — read the same value.
 */
export function PreviewBarMetrics() {
  useEffect(() => {
    const root = document.documentElement;
    const notice = document.querySelector<HTMLElement>(".preview-notice");

    /*
     * `--header-hook-h` is the amount the header's own surface is pulled up over
     * the notice — but only once the notice is pinned (the page is scrolled).
     *
     * The notice is `sticky top-0` while the header is `fixed` beneath it. Once
     * the page scrolls, the notice sticks at the viewport top and the header
     * covers it; the notice's height is fractional (36.0625px), and rounding it
     * for the header's offset leaves a sliver of the lighter notice showing along
     * the top edge. Pulling the header's opaque surface up by that sliver closes
     * it, so the two read as one continuous band instead of two surfaces meeting.
     *
     * At the top of the page the notice is in normal flow and nothing needs to be
     * covered, so the hook is 0 — the resting position stays exactly as it was and
     * no extra height is added to the header.
     */
    const apply = () => {
      const h = notice ? notice.getBoundingClientRect().height : 0;
      // A sticky element reports its border-box height; round up so a fractional
      // layout height can never leave a half-pixel gap above the header.
      root.style.setProperty("--preview-bar-h", `${Math.ceil(h)}px`);

      /*
       * The notice's height is fractional (36.0625px at 1440, 67.6875px at 390),
       * but the header has to be offset by a whole pixel. At rest that rounding
       * left the header starting at 37 while the notice ended at 36.06 — a visible
       * 0.94px line of live page showing between two surfaces that are supposed to
       * be continuous, and the same line showed again when scrolled.
       *
       * Pulling the header's opaque surface up by exactly the rounding residue
       * makes its top edge land on the notice's bottom edge, at every width, in
       * both states. It is not conditional on scrolling: the gap exists at rest
       * too, and this is the amount that closes it without ever covering a pixel
       * of the notice itself.
       */
      const residue = notice ? Math.max(0, Math.ceil(h) - h) : 0;
      root.style.setProperty("--header-hook-h", `${residue.toFixed(3)}px`);
    };

    apply();

    const observer = new ResizeObserver(apply);
    if (notice) observer.observe(notice);
    window.addEventListener("scroll", apply, { passive: true });
    window.addEventListener("resize", apply);
    window.addEventListener("orientationchange", apply);

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", apply);
      window.removeEventListener("resize", apply);
      window.removeEventListener("orientationchange", apply);
    };
  }, []);

  return null;
}
