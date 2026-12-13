"use client";

/**
 * Poster, photograph and video manager for an event.
 *
 * Used by the same form for creating and editing, so the controls are identical
 * in both places. Files are uploaded as they are chosen (real progress, real
 * errors, no "saved" until the server confirms), and the saved event references
 * them by asset id. Nothing here is a browser-only preview: every thumbnail is
 * served back from the stored asset, so a refresh shows exactly what a visitor
 * will see.
 */
import { useMemo, useRef, useState } from "react";
import { MEDIA_ACCEPT, MEDIA_LIMITS, formatBytes } from "@/lib/media/limits";

export type MediaDraft = {
  poster: { assetId: string; url: string } | null;
  photos: { assetId: string; url: string }[];
  video: { assetId: string | null; url: string; external: boolean } | null;
};

type Uploading = { label: string; percent: number } | null;

export function EventMediaManager({
  initial,
  canManage,
}: {
  initial: MediaDraft;
  canManage: boolean;
}) {
  const [poster, setPoster] = useState(initial.poster);
  const [photos, setPhotos] = useState(initial.photos);
  const [video, setVideo] = useState(initial.video);
  const [videoLink, setVideoLink] = useState(initial.video?.external ? initial.video.url : "");
  const [uploading, setUploading] = useState<Uploading>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const imageInput = useRef<HTMLInputElement>(null);
  const photosInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);

  const photoIds = useMemo(() => photos.map((photo) => photo.assetId), [photos]);

  /* ------------------------------------------------------------ uploading */

  function upload(file: File, kind: "image" | "video", label: string): Promise<{ id: string; url: string } | null> {
    return new Promise((resolve) => {
      const limit = MEDIA_LIMITS[kind];
      if (file.size > limit.bytes) {
        setError(
          `“${file.name}” is ${formatBytes(file.size)}. The limit for ${
            kind === "image" ? "images" : "videos"
          } is ${limit.label}.`,
        );
        resolve(null);
        return;
      }
      if (kind === "image" && !MEDIA_ACCEPT.image.split(",").includes(file.type)) {
        setError("Use a JPEG, PNG or WebP image.");
        resolve(null);
        return;
      }
      if (kind === "video" && !MEDIA_ACCEPT.video.split(",").includes(file.type)) {
        setError("Use an MP4 or WebM video.");
        resolve(null);
        return;
      }

      const form = new FormData();
      form.append("file", file);
      form.append("kind", kind);

      const request = new XMLHttpRequest();
      request.open("POST", "/api/admin/media");
      request.responseType = "json";

      setError(null);
      setNotice(null);
      setUploading({ label, percent: 0 });

      request.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        setUploading({ label, percent: Math.round((event.loaded / event.total) * 100) });
      };
      request.onload = () => {
        setUploading(null);
        const body = request.response as
          | { ok: boolean; asset?: { id: string; url: string }; message?: string }
          | null;
        if (request.status >= 200 && request.status < 300 && body?.ok && body.asset) {
          resolve({ id: body.asset.id, url: body.asset.url });
          return;
        }
        setError(body?.message ?? "The upload failed. Nothing was saved — please try again.");
        resolve(null);
      };
      request.onerror = () => {
        setUploading(null);
        setError("The upload was interrupted. Check your connection and try again.");
        resolve(null);
      };
      request.send(form);
    });
  }

  async function onPosterChosen(file: File | undefined) {
    if (!file) return;
    const asset = await upload(file, "image", "Uploading poster");
    if (!asset) return;
    setPoster({ assetId: asset.id, url: asset.url });
    setNotice("Poster uploaded. Save the event to publish it.");
    if (imageInput.current) imageInput.current.value = "";
  }

  async function onPhotosChosen(files: FileList | null) {
    if (!files || files.length === 0) return;
    const room = MEDIA_LIMITS.photosPerEvent - photos.length;
    if (room <= 0) {
      setError(`An event can hold ${MEDIA_LIMITS.photosPerEvent} photographs.`);
      return;
    }
    const chosen = Array.from(files).slice(0, room);
    for (const [index, file] of chosen.entries()) {
      const asset = await upload(file, "image", `Uploading photograph ${index + 1} of ${chosen.length}`);
      if (asset) setPhotos((current) => [...current, { assetId: asset.id, url: asset.url }]);
    }
    setNotice("Photographs uploaded. Save the event to publish them.");
    if (photosInput.current) photosInput.current.value = "";
  }

  async function onVideoChosen(file: File | undefined) {
    if (!file) return;
    const asset = await upload(file, "video", "Uploading video");
    if (!asset) return;
    setVideo({ assetId: asset.id, url: asset.url, external: false });
    setVideoLink("");
    setNotice("Video uploaded. Save the event to publish it.");
    if (videoInput.current) videoInput.current.value = "";
  }

  async function removeAsset(assetId: string, done: () => void) {
    setError(null);
    try {
      const response = await fetch(`/api/admin/media?id=${assetId}`, { method: "DELETE" });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { message?: string } | null;
        setError(body?.message ?? "That file could not be removed.");
        return;
      }
      done();
    } catch {
      setError("That file could not be removed. Check your connection and try again.");
    }
  }

  function makePoster(assetId: string) {
    const chosen = photos.find((photo) => photo.assetId === assetId);
    if (!chosen) return;
    setPhotos((current) => [
      ...(poster ? [poster] : []),
      ...current.filter((photo) => photo.assetId !== assetId),
    ]);
    setPoster({ assetId: chosen.assetId, url: chosen.url });
    setNotice("Set as the main image. Save the event to apply it.");
  }

  const disabled = !canManage;

  /* -------------------------------------------------------------- markup */

  if (disabled) {
    return (
      <div className="rounded-[14px] border border-dashed border-rule bg-subtle px-4 py-4">
        <p className="text-[12px] font-semibold text-fg">Poster, photographs and video</p>
        <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
          Only a Super Administrator can add or replace event media. The media already on this
          event is still shown here for reference.
        </p>
        {poster && (
          <img
            src={poster.url}
            alt="Current event poster"
            className="mt-3 h-28 w-auto rounded-[10px] border border-rule object-cover"
          />
        )}
        {photos.length > 0 && <p className="mt-2 text-[11px] text-muted">{photos.length} photograph(s) on this event.</p>}
        {video && <p className="mt-1 text-[11px] text-muted">A video is attached to this event.</p>}
      </div>
    );
  }

  return (
    <section aria-labelledby="event-media-heading" className="space-y-5 rounded-[14px] border border-rule bg-subtle/60 p-4">
      <div>
        <h3 id="event-media-heading" className="text-[12px] font-semibold text-fg">
          Poster, photographs and video
        </h3>
        <p className="mt-1 text-[11px] leading-relaxed text-muted">
          Images: JPEG, PNG or WebP up to {MEDIA_LIMITS.image.label}. Video: MP4 or WebM up to{" "}
          {MEDIA_LIMITS.video.label}, or a link to a hosted video. The poster is the main image on
          the event page.
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-[10px] border border-[color:var(--t-danger-bd)] bg-[color:var(--t-danger-bg)] px-3 py-2 text-[11.5px] text-[color:var(--t-danger-fg)]">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-[10px] border border-rule bg-surface px-3 py-2 text-[11.5px] text-fg-soft">
          {notice}
        </p>
      )}
      {uploading && (
        <div role="status" aria-live="polite">
          <p className="text-[11px] text-muted">
            {uploading.label} — {uploading.percent}%
          </p>
          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-rule">
            <div
              className="h-full rounded-full bg-[color:var(--t-accent)] transition-[width] duration-150"
              style={{ width: `${Math.max(uploading.percent, 3)}%` }}
            />
          </div>
        </div>
      )}

      {/* Poster ------------------------------------------------------- */}
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Poster / flyer</p>
        {poster ? (
          <div className="mt-2 flex flex-wrap items-start gap-3">
            <img
              src={poster.url}
              alt="Event poster preview"
              className="h-36 w-auto max-w-full rounded-[10px] border border-rule object-contain bg-surface"
            />
            <div className="flex flex-col gap-2">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => imageInput.current?.click()}
              >
                Replace poster
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  const assetId = poster.assetId;
                  setPoster(null);
                  void removeAsset(assetId, () => setNotice("Poster removed."));
                }}
              >
                Remove poster
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => imageInput.current?.click()}
            className="mt-2 w-full rounded-[12px] border border-dashed border-rule bg-surface px-4 py-6 text-center hover:border-[color:var(--t-accent)]"
          >
            <span className="block text-[12px] font-semibold text-fg">Upload a poster or flyer</span>
            <span className="mt-1 block text-[11px] text-muted">
              No poster yet — the event page will use a plain header until one is added.
            </span>
          </button>
        )}
        <input
          ref={imageInput}
          type="file"
          accept={MEDIA_ACCEPT.image}
          className="sr-only"
          aria-label="Choose a poster image"
          onChange={(event) => void onPosterChosen(event.target.files?.[0])}
        />
      </div>

      {/* Photographs -------------------------------------------------- */}
      <div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
            Photographs ({photos.length}/{MEDIA_LIMITS.photosPerEvent})
          </p>
          <button
            type="button"
            className="text-[11.5px] font-semibold text-gold-deep hover:underline"
            onClick={() => photosInput.current?.click()}
            disabled={photos.length >= MEDIA_LIMITS.photosPerEvent}
          >
            Add photographs
          </button>
        </div>
        {photos.length === 0 ? (
          <p className="mt-2 rounded-[12px] border border-dashed border-rule bg-surface px-4 py-4 text-[11px] text-muted">
            No photographs yet. Add pictures from the service, the programme or the venue.
          </p>
        ) : (
          <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {photos.map((photo, index) => (
              <li key={photo.assetId} className="overflow-hidden rounded-[10px] border border-rule bg-surface">
                <img
                  src={photo.url}
                  alt={`Photograph ${index + 1} on this event`}
                  className="h-24 w-full object-cover"
                />
                <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                  <button
                    type="button"
                    className="text-[10.5px] font-semibold text-gold-deep hover:underline"
                    onClick={() => makePoster(photo.assetId)}
                  >
                    Use as poster
                  </button>
                  <button
                    type="button"
                    className="text-[10.5px] text-muted hover:text-fg"
                    aria-label={`Remove photograph ${index + 1}`}
                    onClick={() => {
                      setPhotos((current) => current.filter((item) => item.assetId !== photo.assetId));
                      void removeAsset(photo.assetId, () => setNotice("Photograph removed."));
                    }}
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <input
          ref={photosInput}
          type="file"
          accept={MEDIA_ACCEPT.image}
          multiple
          className="sr-only"
          aria-label="Choose photographs to add"
          onChange={(event) => void onPhotosChosen(event.target.files)}
        />
      </div>

      {/* Video -------------------------------------------------------- */}
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Video</p>
        <div className="mt-2 space-y-2">
          <label className="block text-[11px] text-muted" htmlFor="event-video-link">
            Link to a hosted video (YouTube, Vimeo, Facebook, or a direct MP4 link)
          </label>
          <input
            id="event-video-link"
            type="url"
            inputMode="url"
            placeholder="https://…"
            value={videoLink}
            disabled={Boolean(video && !video.external)}
            onChange={(event) => {
              setVideoLink(event.target.value);
              setVideo(video?.external || !video ? null : video);
            }}
            className="w-full rounded-[10px] border border-rule bg-surface px-3 py-2 text-[12.5px] text-fg disabled:opacity-60"
          />
          <p className="text-[10.5px] text-muted">
            A link is shown as a button on the event page. To embed a player, upload the file below.
          </p>

          {video ? (
            <div className="rounded-[12px] border border-rule bg-surface p-3">
              {video.external ? (
                <p className="text-[11.5px] text-fg-soft">
                  Linked video saved with this event. Save the event to keep it.
                </p>
              ) : (
                <video
                  src={video.url}
                  controls
                  preload="metadata"
                  className="w-full rounded-[8px] bg-black"
                />
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="btn btn-outline btn-sm" onClick={() => videoInput.current?.click()}>
                  Replace video
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    const assetId = video.assetId;
                    setVideo(null);
                    setVideoLink("");
                    if (assetId) void removeAsset(assetId, () => setNotice("Video removed."));
                    else setNotice("Video link removed.");
                  }}
                >
                  Remove video
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => videoInput.current?.click()}
              className="w-full rounded-[12px] border border-dashed border-rule bg-surface px-4 py-4 text-center hover:border-[color:var(--t-accent)]"
            >
              <span className="block text-[12px] font-semibold text-fg">Upload a video file</span>
              <span className="mt-1 block text-[11px] text-muted">
                MP4 or WebM up to {MEDIA_LIMITS.video.label}. No video yet.
              </span>
            </button>
          )}
          <input
            ref={videoInput}
            type="file"
            accept={MEDIA_ACCEPT.video}
            className="sr-only"
            aria-label="Choose a video file"
            onChange={(event) => void onVideoChosen(event.target.files?.[0])}
          />
        </div>
      </div>

      {/* What the server receives ------------------------------------- */}
      <input type="hidden" name="posterAssetId" value={poster?.assetId ?? ""} />
      <input type="hidden" name="photoAssetIds" value={JSON.stringify(photoIds)} />
      <input type="hidden" name="videoAssetId" value={video?.assetId ?? ""} />
      <input
        type="hidden"
        name="videoUrl"
        value={video?.external ? video.url : videoLink.trim()}
      />
    </section>
  );
}
