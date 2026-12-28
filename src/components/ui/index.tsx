import Link from "next/link";
import type { ReactNode } from "react";
import { LogoMark } from "@/components/brand/logo";

/* Shared, server-renderable UI primitives. Small on purpose: fast on slow networks. */

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "gold" | "ink" | "pending" | "success" | "warn";
}) {
  const tones: Record<string, string> = {
    neutral: "bg-surface text-muted border-rule",
    gold: "bg-[color-mix(in oklab,var(--color-gold) 14%,var(--t-surface))] text-[color:var(--t-accent)] border-[color-mix(in oklab,var(--color-gold) 50%,var(--t-surface))]",
    /* Was `bg-ink text-mist`: a permanently dark chip that read as a dark
       patch in Light mode. The accent pill carries the same "strongest
       emphasis" weight, from the theme's own tokens, in both themes. */
    ink: "bg-accent text-accent-fg border-accent",
    pending:
      "bg-warn-bg text-warn-fg border-warn-bd",
    success: "bg-ok-bg text-ok-fg border-ok-bd",
    warn: "bg-danger-bg text-danger-fg border-danger-bd",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wide ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

/**
 * A neutral accent chip for a value that will be announced in due course.
 *
 * The label must be written in the site's own voice (for example "Confirming
 * the schedule") — it is never a project-management status. The warn tone
 * exists only for genuinely unavoidable "not yet announced" cases and never
 * carries the words "not supplied", "outstanding" or "not implemented".
 */
export function PendingBadge({ label = "Confirming details" }: { label?: string }) {
  return (
    <Badge tone="pending">
      <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full bg-warn-bg0" />
      {label}
    </Badge>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  intro,
  align = "left",
  light = false,
}: {
  eyebrow?: string;
  title: string;
  intro?: ReactNode;
  align?: "left" | "center";
  light?: boolean;
}) {
  return (
    <div className={`${align === "center" ? "mx-auto max-w-2xl text-center" : "max-w-2xl"}`}>
      {eyebrow && (
        <p className={`eyebrow mb-3 ${light ? "text-band-accent" : ""}`}>{eyebrow}</p>
      )}
      <h2
        className={`text-[1.75rem] leading-[1.15] sm:text-[2.125rem] ${
          light ? "text-band-fg" : "text-fg"
        }`}
      >
        {title}
      </h2>
      {intro && (
        <p className={`mt-4 text-[0.9375rem] leading-relaxed ${light ? "text-band-muted" : "text-muted"}`}>
          {intro}
        </p>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="card flex flex-col items-center px-6 py-14 text-center">
      {/*
        The church's own mark, not a generic "+" glyph. An empty state is often
        the first thing a visitor sees in a new section, and a medical-looking
        plus sign in a gold circle read as a missing-image icon.
      */}
      <div
        aria-hidden
        className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-rule bg-subtle text-gold-deep"
      >
        <LogoMark size={22} decorative />
      </div>
      <h2 className="text-lg text-fg">{title}</h2>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">{body}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

/**
 * A professional public-facing notice for information that will be announced
 * in due course.
 *
 * It exists so a missing value is shown as "to be announced" instead of being
 * invented — but it is written in the voice of the public site, never as a
 * project-management status. It must not use the words "not supplied",
 * "outstanding", "not implemented" or "awaiting completion", and it must never
 * imply that something the church already sent is waiting for its sign-off.
 */
export function AwaitingConfirmation({
  subject,
  needs,
  compact = false,
}: {
  subject: string;
  needs: string;
  compact?: boolean;
}) {
  return (
    <div
      className={`rounded-[14px] border border-dashed border-[color-mix(in_oklab,var(--color-gold)_55%,var(--t-rule))] bg-[color-mix(in_oklab,var(--color-gold)_9%,var(--t-surface))] ${
        compact ? "p-4" : "p-6"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="gold">
          <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full bg-[color:var(--t-accent)]" />
          To be announced
        </Badge>
        <span className="text-sm font-semibold text-fg">{subject}</span>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">{needs}</p>
      <p className="mt-2 text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--t-accent)]">
        Announced as soon as it is confirmed
      </p>
    </div>
  );
}

export function Stat({ value, label, hint }: { value: ReactNode; label: string; hint?: string }) {
  return (
    <div>
      <div className="font-display text-3xl text-fg">{value}</div>
      <div className="mt-1 text-[13px] font-medium text-muted">{label}</div>
      {hint && <div className="mt-0.5 text-[11px] text-muted">{hint}</div>}
    </div>
  );
}

export function ButtonLink({
  href,
  children,
  variant = "primary",
  size = "md",
  className = "",
}: {
  href: string;
  children: ReactNode;
  variant?: "primary" | "ink" | "outline" | "ghost-light";
  size?: "md" | "sm";
  className?: string;
}) {
  const variants: Record<string, string> = {
    primary: "btn-primary",
    ink: "btn-ink",
    outline: "btn-outline",
    "ghost-light": "btn-ghost-light",
  };
  return (
    <Link
      href={href}
      className={`btn ${variants[variant]} ${size === "sm" ? "btn-sm" : ""} ${className}`}
    >
      {children}
    </Link>
  );
}

export function Notice({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "success" | "error" | "warning";
  title?: string;
  children: ReactNode;
}) {
  const tones = {
    /* Info used to be hard-coded Tailwind sky colours — a permanently light
       blue box inside Dark pages. It now has real theme tokens like the rest. */
    info: "border-info-bd bg-info-bg text-info-fg",
    success: "border-ok-bd bg-ok-bg text-ok-fg",
    error: "border-danger-bd bg-danger-bg text-danger-fg",
    warning: "border-warn-bd bg-warn-bg text-warn-fg",
  } as const;
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-xl border px-4 py-3 text-sm ${tones[tone]}`}>
      {title && <p className="font-semibold">{title}</p>}
      <div className={title ? "mt-1 leading-relaxed" : "leading-relaxed"}>{children}</div>
    </div>
  );
}

export function Avatar({ name, color, size = 40 }: { name: string; color?: string | null; size?: number }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  const palette = ["#0B1428", "#1F3A5F", "#6B4E1E", "#3E4C3A", "#4A2C3F", "#2C4A4A"];
  const seed = name.charCodeAt(0) + name.length;
  const background = color ?? palette[seed % palette.length];
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background, fontSize: size * 0.36 }}
    >
      {initials || "O"}
    </span>
  );
}

export function ProgressBar({ value, label }: { value: number; label?: string }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div>
      {label && (
        <div className="mb-1.5 flex items-center justify-between text-[12px] text-muted">
          <span>{label}</span>
          <span className="font-semibold text-fg">{clamped}%</span>
        </div>
      )}
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--color-line)_60%,var(--t-surface))]"
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? "Progress"}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-[var(--t-accent)] to-[var(--color-gold)] transition-[width] duration-500"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
