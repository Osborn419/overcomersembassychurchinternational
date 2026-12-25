import type { EventMedia } from "@/lib/media/store";

export function ProgrammeMedia({
  title,
  media,
}: {
  title: string;
  media: EventMedia;
}) {
  const directVideo = media.video
    ? /\.(mp4|webm)(?:[?#]|$)/i.test(media.video.url)
    : false;

  if (!media.poster && media.photos.length === 0 && !media.video) return null;

  return (
    <div className="space-y-4" data-testid="programme-media">
      {media.poster && (
        <figure className="flex aspect-[4/5] max-h-[460px] w-full items-center justify-center overflow-hidden rounded-[18px] border border-[color:var(--t-band-rule)] bg-navy p-3 sm:p-4">
          <img
            src={media.poster.url}
            alt={`Poster for ${title}`}
            loading="lazy"
            className="h-full w-full object-contain drop-shadow-[0_16px_30px_rgba(0,0,0,0.32)]"
          />
          {media.poster.caption && <figcaption className="sr-only">{media.poster.caption}</figcaption>}
        </figure>
      )}

      {media.photos.length > 0 && (
        <div>
          <h4 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            Photographs
          </h4>
          <ul className="grid gap-3 sm:grid-cols-2">
            {media.photos.map((photo, index) => (
              <li key={photo.assetId} className="overflow-hidden rounded-[14px] border border-rule bg-surface">
                <img
                  src={photo.url}
                  alt={photo.caption ?? `Photograph ${index + 1} from ${title}`}
                  loading="lazy"
                  className="aspect-[3/2] max-h-[340px] w-full object-cover"
                />
                {photo.caption && <p className="px-3 py-2 text-[11px] text-muted">{photo.caption}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {media.video && (
        <div>
          <h4 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            Video
          </h4>
          {media.video.external || !directVideo ? (
            <a href={media.video.url} target="_blank" rel="noopener noreferrer" className="btn btn-outline">
              Watch programme video
            </a>
          ) : (
            <video
              src={media.video.url}
              controls
              playsInline
              preload="metadata"
              poster={media.poster?.url}
              className="w-full rounded-[14px] border border-rule bg-black"
            >
              Your browser cannot play this video.
            </video>
          )}
          {media.video.caption && <p className="mt-2 text-[11px] text-muted">{media.video.caption}</p>}
        </div>
      )}
    </div>
  );
}