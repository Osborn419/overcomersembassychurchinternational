/**
 * Portrait publication gate.
 *
 * The church has confirmed that it holds permission to publish every photograph it
 * supplied for this website. Three studio portraits of the Head Pastor are therefore
 * cleared for publication — see `docs/ASSETS.md`.
 *
 * The only remaining gate is operational: a build must be *told* it is the public site
 * (`OECI_PUBLIC_PHOTOGRAPHS=1`), because this repository's default build renders headless
 * and must not accidentally become the launch. The gate is not a permission question, and
 * no church approval is outstanding.
 *
 * Everything needed to show them is built and ready:
 *   • `PORTRAITS` carries the paths, intrinsic dimensions and credit.
 *   • `PastorPortrait` renders them responsively with correct aspect ratio,
 *     meaningful alt text and a visible credit line.
 *
 * Permission is not what the gate is waiting for. The church has confirmed that it
 * holds permission to publish every photograph it supplied, so nothing is owed by
 * the church or by any photographer.
 *
 * Setting `OECI_PUBLIC_PHOTOGRAPHS=1` is the only change required, and it is an
 * environment setting rather than a code edit. Until the public build is told
 * otherwise, call sites receive `null` and fall back to the typographic crest
 * panel, so a stray development build cannot leak them by accident.
 *
 * Intrinsic sizes matter: they are the true pixel dimensions of the supplied
 * files, used to reserve layout space and prevent any distortion.
 */

/**
 * Two-stage build flag.
 *
 * `PREVIEW_PHOTOGRAPHS` allows the supplied photographs to appear in an
 * internal, non-public visual-review build. `PUBLIC_RELEASE` marks the build as
 * the public site. They are separate for an operational reason, not a permission
 * one: permission to publish is confirmed, and the split simply stops a review
 * build from being mistaken for — or silently promoted to — the public one.
 *
 * Both are environment variables, so the default state of the repository is
 * "nothing is publishable". Set them only in a review-preview process.
 */
const PREVIEW_PHOTOGRAPHS = process.env.OECI_PREVIEW_PHOTOGRAPHS === "1";
const PUBLIC_RELEASE = process.env.OECI_PUBLIC_PHOTOGRAPHS === "1";

/**
 * Whether a portrait may be rendered at all.
 * Public release implies preview. The reverse is deliberately not true.
 */
export const PORTRAITS_PUBLISHABLE = PUBLIC_RELEASE;

export type Portrait = {
  src: string;
  width: number;
  height: number;
  /** Describes the image for screen readers and for anyone when it fails. */
  alt: string;
  /** Position used when the image is cropped to a narrower frame. */
  focus: string;
  credit: string;
};

/**
 * No photographer is credited, by the church's explicit instruction.
 *
 * The studio portraits carry a signature graphic in the lower right. The church has
 * confirmed that this is not the photographer's name, that the photographer's identity is
 * unknown, and that no attribution is to be guessed or invented. Naming the graphic would
 * be a fabricated credit for a real person, so the caption describes what the frame is
 * instead of who took it.
 *
 * The watermark itself is left exactly where it is: it is part of the supplied file, and
 * removing, covering or altering it is forbidden.
 */
const CREDIT = "Overcomers Embassy Church International";

/** Long caption, for a frame wide enough to set it on one line. */
export const PHOTOGRAPH_CAPTION = CREDIT;

/**
 * Short caption for narrow frames. The full name wraps to three lines under a
 * 190px portrait, which reads as a mistake rather than a credit.
 */
export const PHOTOGRAPH_CAPTION_SHORT = "Overcomers Embassy";

/**
 * Keyed by role in the layout. `hero` is the tall editorial crop, `portrait`
 * the square-ish introduction, `profile` the About-page portrait.
 *
 * Paths are relative to `public/`. The files are kept out of version control by an
 * explicit `.gitignore` rule; that exclusion is a repository-hygiene choice, not a
 * statement about permission, which is confirmed. `docs/ASSETS.md` records this.
 */
export const PORTRAITS: Record<"hero" | "portrait" | "profile" | "welcome", Portrait> = {
  hero: {
    src: "/images/people/head-pastor-portrait.webp",
    width: 611,
    height: 836,
    alt: "Prophet Robert Darko Frimpong, Head Pastor of Overcomers Embassy Church International",
    focus: "50% 22%",
    credit: CREDIT,
  },
  portrait: {
    src: "/images/people/head-pastor-secondary.webp",
    width: 646,
    height: 876,
    alt: "Prophet Robert Darko Frimpong, photographed for the Overcomers Embassy Church International website",
    focus: "50% 20%",
    credit: CREDIT,
  },
  profile: {
    src: "/images/people/head-pastor-tertiary.webp",
    width: 623,
    height: 819,
    alt: "Prophet Robert Darko Frimpong, Head Pastor",
    focus: "50% 18%",
    credit: CREDIT,
  },
  /**
   * Supplied later, on 2026-12-06: the same sitting as `hero` but a different frame —
   * arms folded, lighter backdrop. Used where a warmer, more open portrait suits the
   * page. Drained of a thin black capture border only; no pixel inside the photograph
   * was touched and the signature remains.
   */
  welcome: {
    src: "/images/people/head-pastor-fourth.webp",
    width: 594,
    height: 829,
    alt: "Prophet Robert Darko Frimpong, Head Pastor of Overcomers Embassy Church International",
    focus: "50% 20%",
    credit: CREDIT,
  },
};

/** True when a photograph may be shown in the current build at all. */
export function portraitsVisible(): boolean {
  return PREVIEW_PHOTOGRAPHS || PUBLIC_RELEASE;
}

/** True when the build is a non-public review build (the review bar shows). */
export function portraitsArePreviewOnly(): boolean {
  return PREVIEW_PHOTOGRAPHS && !PUBLIC_RELEASE;
}

/** Returns the portrait for a slot, or null in a build not told to show it. */
export function portraitFor(slot: keyof typeof PORTRAITS): Portrait | null {
  return portraitsVisible() ? PORTRAITS[slot] : null;
}
