import Link from "next/link";
import type { ReactNode } from "react";

/* Shared, server-renderable UI primitives. Small on purpose: fast on slow networks. */

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "gold" | "ink" | "pending" | "success" | "warn";
}) {
  const tones: Record<string, string> = {
    neutral: "bg-white text-stone border-line",
    gold: "bg-[color-mix(in_oklab,var(--color-gold)_14%,white)] text-[var(--color-gold-deep)] border-[color-mix(in_oklab,var(--color-gold)_50%,white)]",
    ink: "bg-ink text-mist border-ink",
    pending:
      "bg-amber-50 text-amber-900 border-amber-200",
    success: "bg-emerald-50 text-emerald-900 border-emerald-200",
    warn: "bg-rose-50 text-rose-900 border-rose-200",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wide ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function PendingBadge({ label = "Awaiting confirmation" }: { label?: string }) {
  return (
    <Badge tone="pending">
      <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full bg-amber-500" />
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
        <p className={`eyebrow mb-3 ${light ? "text-gold-soft" : ""}`}>{eyebrow}</p>
      )}
      <h2
        className={`text-[1.75rem] leading-[1.15] sm:text-[2.125rem] ${
          light ? "text-white" : "text-ink"
        }`}
      >
        {title}
      </h2>
      {intro && (
        <p className={`mt-4 text-[0.9375rem] leading-relaxed ${light ? "text-white/70" : "text-stone"}`}>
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
      <div
        aria-hidden
        className="mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-line bg-mist text-gold-deep"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M12 3v18M3 12h18" strokeLinecap="round" />
        </svg>
      </div>
      <h3 className="text-lg text-ink">{title}</h3>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-stone">{body}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

/** Honest placeholder panel for unverified church information. */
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
      className={`rounded-[14px] border border-dashed border-[color-mix(in_oklab,var(--color-gold)_55%,white)] bg-[color-mix(in_oklab,var(--color-gold)_7%,white)] ${
        compact ? "p-4" : "p-6"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <PendingBadge />
        <span className="text-sm font-semibold text-ink">{subject}</span>
      </div>
      <p className="mt-2 text-[13px] leading-relaxed text-stone">{needs}</p>
      <p className="mt-2 text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--color-gold-deep)]">
        No information is displayed until the church confirms it
      </p>
    </div>
  );
}

export function Stat({ value, label, hint }: { value: ReactNode; label: string; hint?: string }) {
  return (
    <div>
      <div className="font-display text-3xl text-ink">{value}</div>
      <div className="mt-1 text-[13px] font-medium text-stone">{label}</div>
      {hint && <div className="mt-0.5 text-[11px] text-stone/70">{hint}</div>}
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
    info: "border-sky-200 bg-sky-50 text-sky-950",
    success: "border-emerald-200 bg-emerald-50 text-emerald-950",
    error: "border-rose-200 bg-rose-50 text-rose-950",
    warning: "border-amber-200 bg-amber-50 text-amber-950",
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
        <div className="mb-1.5 flex items-center justify-between text-[12px] text-stone">
          <span>{label}</span>
          <span className="font-semibold text-ink">{clamped}%</span>
        </div>
      )}
      <div
        className="h-2 w-full overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--color-line)_60%,white)]"
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? "Progress"}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-[var(--color-gold-deep)] to-[var(--color-gold)] transition-[width] duration-500"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
