"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LogoLockup } from "@/components/brand/logo";
import { NAVIGATION } from "@/lib/church";

interface HeaderProps {
  viewer: { name: string; role: string; isAdmin: boolean } | null;
  /** Transparent header over the dark hero (homepage only). */
  overlay?: boolean;
}

export function SiteHeader({ viewer, overlay = false }: HeaderProps) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const solid = !overlay || scrolled || open;

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-colors duration-300 ${
        solid
          ? "border-b border-white/10 bg-[#070B16]/95 backdrop-blur-md"
          : "bg-gradient-to-b from-black/45 to-transparent"
      }`}
      style={{ height: "var(--header-h)" }}
    >
      <div className="container-page flex h-full items-center justify-between gap-4">
        <Link href="/" aria-label="Overcomers Embassy Church International — home" className="shrink-0">
          <LogoLockup tone="light" compact />
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-0.5 lg:flex">
          {NAVIGATION.primary.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-full px-3 py-2 text-[13px] font-medium transition-colors ${
                  active ? "text-gold-soft" : "text-white/75 hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          {viewer ? (
            <>
              {viewer.isAdmin && (
                <Link
                  href="/admin"
                  className="rounded-full px-3 py-2 text-[13px] font-medium text-white/70 hover:text-white"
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
                className="rounded-full px-3 py-2 text-[13px] font-medium text-white/75 hover:text-white"
              >
                Sign in
              </Link>
              <Link href="/register" className="btn btn-sm btn-primary">
                Join the Embassy
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="mobile-nav"
          className="flex h-11 w-11 items-center justify-center rounded-full text-white lg:hidden"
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

      {open && (
        <div
          id="mobile-nav"
          className="fixed inset-x-0 bottom-0 top-[var(--header-h)] overflow-y-auto bg-[#070B16] px-5 pb-10 pt-4 lg:hidden"
        >
          <nav aria-label="Mobile" className="flex flex-col">
            {NAVIGATION.primary.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="border-b border-white/10 py-4 font-display text-lg text-white"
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
                  Join the Embassy
                </Link>
                <Link href="/login" className="btn btn-ghost-light w-full">
                  Member sign in
                </Link>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
