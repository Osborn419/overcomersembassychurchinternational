import Image from "next/image";
import { PHOTOGRAPH_CAPTION_SHORT, type Portrait } from "@/lib/portraits";

/**
 * A genuine supplied photograph of the Head Pastor.
 *
 * Deliberate choices:
 *   • `width`/`height` are the file's real pixel dimensions, so Next.js can
 *     reserve the correct box. The frame uses `object-cover` with a focal
 *     position rather than stretching, so a face is never distorted.
 *   • `sizes` describes the real rendered width at each breakpoint, so the
 *     browser downloads an appropriate file instead of a full-size one on a
 *     phone.
   *   • The caption names the church, not a photographer, because the church does
   *     not know who took the photograph and has told us not to guess. Supplied files
   *     carry a signature graphic that is left exactly where it is — never cropped,
   *     covered or recoloured.
 */
export function PastorPortrait({
  portrait,
  className = "",
  aspect = "aspect-[3/4]",
  sizes = "(max-width: 640px) 90vw, (max-width: 1024px) 45vw, 420px",
    priority = false,
    showCredit = true,
    compact = false,
  }: {
    portrait: Portrait;
    className?: string;
    /** Tailwind aspect utility for the frame. */
    aspect?: string;
    sizes?: string;
    priority?: boolean;
    showCredit?: boolean;
    /** Tighter caption for small frames, where the full name would wrap badly. */
    compact?: boolean;
  }) {
  return (
    <figure className={`relative ${className}`}>
      {/* The deep frame is scoped to the image alone. It used to wrap the credit
          as well, so in Light mode the caption sat on a black panel at 2.6:1.
          The frame stays; the credit now sits on the page surface. */}
      <div className="relative overflow-hidden rounded-[22px] bg-band">
      <div className={`relative ${aspect} w-full`}>
        <Image
          src={portrait.src}
          alt={portrait.alt}
          width={portrait.width}
          height={portrait.height}
          sizes={sizes}
          priority={priority}
          className="h-full w-full object-cover"
          style={{ objectPosition: portrait.focus }}
        />
        {/* A whisper of navy at the edges so the photograph sits inside the
            palette rather than looking pasted on. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_100%_at_50%_0%,transparent_55%,rgba(7,11,22,0.35)_100%)]"
        />
      </div>
      </div>
        {/* The caption sits BELOW the frame, never on top of it. The supplied files
            carry a signature graphic in the lower right; an overlay would cover it,
            and it must not be obscured. A caption in the flow keeps both visible. */}
      {showCredit && (
        <figcaption className="mt-2.5 flex items-center gap-2 px-0.5 text-[color:var(--t-muted)]">
          <span aria-hidden className="h-px w-5 shrink-0 bg-[color:var(--t-accent)]" />
          {/* Wide tracking on a long name breaks it mid-word in a narrow frame. */}
          <span
            className={`uppercase ${
              compact ? "text-[9px] leading-tight tracking-[0.12em]" : "text-[10px] tracking-[0.18em]"
            }`}
          >
            {compact ? PHOTOGRAPH_CAPTION_SHORT : portrait.credit}
          </span>
        </figcaption>
      )}
    </figure>
  );
}
