/**
 * Brand marks.
 *
 * There is exactly ONE mark: the church's own official symbol, served from
 * `/brand/oeci-mark.svg`. It is a faithful trace of the artwork the church
 * supplied (two facing crescents forming an offset "O"), with the asymmetric
 * margins of the original file trimmed so the mark is centred and renders at
 * full size. The geometry is never edited here.
 *
 * How the colour adapts:
 *   The SVG is inlined with `fill: currentColor`, so the mark simply inherits the
 *   text colour of whatever it sits in — white on the dark navy header and footer,
 *   near-black on light surfaces. There is no `tone` prop and no dark tile: the
 *   previous `<img>`-based component needed a tile because the supplied PNG had an
 *   opaque near-black background baked into it. The vector has no background at
 *   all, so nothing needs to be covered up.
 *
 * Proportions: every use sizes the mark by HEIGHT only and derives the width from
 * the 47:97 aspect ratio. `preserveAspectRatio` is left at its default
 * (xMidYMid meet), so the mark can never be stretched.
 *
 * The earlier geometric reconstruction ("LegacyLogoMark") has been deleted. It was
 * never the church's logo, and it had been generating the PWA icons and favicons.
 */

/** Native aspect ratio of the official mark's bounding box (width / height). */
export const MARK_ASPECT = 47 / 97;

/** Rendered width for a given height, keeping the official proportions. */
export function markWidth(height: number): number {
  return Math.round(height * MARK_ASPECT * 100) / 100;
}

type LogoMarkProps = {
  /** Rendered mark height in px. Width is derived from the official ratio. */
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
      viewBox="0 0 47 97"
      width={markWidth(size)}
      height={size}
      role={decorative ? "presentation" : "img"}
      aria-label={decorative ? undefined : "Overcomers Embassy Church International"}
      aria-hidden={decorative || undefined}
      className={className}
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      style={{ display: "block", flexShrink: 0 }}
    >
      <path
        fillRule="evenodd"
        d="M24.041 96.718C23.954 96.081 23.756 95.938 22.971 95.938C22.306 95.938 22.293 95.932 21.992 95.488C21.805 95.213 21.669 95.086 21.471 95.001C21.06 94.825 21 94.697 21 93.993C21 93.299 20.949 93.195 20.5 92.977C19.732 92.603 19.732 91.397 20.5 91.023C20.952 90.803 21 90.703 21 89.988C21 89.102 21.101 89 21.983 89C22.679 89 22.767 88.957 23 88.5C23.231 88.047 23.324 88 23.996 87.998C24.677 87.996 24.721 87.975 24.982 87.529C25.082 87.358 25.258 87.162 25.373 87.094C25.643 86.932 25.936 86.638 26.094 86.369C26.169 86.242 26.33 86.103 26.497 86.023C26.95 85.805 27 85.704 27 84.997C27 84.291 27.084 84.129 27.525 83.986C28.055 83.813 28.009 84.764 27.99 74.402C27.98 69.351 27.975 65.04 27.978 64.822C27.986 64.339 28.115 64.135 28.5 64C29.053 63.807 29.017 64.136 28.993 59.397C28.981 57.099 28.974 55.04 28.978 54.822C28.986 54.339 29.115 54.134 29.5 54C29.647 53.948 29.821 53.836 29.885 53.75C30.045 53.535 30.071 8.524 29.911 8.28C29.862 8.205 29.695 8.083 29.54 8.011C29.265 7.881 29.202 7.818 28.92 7.379C28.843 7.261 28.655 7.091 28.5 7C28.345 6.91 28.163 6.743 28.094 6.627C27.934 6.36 27.64 6.066 27.373 5.906C27.258 5.838 27.082 5.642 26.982 5.471C26.721 5.025 26.677 5.004 25.996 5.002C25.324 5 25.231 4.953 25 4.5C24.768 4.046 24.677 4 24 4C23.338 4 23.25 3.954 22.966 3.457C22.904 3.347 22.766 3.217 22.661 3.167C22.555 3.117 22.395 3.041 22.304 3C21.839 2.786 21.932 2.082 22.444 1.928C22.613 1.877 22.767 1.768 22.897 1.605C23.343 1.046 23.311 1.062 23.938 1.063C24.765 1.063 24.952 0.929 25.042 0.273C25.101 -0.159 36.899 -0.159 36.958 0.273C37.047 0.922 37.238 1.062 38.032 1.063C38.668 1.063 38.756 1.101 38.973 1.47C39.249 1.942 39.367 2 40.04 2C40.696 2 40.762 2.034 40.997 2.494C41.122 2.739 41.189 2.802 41.621 3.08C41.739 3.157 41.909 3.345 42 3.5C42.09 3.655 42.257 3.837 42.373 3.906C42.64 4.066 42.934 4.36 43.094 4.627C43.163 4.743 43.345 4.91 43.5 5C43.655 5.09 43.837 5.257 43.906 5.373C44.074 5.653 44.366 5.946 44.605 6.072C44.713 6.128 44.901 6.331 45.023 6.522C45.164 6.744 45.331 6.914 45.482 6.991C45.918 7.213 45.971 7.319 45.953 7.929C45.928 8.758 46.1 9 46.716 9C47 9 47 9 47 15.5C47 22 47 22 46.681 22C46.402 22 46.336 22.026 46.149 22.213C45.936 22.426 45.936 22.426 45.941 33.499C45.946 45.927 45.993 44.775 45.468 45C44.952 45.221 44.995 44.138 45.012 56.609C45.02 62.72 45.027 67.908 45.027 68.139C45.027 68.649 44.898 68.861 44.5 69C43.94 69.196 43.99 68.268 44.01 78.098C44.02 82.874 44.025 86.96 44.022 87.178C44.014 87.661 43.885 87.865 43.5 88C43.053 88.156 42.965 88.338 42.991 89.051C43.052 90.719 43.045 90.752 42.54 90.989C42.265 91.119 42.202 91.182 41.92 91.621C41.843 91.739 41.655 91.909 41.5 92C41.345 92.09 41.163 92.257 41.094 92.373C40.934 92.64 40.64 92.934 40.373 93.094C40.258 93.162 40.082 93.358 39.982 93.529C39.721 93.975 39.677 93.996 38.996 93.998C38.309 94 38.232 94.042 37.968 94.563C37.767 94.961 37.681 95 37.013 95C36.37 95 36.247 95.063 35.973 95.53C35.733 95.939 35.74 95.938 33.998 95.938C32.184 95.938 32.056 95.984 31.964 96.678C31.921 97 31.921 97 28 97C24.079 97 24.079 97 24.041 96.718ZM9.288 88.869C9.196 88.797 9.067 88.631 9 88.5C8.758 88.026 8.679 88 7.5 88C6.32 88 6.242 87.974 5.998 87.496C5.769 87.047 5.675 87 5.004 86.998C4.323 86.996 4.279 86.975 4.018 86.529C3.918 86.358 3.742 86.162 3.627 86.094C3.36 85.934 3.066 85.64 2.906 85.373C2.837 85.257 2.655 85.09 2.5 85C2.323 84.897 2.132 84.705 1.983 84.481C1.831 84.252 1.659 84.081 1.498 83.999C1.322 83.909 1.193 83.772 1.055 83.528C0.836 83.14 0.624 83 0.253 83C0 83 0 83 0 79.5C0 76 0 76 0.319 76C0.598 76 0.664 75.974 0.85 75.787C1.063 75.574 1.063 75.574 1.06 58.999C1.057 43.877 1.066 42.41 1.158 42.27C1.213 42.186 1.381 42.064 1.532 42C2.048 41.778 2.005 42.981 1.988 29.391C1.98 22.731 1.973 17.092 1.973 16.861C1.973 16.351 2.102 16.139 2.5 16C2.947 15.844 3.035 15.662 3.009 14.949C2.948 13.274 2.945 13.283 3.472 13.004C3.651 12.909 3.833 12.753 3.906 12.63C4.065 12.361 4.359 12.067 4.627 11.906C4.743 11.838 4.91 11.655 5 11.5C5.09 11.345 5.257 11.162 5.373 11.094C5.64 10.934 5.934 10.64 6.094 10.373C6.162 10.257 6.345 10.09 6.5 10C6.655 9.91 6.838 9.743 6.906 9.627C7.27 9.018 7.316 9 8.485 9C9.681 9 9.758 8.975 10 8.5C10.27 7.97 10.063 8 13.497 8C16.935 8 16.7 8.035 16.916 7.494C17.176 6.843 17.824 6.843 18.084 7.494C18.29 8.008 18.258 8 20.048 8C22.029 8 22 7.985 22 8.988C22 9.703 22.048 9.803 22.5 10.023C23.276 10.401 23.268 11.587 22.486 11.992C22.275 12.1 22.155 12.221 22.032 12.447C21.749 12.968 21.689 13 21 13C20.323 13 20.232 13.046 20 13.5C19.768 13.954 19.677 14 19 14C18.323 14 18.232 14.046 18 14.5C17.767 14.957 17.679 15 16.983 15C16.388 15 16.359 15.007 16.189 15.177C16.016 15.349 15.866 15.959 15.959 16.109C15.978 16.139 15.998 17.831 16.004 19.869C16.017 24.07 16.05 23.808 15.5 24C14.94 24.196 14.99 23.268 15.01 33.098C15.02 37.874 15.025 41.96 15.022 42.178C15.014 42.661 14.885 42.865 14.5 43C13.944 43.195 13.986 42.664 14.009 49.1C14.019 52.225 14.026 54.96 14.022 55.178C14.014 55.661 13.885 55.865 13.5 56C12.943 56.195 12.997 54.96 12.997 67.5C12.997 80 12.948 78.814 13.475 78.986C13.915 79.129 14 79.291 14 79.99C14 80.696 14.059 80.825 14.469 81C14.73 81.112 14.795 81.178 15.08 81.621C15.157 81.739 15.345 81.909 15.5 82C15.655 82.09 15.838 82.257 15.906 82.373C16.066 82.64 16.36 82.934 16.627 83.094C16.743 83.162 16.91 83.345 17 83.5C17.09 83.655 17.257 83.838 17.373 83.906C17.641 84.067 17.935 84.361 18.094 84.63C18.167 84.753 18.349 84.909 18.528 85.004C19.011 85.259 19.022 85.295 19.022 86.499C19.022 87.711 18.998 87.784 18.515 88.015C18.331 88.103 18.171 88.237 18.094 88.369C17.696 89.046 18.03 89 13.515 89C9.488 89 9.453 88.999 9.288 88.869Z"
      />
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
      <LogoMark size={compact ? 26 : 32} decorative />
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
