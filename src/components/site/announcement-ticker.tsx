import type { AnnouncementRecord } from "@/lib/content";
import { formatInTimezone } from "@/lib/academy/periods";

/**
 * The newest announcement keeps its full editorial content. The message is a
 * flow item (never a nowrap/clipped strip), so it can grow in every direction
 * and preserve the line breaks entered by the administrator.
 */
export function AnnouncementTicker({ announcements }: { announcements: AnnouncementRecord[] }) {
  if (announcements.length === 0) return null;
  const lead = announcements[0];
  return (
    <div className="border-b border-rule bg-surface">
      <div className="container-page flex flex-col gap-3 py-5 sm:flex-row sm:items-start sm:gap-5">
        <span className="inline-flex shrink-0 items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.2em] text-gold-deep">
          <span aria-hidden className="relative flex h-1.5 w-1.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold opacity-70" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-gold-deep" />
          </span>
          {lead.importance === "high" ? "Important announcement" : "Announcement"}
        </span>
        <div className="min-w-0 flex-1 text-[13px] leading-relaxed text-muted">
          <p className="whitespace-pre-wrap break-words font-semibold text-fg" data-announcement-title>{lead.title}</p>
          {lead.body && (
            <p className="mt-1 whitespace-pre-wrap break-words" data-announcement-body>
              {lead.body}
            </p>
          )}
        </div>
        {lead.publishAt && (
          <time
            dateTime={new Date(lead.publishAt).toISOString()}
            className="shrink-0 text-[11px] leading-relaxed text-muted"
          >
            {formatInTimezone(lead.publishAt, "Africa/Accra")}
          </time>
        )}
      </div>
    </div>
  );
}
