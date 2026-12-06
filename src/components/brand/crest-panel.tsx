import { LogoMark } from "@/components/brand/logo";
import { CHURCH } from "@/lib/church";

/**
 * The typographic crest.
 *
 * The fallback when no portrait is available — for instance a build run without
 * `OECI_PREVIEW_PHOTOGRAPHS=1`. It is a designed object, not a blank box:
 * engraved-style rules, the official mark, the office, the name and the motto —
 * enough to hold the composition without pretending to be a photograph, and
 * without inventing a person.
 *
 * Sizes are driven by the `size` prop rather than by leftover space, so the
 * same component reads correctly in a narrow About column and in a wide
 * homepage slot.
 */
export function CrestPanel({
  size = "lg",
  className = "",
}: {
  size?: "lg" | "md" | "sm";
  className?: string;
}) {
  const scale = {
    lg: { mark: 78, gap: "gap-7", pad: "px-8 py-12", name: "text-[26px]", rule: "w-14", sub: "text-[11.5px]" },
    md: { mark: 58, gap: "gap-5", pad: "px-6 py-9", name: "text-[19px]", rule: "w-11", sub: "text-[10.5px]" },
    sm: { mark: 42, gap: "gap-4", pad: "px-5 py-7", name: "text-[15px]", rule: "w-9", sub: "text-[10px]" },
  }[size];

  return (
    <div
      className={[
        "relative isolate flex h-full w-full flex-col items-center justify-center overflow-hidden bg-ink text-center",
        scale.pad,
        scale.gap,
        className,
      ].join(" ")}
    >
      {/* Gold wash — now on the correct token, so it actually renders. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 opacity-[0.22]"
        style={{
          backgroundImage:
            "radial-gradient(circle at 50% 32%, var(--color-gold) 0%, transparent 62%)",
        }}
      />
      {/* Engraved double rule frame. */}
      <div aria-hidden className="pointer-events-none absolute inset-3 rounded-[16px] border border-white/[0.08]" />
      <div aria-hidden className="pointer-events-none absolute inset-[14px] rounded-[13px] border border-white/[0.04]" />

      <LogoMark size={scale.mark} className="text-gold-soft" decorative />

      <div className="flex flex-col items-center">
        <p className="text-[9.5px] font-semibold uppercase tracking-[0.34em] text-gold-soft">
          {CHURCH.headPastor.title}
        </p>
        <p className={`mt-3 font-display leading-[1.15] text-white ${scale.name}`}>
          {CHURCH.headPastor.name}
        </p>
      </div>

      <span aria-hidden className={`h-px ${scale.rule} bg-gold/40`} />

      <div className="flex flex-col items-center">
        <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-[#e4ce9b]">
          {CHURCH.motto}
        </p>
        <p className={`mt-2.5 max-w-[24ch] text-white/55 ${scale.sub}`}>{CHURCH.name}</p>
      </div>
    </div>
  );
}
