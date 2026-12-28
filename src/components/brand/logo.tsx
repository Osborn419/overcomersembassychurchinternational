/**
 * Brand marks.
 *
 * There is exactly ONE mark: the church's own official symbol — two facing
 * crescents, the right one raised, that together form an offset "O". It is the
 * artwork the church supplied, on the same proportions, drawn as vector
 * geometry instead of a traced pixel outline. `scripts/build-brand-assets.mjs`
 * documents the measurements it was rebuilt from, and generates every raster
 * icon from the same two arcs.
 *
 * How the colour adapts:
 *   The mark is inlined with `stroke: currentColor`, so it simply inherits the
 *   text colour of whatever it sits in — white on the dark navy header and
 *   footer, near-black on light surfaces, brand gold on the crest panel. There
 *   is no `tone` prop and no dark tile: the vector has no background at all, so
 *   nothing needs to be covered up.
 *
 * Proportions: every use sizes the mark by HEIGHT only and derives the width
 * from the measured aspect ratio below. `preserveAspectRatio` is left at its
 * default (xMidYMid meet), so the mark can never be stretched.
 */

/** Native aspect ratio of the mark's ink box (width / height). */
export const MARK_ASPECT = 31.2 / 67.2;

/** The mark's own coordinate space — the tight ink box, no built-in margin. */
const MARK_VIEWBOX = "44.4 26.4 31.2 67.2";

/** Rendered width for a given height, keeping the official proportions. */
export function markWidth(height: number): number {
  return Math.round(height * MARK_ASPECT * 100) / 100;
}

/** The two crescents, as path data shared by every renderer. */
export const MARK_PATHS = [
  "M59.489 87.513A8 25.5 0 1 1 59.489 37.287",
  "M60.511 32.487A8 25.5 0 1 1 60.511 82.713",
] as const;

type LogoMarkProps = {
  /** Rendered mark height in px. Width is derived from the ink-box ratio. */
  size?: number;
  className?: string;
  /**
   * Set when a visible text label sits beside the mark (the header lockup).
   * The mark then becomes decorative so the control's accessible name is the
   * visible words, satisfying WCAG 2.5.3 "Label in Name".
   */
  decorative?: boolean;
};

/**
 * The official mark, inline and transparent.
 *
 * Inlining (rather than <img src>) is deliberate: it lets the mark inherit
 * `currentColor`, so one asset serves both themes correctly, and it removes a
 * network request from the header on every page.
 */
export function LogoMark({ size = 40, className = "", decorative = false }: LogoMarkProps) {
  return (
    <svg
      viewBox={MARK_VIEWBOX}
      width={markWidth(size)}
      height={size}
      role={decorative ? "presentation" : "img"}
      aria-label={decorative ? undefined : "Overcomers Embassy Church International"}
      aria-hidden={decorative || undefined}
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={10.2}
      strokeLinecap="round"
      xmlns="http://www.w3.org/2000/svg"
      style={{ display: "block", flexShrink: 0 }}
    >
      {MARK_PATHS.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/**
 * Horizontal lock-up: mark + wordmark. Used in the site header, the auth panel and
 * the footer.
 */
export function LogoLockup({
  compact = false,
  tone = "inherit",
  className = "",
}: {
  compact?: boolean;
  /** "inherit" follows the surrounding text colour; "light"/"dark" force a tone. */
  tone?: "inherit" | "light" | "dark";
  className?: string;
}) {
  const color =
    tone === "light" ? "#FFFFFF" : tone === "dark" ? "#0B1428" : "currentColor";
  return (
    <span
      className={`inline-flex items-center gap-2.5 ${className}`}
      style={{ color: tone === "inherit" ? undefined : color }}
    >
      <LogoMark size={compact ? 28 : 34} decorative />
      <span className="flex flex-col leading-none">
        <span className="font-display text-[15px] font-semibold tracking-tight">
          Overcomers Embassy
        </span>
        <span className="mt-1 text-[9.5px] font-medium uppercase tracking-[0.28em] opacity-60">
          Church International
        </span>
      </span>
    </span>
  );
}
