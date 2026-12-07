import Image from "next/image";
import {
  CHURCH_LIFE_SLOTS,
  GALLERY_RENDERABLE,
  GALLERY_SLOTS,
  type PublishedGallerySlot,
} from "@/lib/gallery";

/**
 * A single approved church photograph, with its credit and permission note.
 *
 * Used wherever genuine congregational photography belongs — the gallery, the
 * homepage, the About page, ministries and event pages — so the same photograph
 * carries the same provenance wherever it appears. The note sits *below* the
 * frame, never over the faces, and states what the church has actually confirmed.
 *
 * A slot with no photograph renders nothing at all. This component is often used
 * beside copy, so an empty frame here would read as a broken image rather than as
 * a considered omission.
 */
export function CongregationPhoto({
  slotId,
  aspect = "aspect-[3/2]",
  sizes = "(max-width: 768px) 100vw, 50vw",
  priority = false,
  showPermissionNote = true,
  className = "",
  label,
  alt,
}: {
  slotId: string;
  aspect?: string;
  sizes?: string;
  priority?: boolean;
  showPermissionNote?: boolean;
  className?: string;
  /**
   * Overrides the slot's gallery label. A photograph used outside the gallery is
   * captioned for where it actually appears — the Christmas artwork belongs to the
   * Christmas programme, not to a grid cell called "The family".
   */
  label?: string;
  /** Overrides the alt text for the same reason. */
  alt?: string;
}) {
  /*
   * Refuse to emit an <img> for a resource this build is not authorised to
   * serve. The edge returns 404 for every /images/people/ request unless the
   * photograph flag is set, so rendering the frame anyway produced a broken
   * image on preview deployments.
   */
  if (!GALLERY_RENDERABLE) return null;

  const slot = GALLERY_SLOTS.find((item) => item.id === slotId);
  if (!slot?.src) return null;

  return (
    <figure className={className}>
      {/* The photograph keeps its supplied aspect ratio; object-cover only trims
          the frame on very narrow screens, never distorts the people in it. */}
      <div className={`relative overflow-hidden rounded-[18px] border border-rule bg-band ${aspect}`}>
        <Image
          src={slot.src}
          alt={alt ?? slot.alt ?? slot.label}
          width={slot.width ?? 1600}
          height={slot.height ?? 1000}
          sizes={sizes}
          priority={priority}
          className="h-full w-full object-cover"
        />
      </div>
      <figcaption className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 px-0.5 text-[11px] leading-relaxed text-muted">
        <span aria-hidden className="h-px w-4 bg-[color:var(--t-accent)]" />
        <span className="font-medium text-fg-soft">{label ?? slot.label}</span>
        {slot.credit && <span>· {slot.credit}</span>}
        {showPermissionNote && slot.permissionNote && (
          <span className="basis-full pl-[22px] text-[10.5px] text-muted">{slot.permissionNote}</span>
        )}
      </figcaption>
    </figure>
  );
}

/**
 * The church-life gallery.
 *
 * Every cell is a real photograph of this congregation. There is no empty-frame
 * branch and no "coming soon" cell: `CHURCH_LIFE_SLOTS` is already filtered to
 * slots that carry a photograph, so a subject the church has not yet photographed
 * simply does not appear. A grid that shrinks honestly is better than one padded
 * out with boxes explaining what is absent.
 *
 * The grid counts its own cells so the layout can stay balanced as photographs are
 * added — the first frame spans two columns only when there is a second column of
 * pictures for it to sit beside.
 */
export function GalleryGrid({ className = "" }: { className?: string }) {
  const slots = CHURCH_LIFE_SLOTS;
  if (slots.length === 0) return null;

  // A single photograph gets the full width rather than a lopsided half-empty row.
  if (slots.length === 1) {
    return (
      <div className={className}>
        <GalleryCell slot={slots[0]} feature />
      </div>
    );
  }

  return (
    <div className={`grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 ${className}`}>
      {slots.map((slot, index) => (
        // The first cell spans two columns and two rows on large screens to
        // break the grid out of a plain matrix.
        <GalleryCell key={slot.id} slot={slot} index={index} feature={index === 0} />
      ))}
    </div>
  );
}

function GalleryCell({
  slot,
  index,
  feature,
}: {
  slot: PublishedGallerySlot;
  index?: number;
  feature: boolean;
}) {
  // Grid placement lives on the <figure>, because the <figure> is the grid item.
  // The inner frame only carries the aspect ratio, so a photograph with a caption
  // below it never leaves a hole in the row it was supposed to fill.
  // A lone photograph (`index` omitted) keeps the full width but drops the
  // two-column span, which would otherwise reserve a column with nothing in it.
  const lone = index === undefined;
  const placement = feature && !lone ? "col-span-2 lg:row-span-2 lg:self-start" : "";
  const frame = feature
    ? lone
      ? "aspect-[16/10]"
      : "aspect-[16/10] lg:aspect-auto lg:min-h-[420px]"
    : "aspect-[4/3]";

  /*
   * The caption sits BELOW the frame. An overlay would put a scrim across the
   * faces of the people in it, which is exactly the thing this congregation
   * should not have done to its own portrait.
   */
  return (
    <figure className={`group flex flex-col ${placement}`}>
      <div className={`relative overflow-hidden rounded-2xl border border-rule bg-band ${frame}`}>
        <Image
          src={slot.src}
          alt={slot.alt ?? slot.label}
          width={slot.width ?? 1600}
          height={slot.height ?? 1000}
          sizes={feature ? "(max-width: 1024px) 100vw, 640px" : "(max-width: 640px) 50vw, 320px"}
          className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
        />
      </div>
      <figcaption className="mt-2 flex flex-wrap items-baseline gap-x-2 px-0.5">
        <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-accent)]">
          {slot.label}
        </span>
        {slot.credit && (
          <span className="text-[9.5px] uppercase tracking-[0.14em] text-muted">{slot.credit}</span>
        )}
      </figcaption>
    </figure>
  );
}
