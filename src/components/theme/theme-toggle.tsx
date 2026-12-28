"use client";

/**
 * Theme selector: System / Light / Dark.
 *
 * Rendered as a radiogroup rather than a <select> so it works identically
 * with a keyboard, a screen reader and a thumb on a phone, and so the
 * current choice is visible without opening anything.
 */

import { useTheme, type ThemeChoice } from "./theme-provider";

const OPTIONS: { value: ThemeChoice; label: string; icon: React.ReactNode }[] = [
  {
    value: "system",
    label: "System",
    icon: (
      <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden>
        <rect x="1.6" y="2.4" width="12.8" height="8.6" rx="1.4" stroke="currentColor" strokeWidth="1.3" />
        <path d="M5.2 13.6h5.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    value: "light",
    label: "Light",
    icon: (
      <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden>
        <circle cx="8" cy="8" r="3.1" stroke="currentColor" strokeWidth="1.3" />
        <path
          d="M8 1.4v1.5M8 13.1v1.5M1.4 8h1.5M13.1 8h1.5M3.3 3.3l1.1 1.1M11.6 11.6l1.1 1.1M12.7 3.3l-1.1 1.1M4.4 11.6l-1.1 1.1"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    value: "dark",
    label: "Dark",
    icon: (
      <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden>
        <path
          d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8Z"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
];

export function ThemeToggle({
  variant = "inline",
  showLabels,
  onDark = false,
  className = "",
}: {
  /** `inline` for header/portal toolbars, `stacked` for menus and footers. */
  variant?: "inline" | "stacked";
  /**
   * Whether the three options spell out their names once there is room.
   *
   * The header leaves this off. It used to re-expand at `2xl`, which grew the
   * control from 109px to 221px and pushed the whole right-hand cluster past
   * the 1200px page container — the header then scrolled sideways. Icon-only,
   * with a `title` and `aria-checked` per option, is unambiguous and cannot
   * overflow.
   */
  showLabels?: boolean;
  /**
   * Set when placed on a surface that is dark in every theme (the site header,
   * the footer, the hero). Without it the toggle would use the themed surface
   * colour and disappear against those bands.
   */
  onDark?: boolean;
  className?: string;
}) {
  const { theme, setTheme } = useTheme();

  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className={[
        "inline-flex items-center gap-0.5 rounded-full border p-0.5 backdrop-blur",
        onDark ? "border-band-rule bg-band-soft" : "border-rule bg-surface/80",
        variant === "stacked" ? "flex-col items-stretch rounded-xl" : "",
        className,
      ].join(" ")}
    >
      {OPTIONS.map((option) => {
        const active = theme === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${option.label} theme`}
            title={`${option.label} theme`}
            onClick={() => setTheme(option.value)}
            className={[
              "inline-flex items-center gap-1.5 rounded-full px-2 py-1.5 text-[11.5px] font-medium xl:px-2.5",
              "transition-colors duration-150",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--t-accent)]",
              active
                ? onDark
                  ? "bg-fg text-canvas shadow-sm"
                  : "bg-fg text-surface shadow-sm"
                : onDark
                  ? "text-band-muted hover:text-band-fg hover:bg-band-fg/10"
                  : "text-muted hover:text-fg hover:bg-subtle",
            ].join(" ")}
          >
            {option.icon}
            {/* `stacked` menus and footers always name their options. Inline
                toolbars hide the names below 2xl, and the site header passes
                `showLabels={false}` so the control stays icon-only at every
                width — at 2xl the names pushed the bar past its container. */}
            {variant === "stacked" ? (
              <span>{option.label}</span>
            ) : showLabels === false ? null : (
              <span className="hidden 2xl:inline">{option.label}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
