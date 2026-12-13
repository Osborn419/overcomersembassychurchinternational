/**
 * Video link handling for the public site.
 *
 * Sermon recordings and tutorial videos are entered by administrators, so the
 * value reaching the renderer is untrusted input. Embedding it directly would
 * let any administrator — or anyone who ever gains that account — put arbitrary
 * third-party frames inside a church page. This module answers one question:
 * "is this a recording from a host we are willing to frame, and what is its
 * embed URL?"
 *
 * Anything that fails the allow-list is not embedded. Callers may still show it
 * as a plain outbound link, but only after `safeExternalUrl()` has confirmed the
 * scheme, so `javascript:` and friends never become an `href`.
 */

export type VideoProvider = "youtube" | "vimeo";

export type VideoEmbed = {
  provider: VideoProvider;
  /** URL for the iframe. Built from the validated id, never from the raw input. */
  embedUrl: string;
  /** Canonical watch URL, safe to use as an outbound link. */
  watchUrl: string;
};

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{5,12}$/;

/**
 * An https URL with no embedded credentials and no fragment tricks, or null.
 *
 * Only `https:` is accepted; `http:` is refused because a church page must not
 * send visitors to a plaintext destination, and `javascript:`/`data:` are
 * refused because they would execute in this origin.
 */
export function safeExternalUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (!url.hostname.includes(".")) return null;

  return url.toString();
}

/** The 11-character id of a YouTube watch, share, embed or shorts URL. */
function youtubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (host === "youtu.be" || host === "www.youtu.be") {
    const id = url.pathname.replace(/^\/+/, "").split("/")[0] ?? "";
    return YOUTUBE_ID.test(id) ? id : null;
  }

  const segments = url.pathname.split("/").filter(Boolean);
  const fromQuery = url.searchParams.get("v");
  if (fromQuery && YOUTUBE_ID.test(fromQuery)) return fromQuery;

  // /embed/<id>, /shorts/<id>, /live/<id>
  if (segments.length >= 2 && ["embed", "shorts", "live", "v"].includes(segments[0]!)) {
    const id = segments[1]!;
    return YOUTUBE_ID.test(id) ? id : null;
  }

  return null;
}

/** The numeric id of a Vimeo video URL. */
function vimeoId(url: URL): string | null {
  const segments = url.pathname.split("/").filter(Boolean);
  const candidate =
    segments[0] === "video" ? segments[1] : segments[0];
  if (!candidate) return null;
  return VIMEO_ID.test(candidate) ? candidate : null;
}

/**
 * Resolve an administrator-supplied link into a validated embed, or null.
 *
 * Unknown hosts, non-https schemes, credentials in the URL and malformed ids all
 * return null. Callers must treat null as "publish as text/link, never frame".
 */
export function resolveVideoEmbed(raw: string | null | undefined): VideoEmbed | null {
  const safe = safeExternalUrl(raw);
  if (!safe) return null;

  const url = new URL(safe);
  const host = url.hostname.toLowerCase();

  if (YOUTUBE_HOSTS.has(host)) {
    const id = youtubeId(url);
    if (!id) return null;
    return {
      provider: "youtube",
      embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
      watchUrl: `https://www.youtube.com/watch?v=${id}`,
    };
  }

  if (VIMEO_HOSTS.has(host)) {
    const id = vimeoId(url);
    if (!id) return null;
    return {
      provider: "vimeo",
      embedUrl: `https://player.vimeo.com/video/${id}`,
      watchUrl: `https://vimeo.com/${id}`,
    };
  }

  return null;
}

/** Convenience predicate for UI copy. */
export function isEmbeddableVideo(raw: string | null | undefined): boolean {
  return resolveVideoEmbed(raw) !== null;
}
