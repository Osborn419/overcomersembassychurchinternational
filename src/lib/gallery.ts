/**
 * Church-life gallery — the photographs the church has actually supplied.
 *
 * Only slots carrying a real, supplied photograph are ever rendered. A slot with
 * `src: null` is planning metadata: it is **filtered out of the page**, never drawn
 * as an empty frame. An empty "The Embassy" or "Church life" box with a label on it
 * tells a visitor that a picture is missing rather than showing them the church, so
 * no frame, no label and no "still to come" caption is published for a photograph
 * that does not exist. When the church supplies the picture, adding `src` here is
 * all it takes for the slot to appear.
 *
 * No stock photograph and no generated person is ever used to stand in for this
 * church.
 *
 * `permission` records, per image, exactly what has been cleared and what has not.
 * It is displayed next to the photograph wherever it is used, so the review build
 * can never quietly imply more consent than exists.
 */

export type ImagePermission =
  /** Cleared for use in this build. */
  | "approved-church"
  /** Cleared for an internal review build only, not for public release. */
  | "preview-only"
  /**
   * Supplied, but release of identifiable people has not been approved.
   * Permission itself is confirmed (2026-12-06); this state records a withheld
   * release, not missing consent. Unused by the current slot data.
   */
  | "consent-outstanding";

export type GallerySlot = {
  id: string;
  /** Short label shown in the frame. */
  label: string;
  /** The composition this frame is designed for. */
  intent: string;
  /** Exactly what must be supplied before an empty slot can be filled. */
  requirement: string;
  /**
   * Relative to `public/`. Null means no photograph has been supplied for this
   * subject, and the slot is then omitted from every page entirely.
   */
  src: string | null;
  width?: number;
  height?: number;
  alt?: string;
  /** Visible credit line, shown beneath the frame. */
  credit?: string;
  /** What the church has actually confirmed about this image. */
  permission?: ImagePermission;
  /** Plain-language permission note rendered with the image. */
  permissionNote?: string;
};

/**
 * The church has authorised publication of every
 * photograph it supplied. This is a record of what the church told us, not a claim that
 * every identifiable person had separately signed a release — that remains the church's
 * own responsibility.
 */
const CHURCH_CONFIRMED = "Church-confirmed: the church holds permission to publish this photograph.";

export const GALLERY_SLOTS: GallerySlot[] = [
  {
    id: "worship",
    label: "Sunday worship",
    intent: "Wide, atmospheric frame — the room full, in worship.",
    requirement: "Filled from supplied material.",
    src: "/images/people/congregation-worship.webp",
    width: 1096,
    height: 760,
    alt: "The congregation at Overcomers Embassy Church International standing in worship during a service, with Christmas garlands across the ceiling.",
    permission: "approved-church",
    permissionNote: CHURCH_CONFIRMED,
  },
  {
    id: "congregation",
    label: "The family",
    intent: "Portrait-orientation frame — members together after service.",
    requirement: "Filled from supplied material.",
    src: "/images/people/congregation-family.webp",
    width: 1208,
    height: 718,
    alt: "Members of Overcomers Embassy Church International gathered together during a service.",
    permission: "approved-church",
    permissionNote: CHURCH_CONFIRMED,
  },
  {
    id: "teaching",
    label: "The Word taught",
    intent: "Landscape frame — the pulpit, or a teaching session in progress.",
    requirement: "Filled 2026-12-06 from supplied material.",
    src: "/images/people/teaching-pulpit.webp",
    width: 1108,
    height: 749,
    alt: "A minister of Overcomers Embassy Church International preaching from a lectern in front of a bright backdrop during a church service.",
    permission: "approved-church",
    permissionNote: CHURCH_CONFIRMED,
  },
  {
    id: "prayer",
    label: "Prayer",
    intent: "Quiet, close frame — hands, or a small group praying.",
    requirement: "Filled 2026-12-06 from supplied material.",
    src: "/images/people/congregation-prayer.webp",
    width: 1106,
    height: 834,
    alt: "Members of Overcomers Embassy Church International standing in prayer with hands raised during a service at Sakumono.",
    permission: "approved-church",
    permissionNote: CHURCH_CONFIRMED,
  },
  {
    id: "premises",
    label: "The Embassy",
    intent: "Wide exterior or interior of the building.",
    requirement: "Filled from the church-supplied daytime original on 2026-12-28.",
    src: "/images/people/church-premises.webp",
    width: 1600,
    height: 1204,
    alt: "The Overcomers Embassy Church International building in bright daylight, with a blue sky, a central glass entrance, two windows and the surrounding forecourt.",
    permission: "approved-church",
    permissionNote: CHURCH_CONFIRMED,
  },
  /**
   * Not part of the church-life grid. This is the church's own Christmas greeting
   * artwork, supplied for the Christmas Day programme, so it is used beside that
   * programme rather than as a photograph of the congregation. It contains no person.
   */
  {
    id: "christmas",
    label: "Christmas at the Embassy",
    intent: "Seasonal greeting artwork for the Christmas Day programme.",
    requirement: "Filled 2026-12-06 from supplied material.",
    src: "/images/people/congregation-christmas.webp",
    width: 797,
    height: 812,
    alt: "The church's Christmas greeting artwork: the words Merry Christmas with love in white script on a deep red background with falling snow, white gift boxes tied with red ribbon, and red baubles resting in snow.",
    permission: "approved-church",
    permissionNote: CHURCH_CONFIRMED,
  },
];

/**
 * A slot that is guaranteed to carry a photograph.
 *
 * The grid types against this rather than `GallerySlot`, so the compiler enforces
 * the rule instead of relying on every component remembering it: there is no way
 * to render a frame whose `src` may be null.
 */
export type PublishedGallerySlot = GallerySlot & { src: string };

/** Narrow a slot to one that has a photograph to show. */
export function isPublished(slot: GallerySlot): slot is PublishedGallerySlot {
  return typeof slot.src === "string" && slot.src.length > 0;
}

/**
 * Whether photographs may be RENDERED in this build.
 *
 * This mirrors the edge gate in `src/middleware.ts`, which refuses every
 * `/images/people/` request (direct or through `/_next/image`) unless the build
 * has been told it is authorised. The two must agree.
 *
 * They previously did not. The middleware refused the files while the gallery
 * still emitted `<img src="/images/people/…">` unconditionally, so on a preview
 * with no photograph flag every gallery frame rendered as a broken image. That
 * is the reported "pictures are not displaying" symptom. Suppressing the frame
 * entirely is the intended behaviour — a grid that shrinks honestly, rather than
 * showing broken boxes or leaking the files the edge is protecting.
 *
 * Read at module load, exactly as the middleware constant is, so the renderer and
 * the gate cannot disagree behind a request-scoped re-read.
 */
export const GALLERY_RENDERABLE =
  process.env.OECI_PREVIEW_PHOTOGRAPHS === "1" || process.env.OECI_PUBLIC_PHOTOGRAPHS === "1";

/**
 * The church-life grid only, excluding artwork used elsewhere.
 *
 * Already filtered to photographs that exist — consumers get a list they can map
 * over directly, with no empty cell to special-case. Empty when this build is not
 * authorised to render photographs, so no `<img>` is emitted for a URL the edge
 * would refuse.
 */
export const CHURCH_LIFE_SLOTS: PublishedGallerySlot[] = GALLERY_RENDERABLE
  ? GALLERY_SLOTS.filter((slot) => slot.id !== "christmas").filter(isPublished)
  : [];

/** True when at least one slot has approved material. */
export const HAS_GALLERY_IMAGES = GALLERY_SLOTS.some(isPublished);

