"use client";

import Link from "next/link";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Avatar } from "@/components/ui";
import { badgeLabel, badgeText } from "@/lib/nav-badge";

export interface NavItem {
  href: string;
  label: string;
  description?: string;
  badge?: number;
  icon: "home" | "book" | "chart" | "award" | "calendar" | "bell" | "heart" | "user" | "users" | "shield" | "settings" | "list" | "map" | "graduation" | "mail" | "activity" | "trophy";
}

const ICONS: Record<NavItem["icon"], string> = {
  home: "M3 10.5 12 3l9 7.5M6 9.5V21h12V9.5",
  book: "M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5V5.5ZM8 7h8M8 11h6",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  award: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM8.5 14 7 22l5-2.5L17 22l-1.5-8",
  calendar: "M4 7h16v13H4V7ZM8 3v4M16 3v4M4 11h16",
  bell: "M6 9a6 6 0 1 1 12 0c0 4 1.5 5.5 1.5 5.5h-15S6 13 6 9ZM10 19a2 2 0 0 0 4 0",
  heart: "M12 20s-7-4.35-7-9a4 4 0 0 1 7-2.65A4 4 0 0 1 19 11c0 4.65-7 9-7 9Z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c0-3.5 3.6-6 8-6s8 2.5 8 6",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21c0-3 2.7-5 7-5s7 2 7 5M17 4.5a3.5 3.5 0 0 1 0 7M18 16c2.5.6 4 2.3 4 5",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3Z",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 15a7.6 7.6 0 0 0 .1-1 7.6 7.6 0 0 0-.1-1l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-1.7-1l-.4-2.5h-4l-.4 2.5a7.5 7.5 0 0 0-1.7 1l-2.4-1-2 3.4L4.5 13a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.5 7.5 0 0 0 1.7-1l2.4 1 2-3.4-2.1-1.6Z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  map: "M9 3 3 5.5v15L9 18l6 3 6-2.5v-15L15 6 9 3ZM9 3v15M15 6v15",
  graduation: "M2 9l10-5 10 5-10 5L2 9ZM6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5",
  mail: "M3 6h18v12H3V6ZM3 7l9 6 9-6",
  activity: "M3 12h4l2.5-7 5 14L17 12h4",
  trophy: "M8 4h8v5a4 4 0 0 1-8 0V4ZM8 5H5v2a3 3 0 0 0 3 3M16 5h3v2a3 3 0 0 1-3 3M12 13v4M9 21h6l-.5-4h-5L9 21Z",
};

export function NavIcon({ name, size = 17 }: { name: NavItem["icon"]; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="shrink-0"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

export function AreaShell({
  items,
  title,
  subtitle,
  user,
  children,
  homeHref = "/",
  footer,
}: {
  items: NavItem[];
  title: string;
  subtitle?: string;
  user: { name: string; email: string; roleLabel: string };
  children: React.ReactNode;
  homeHref?: string;
  footer?: React.ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const isActive = (href: string) =>
    href === pathname || (href !== "/portal" && href !== "/admin" && pathname.startsWith(href));

  return (
    <div className="min-h-svh bg-canvas lg:grid lg:grid-cols-[264px_1fr]">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[264px] flex-col border-r border-rule bg-surface transition-transform lg:static lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center gap-2.5 border-b border-rule px-5 py-4">
          <Link href={homeHref} className="text-[13px] font-semibold text-fg">
            Overcomers Embassy
          </Link>
          <span className="rounded-full bg-subtle px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
            {title}
          </span>
        </div>

        <nav aria-label={title} className="flex-1 overflow-y-auto px-3 py-4">
          <ul className="space-y-0.5">
            {items.map((item) => {
              const active = isActive(item.href);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
                      active ? "bg-accent text-accent-fg" : "text-muted hover:bg-subtle hover:text-fg"
                    }`}
                  >
                    <NavIcon name={item.icon} />
                    <span className="flex-1">{item.label}</span>
                    {badgeText(item.badge) ? (
                      <span
                        /* Gold-on-gold: the active badge sits on the accent pill, so it
                           tints with the accent foreground token in both themes. */
                        className={`min-w-[1.25rem] rounded-full px-1.5 py-0.5 text-center text-[10px] font-bold tabular-nums ${
                          active
                            ? "bg-[color-mix(in_oklab,var(--t-accent-fg)_25%,transparent)] text-accent-fg"
                            : "bg-gold/20 text-gold-deep"
                        }`}
                        aria-label={badgeLabel(item.badge) ?? undefined}
                      >
                        {badgeText(item.badge)}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
          {footer && <div className="mt-6 border-t border-rule pt-4">{footer}</div>}
        </nav>

        <div className="border-t border-rule p-3">
          <div className="flex items-center gap-2.5 rounded-lg px-2 py-2">
            <Avatar name={user.name} size={34} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12.5px] font-semibold text-fg">{user.name}</p>
              <p className="truncate text-[10.5px] text-muted">{user.roleLabel}</p>
            </div>
          </div>
        </div>
      </aside>

      {open && (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 bg-ink/40 lg:hidden"
        />
      )}

      {/* Main */}
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-rule bg-surface/95 px-4 py-3 backdrop-blur lg:hidden">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Open menu"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-rule bg-surface"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M3.5 7h17M3.5 12h17M3.5 17h17" strokeLinecap="round" />
            </svg>
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-fg">{title}</p>
            {subtitle && <p className="truncate text-[10.5px] text-muted">{subtitle}</p>}
          </div>
          <Link href="/" className="text-[11.5px] font-medium text-muted">
            Site
          </Link>
        </header>

        <header className="hidden border-b border-rule bg-surface/85 px-8 py-3 backdrop-blur lg:block">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[13px] font-semibold text-fg">{title}</p>
              {subtitle && <p className="text-[11.5px] text-muted">{subtitle}</p>}
            </div>
            <div className="flex items-center gap-4">
              <Link href="/" className="text-[11.5px] font-medium text-muted hover:text-fg">
                View website
              </Link>
              <Link
                href="/account/password"
                className="text-[11.5px] font-medium text-muted hover:text-fg"
              >
                Security
              </Link>
            </div>
            <ThemeToggle className="ml-auto" />
      </div>
        </header>

        <main id="main" className="px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
