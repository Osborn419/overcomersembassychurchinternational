"use client";

import Link from "next/link";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LogoLockup } from "@/components/brand/logo";
import { NAVIGATION } from "@/lib/church";

interface HeaderProps {
  viewer: { name: string; role: string; isAdmin: boolean } | null;
  /** Transparent header over the dark hero (homepage only). */
  overlay?: boolean;
}

export function SiteHeader({ viewer, overlay = false }: HeaderProps) {
  /**
   * The drawer is portalled to <body>.
   *
   * The header carries `backdrop-blur`, and a backdrop-filter makes the header
   * a containing block for fixed descendants. Left inside the header, the
   * `fixed inset-*` drawer resolved against the 76px header box and collapsed
   * into a sliver behind the page content. A portal takes it out of that
   * containing block so `top/bottom` are measured against the viewport again.
   */
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  /*
   * The drawer is a modal dialog, not just a panel that appears.
   *
   * Opening it moves focus to its first control; Tab wraps inside it (so a
   * keyboard user can never tab into the page behind it); Escape closes it and
   * returns focus to the menu button that opened it. Without these three
   * behaviours the drawer was usable only with a pointer: focus stayed on the
   * closed-over page, Escape did nothing, and the only way out was to click.
   */
  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const drawer = document.getElementById("mobile-nav");
    drawer
      ?.querySelector<HTMLElement>("a[href], button:not([disabled])")
      ?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab" || !drawer) return;
      const focusables = Array.from(
        drawer.querySelectorAll<HTMLElement>("a[href], button:not([disabled])"),
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const current = document.activeElement;
      if (event.shiftKey && current === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      (previouslyFocused ?? menuButtonRef.current)?.focus();
    };
  }, [open]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  /**
   * Hide on scroll down, reveal on scroll up.
   *
   * The header stays `fixed` so it can be revealed without a scroll jump, but it
   * does not sit on the page permanently: scrolling down slides it out of view by
   * its own height (plus the preview bar it is offset by, so no sliver is left
   * showing), and the first upward movement brings it straight back. At the very
   * top of the page it is always in its original position, which is what a visitor
   * expects when they scroll back to the beginning.
   *
   * Three details keep it steady rather than twitchy:
   *
   *   · A movement threshold. Trackpad inertia and elastic scrolling emit
   *     alternating one- or two-pixel deltas while the page is still travelling
   *     one way; acting on every delta made the bar flicker. 8px of committed
   *     movement is a direction change, anything less is noise.
   *   · Reads are batched into an animation frame, so a fast flick is one state
   *     update per painted frame instead of one per scroll event.
   *   · An open drawer forces the header visible. The drawer is portalled to
   *     <body> and anchored beneath the header, so hiding the header while the
   *     menu is open would leave the close button unreachable.
   */
  useEffect(() => {
    const REVEAL_AT_TOP = 8; // "at the top" — reveal unconditionally
    const THRESHOLD = 8; // px of committed movement before a direction counts

    let lastY = window.scrollY;
    let frame = 0;

    const evaluate = () => {
      frame = 0;
      const y = Math.max(0, window.scrollY);
      const delta = y - lastY;

      if (y <= REVEAL_AT_TOP) {
        // The visitor is back at the top: the header belongs in its normal place.
        setHidden(false);
        lastY = y;
        return;
      }
      if (Math.abs(delta) < THRESHOLD) return; // not yet a committed direction

      // Never hide the bar while it is still level with the top of the page —
      // an 8px scroll should not make the navigation vanish.
      setHidden(delta > 0);
      lastY = y;
    };

    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(evaluate);
    };

    lastY = window.scrollY;
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    setOpen(false);
    // A new page starts at the top, so the header must not stay hidden across a
    // navigation — otherwise the next page opens without its navigation.
    setHidden(false);
  }, [pathname]);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  /*
   * The header is an opaque surface, never frosted glass.
   *
   * It used to carry `backdrop-blur`, which is the usual cause of a bar that
   * reads as a floating pane: whatever passes underneath shows through it, so
   * the bar looks like a window laid on the page rather than a band belonging to
   * it. The blur was there for the transparent-over-hero variant, and that
   * variant is never enabled — no layout passes `overlay` — so it was costing
   * legibility for nothing. `is-solid` now paints the page canvas at full
   * strength, which is what makes the header continue the page instead of
   * hovering above it.
   */
  const solid = !overlay || scrolled || open;

  return (
    <header
      className={`site-header fixed inset-x-0 top-0 z-50 transition-[transform,background-color,border-color] duration-300 ease-out will-change-transform ${
        solid ? "is-solid" : "is-transparent on-hero"
      }`}
      style={{
        height: "var(--header-h)",
        top: "var(--preview-bar-h, 0px)",
        /*
         * Why the extra `--header-hook-h`, given the box is already positioned
         * beneath the notice: when the page is scrolled the notice is sticky
         * *behind* the header, and rounding on its fractional height (36.0625px)
         * leaves a hairline of it showing along the top edge — a stray light seam
         * between two surfaces that are meant to be continuous. The header's own
         * opaque background is pulled up to cover that hairline. The value is 0
         * at the top of the page, so the resting position is untouched and no
         * extra height is introduced.
         *
         * Sliding away translates by the hook plus the full stacked height: the
         * box starts higher and must clear the preview bar it sits beneath, or a
         * strip of it would remain pinned at the very top of the screen.
         */
        marginTop: "calc(-1 * var(--header-hook-h, 0px))",
        transform: hidden && !open
          ? "translate3d(0, calc(-1 * (var(--header-h) + var(--header-hook-h, 0px) + var(--preview-bar-h, 0px))), 0)"
          : "translate3d(0, 0, 0)",
      }}
      /*
       * While slid away the bar is off-screen and must not be reachable by a
       * screen reader or by Tab — otherwise a keyboard user lands on an invisible
       * "Home" link. `inert` covers the whole subtree, and the portalled drawer
       * escapes it because a portal renders into <body>, not into this header.
       * It is only ever set while the drawer is closed, so the drawer can never
       * be swallowed by it.
       */
      {...(hidden && !open ? { inert: true, "aria-hidden": true as const } : {})}
    >
      <div className="container-page flex h-full min-w-0 items-center justify-between gap-4">
        {/*
          Branding stays `shrink-0`: it must never be squeezed, and the nav
          relies on it not being. Clearance for the narrow desktop band is
          bought by the label padding above, not by truncating the lockup.
        */}
        <Link href="/" className="shrink-0">
          <LogoLockup compact className="site-header-brand" />
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-0 nav:flex nav:gap-0.5">
          {NAVIGATION.primary.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`whitespace-nowrap rounded-full px-2 py-2 text-[13px] font-medium transition-colors ${
                  active ? "header-link is-active" : "header-link"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden shrink-0 items-center gap-1.5 nav:flex nav:gap-2">
          <ThemeToggle showLabels={false} className="mr-1" />
          {viewer ? (
            <>
              {viewer.isAdmin && (
                <Link
                  href="/admin"
                  className="header-link whitespace-nowrap rounded-full px-2.5 py-2 text-[13px] font-medium"
                >
                  Admin
                </Link>
              )}
              <Link href="/portal" className="btn btn-sm btn-primary">
                {viewer.name.split(" ")[0]}&rsquo;s Portal
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="header-link whitespace-nowrap rounded-full px-2.5 py-2 text-[13px] font-medium"
              >
                Sign in
              </Link>
              {/*
                The bar is capped by the 1200px page container, so its inner
                width stops growing at 1136px. The long "Join the Embassy"
                label added 85px there and pushed the cluster past the
                container, which is what made the header scroll sideways on
                wide screens. One short label at every width keeps the row
                inside its box; the destination is unchanged.
              */}
              <Link href="/register" className="btn btn-sm btn-primary whitespace-nowrap">
                Join
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          ref={menuButtonRef}
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="mobile-nav"
          className="site-header-icon flex h-11 w-11 shrink-0 items-center justify-center rounded-full nav:hidden"
        >
          <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
            {open ? (
              <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
            ) : (
              <path d="M3.5 7h17M3.5 12h17M3.5 17h17" strokeLinecap="round" />
            )}
          </svg>
        </button>
      </div>

      {open && mounted && createPortal(
        <div
          id="mobile-nav"
          role="dialog"
          aria-modal="true"
          aria-label="Site menu"
          className="fixed inset-x-0 bottom-0 top-0 z-40 overflow-y-auto bg-band px-5 pb-10 pt-[calc(var(--header-h)+var(--preview-bar-h,0px)+1rem)] text-band-fg nav:hidden"
        >
          <div className="mb-5 flex items-center justify-between border-b border-[color:var(--t-band-rule)] pb-5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.22em] text-band-muted">
              Theme
            </span>
            <ThemeToggle />
          </div>
          <nav aria-label="Mobile" className="flex flex-col">
            {NAVIGATION.primary.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="border-b border-[color:var(--t-band-rule)] py-4 font-display text-lg text-band-fg"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="mt-6 flex flex-col gap-2">
            {viewer ? (
              <>
                {viewer.isAdmin && (
                  <Link href="/admin" className="btn btn-ghost-light w-full">
                    Administration
                  </Link>
                )}
                <Link href="/portal" className="btn btn-primary w-full">
                  Go to my portal
                </Link>
              </>
            ) : (
              <>
                <Link href="/register" className="btn btn-primary w-full">
                  <span className="2xl:hidden">Join</span><span className="hidden 2xl:inline">Join the Embassy</span>
                </Link>
                <Link href="/login" className="btn btn-ghost-light w-full">
                  Member sign in
                </Link>
              </>
            )}
            </div>
          </div>,
          document.body,
        )}
      </header>
  );
}
