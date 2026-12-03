/**
 * LogoMark — the official white abstract symbol of Overcomers Embassy Church
 * International, reconstructed as a resolution-independent SVG from the
 * supplied reference.
 *
 * The mark keeps the reference's composition and proportions (100:130):
 *   • a rising central flame/petal (the upward call — "WE ARE ON TOP")
 *   • two ascending side petals forming a crown
 *   • an embracing arc beneath — the open doors of the Embassy
 *   • a gold lozenge at the apex
 *
 * Only the geometric reconstruction is ours. The church's high-resolution
 * original must replace this asset before final production — the supplied
 * image is a cropped reference. See PENDING_VERIFICATION.logo.
 */
export function LogoMark({
  size = 40,
  tone = "light",
  withAccent = true,
  className = "",
  title = "Overcomers Embassy Church International",
}: {
  /** Rendered height in px; width follows the mark's native aspect ratio (100:130). */
  size?: number;
  /** "light" = white mark on dark surfaces, "dark" = ink mark on light surfaces. */
  tone?: "light" | "dark";
  withAccent?: boolean;
  className?: string;
  title?: string;
}) {
  const fill = tone === "light" ? "#FFFFFF" : "#0B1428";
  const accent = "#C8A45C";
  const width = Math.round(size * 0.77);

  return (
    <svg
      width={width}
      height={size}
      viewBox="0 0 100 130"
      role="img"
      aria-label={title}
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <path id="oeci-petal" d="M0,-50 C 9,-32 12,-2 0,50 C -12,-2 -9,-32 0,-50 Z" />
      </defs>
      <g fill={fill}>
        <use href="#oeci-petal" transform="translate(43,78) rotate(-27) scale(0.60)" opacity="0.92" />
        <use href="#oeci-petal" transform="translate(57,78) rotate(27) scale(0.60)" opacity="0.92" />
        <use href="#oeci-petal" transform="translate(50,66) scale(0.94)" />
        <path
          d="M18 92 C 28 111, 72 111, 82 92"
          fill="none"
          stroke={fill}
          strokeWidth="6"
          strokeLinecap="round"
        />
      </g>
      {withAccent && <path d="M50 0 l4.4 5.6 -4.4 5.6 -4.4 -5.6 Z" fill={accent} />}
    </svg>
  );
}

/** Horizontal lock-up: mark + wordmark used in the site header. */
export function LogoLockup({
  tone = "light",
  compact = false,
}: {
  tone?: "light" | "dark";
  compact?: boolean;
}) {
  const text = tone === "light" ? "text-white" : "text-ink";
  const sub = tone === "light" ? "text-white/60" : "text-stone";
  return (
    <span className="inline-flex items-center gap-3">
      <LogoMark size={compact ? 30 : 38} tone={tone} />
      <span className="flex flex-col leading-none">
        <span className={`font-display text-[15px] font-semibold tracking-tight ${text}`}>
          Overcomers Embassy
        </span>
        <span className={`mt-1 text-[9.5px] font-medium uppercase tracking-[0.28em] ${sub}`}>
          Church International
        </span>
      </span>
    </span>
  );
}
