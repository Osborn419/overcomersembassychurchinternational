import { portraitsArePreviewOnly } from "@/lib/portraits";

/**
 * A persistent, unmissable marker that this build is a review build.
 *
 * Photographs of identifiable people are visible here under preview-only
 * authorisation. Without a permanent marker, a review build could be mistaken
 * for a public one — so the notice stays on screen and says plainly what is and
 * is not approved for publication.
 *
 * The wording matters. It used to say the photographs were published "with the
 * church's written permission … not for public publication", which conflated
 * permission with build state and implied something was still pending. It does
 * not: the church has authorised publication of everything it supplied, and this
 * bar exists only to say "this is a review build, not the live site". It names no
 * outstanding permission and claims no wording that was not established.
 *
 * Layout — this is the whole trick, and getting it wrong is what made the site
 * header look broken:
 *
 *   The notice is `sticky top-0`, and the site header is `fixed` at
 *   `top: var(--preview-bar-h, 0px)`. So the notice holds the first 36px of the
 *   viewport permanently and the header sits directly beneath it.
 *
 *   The notice was previously `relative`, which scrolled away while the header
 *   stayed pinned 36px down — leaving a strip of live page content showing
 *   through the gap above the header as soon as the page was scrolled. The
 *   header was never mispositioned; the bar it was offset from had left the
 *   viewport.
 *
 * When this component renders nothing the variable stays at 0 and the public
 * layout is exactly as before.
 */
export function PreviewNotice() {
  if (!portraitsArePreviewOnly()) return null;

  return (
    <div
      role="status"
      className="preview-notice sticky top-0 z-[60] border-b border-[color:var(--t-band-accent)]/30 bg-[var(--t-band)] px-4 py-2 text-center text-[11.5px] leading-snug text-[color:var(--t-band-muted)]"
    >
      <span className="mr-2 inline-block rounded-full border border-[color:var(--t-band-accent)]/40 px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.18em] text-[color:var(--t-band-accent)]">
        Preview only
      </span>
      Internal visual review — not the public site. Photographs and content published with the church&rsquo;s
      permission.
    </div>
  );
}
