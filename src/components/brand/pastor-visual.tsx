import { PastorPortrait } from "@/components/brand/pastor-portrait";
import { CrestPanel } from "@/components/brand/crest-panel";
import { portraitFor, type PORTRAITS } from "@/lib/portraits";

/**
 * One call site, two states.
 *
 * When publication permission exists the genuine photograph is rendered.
 * Until then the typographic crest fills the same frame at the same aspect
 * ratio, so swapping between them changes no layout at all — no reflow, no
 * jump, no page redesign on the day permission arrives.
 */
export function PastorVisual({
  slot,
  size = "lg",
  aspect = "aspect-[3/4]",
  sizes,
  priority = false,
  className = "",
    rounded = "rounded-[22px]",
    compact = false,
  }: {
  slot: keyof typeof PORTRAITS;
  size?: "lg" | "md" | "sm";
  aspect?: string;
  sizes?: string;
  priority?: boolean;
  className?: string;
  rounded?: string;
  compact?: boolean;
}) {
  const portrait = portraitFor(slot);

  if (portrait) {
    return (
      <PastorPortrait
        portrait={portrait}
        aspect={aspect}
        sizes={sizes}
        priority={priority}
        compact={compact}
        className={`${rounded} ${className}`}
      />
    );
  }

  return (
    <div className={`overflow-hidden border border-line ${rounded} ${className}`}>
      <div className={`${aspect} w-full`}>
        <CrestPanel size={size} />
      </div>
    </div>
  );
}
