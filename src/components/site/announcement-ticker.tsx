import type { AnnouncementRecord } from "@/lib/content";
import { formatInTimezone } from "@/lib/academy/periods";

/** Compact announcement strip shown directly beneath the hero. */
export function AnnouncementTicker({ announcements }: { announcements: AnnouncementRecord[] }) {
  if (announcements.length === 0) return null;
  const lead = announcements[0];
  return (
    <div className="border-b border-rule bg-surface">
      <div className="container-page flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:gap-5">
        <span className="inline-flex shrink-0 items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.2em] text-gold-deep">
          <span aria-hidden className="relative flex h-1.5 w-1.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold opacity-70" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-gold-deep" />
          </span>
          Announcement
        </span>
        <p className="min-w-0 flex-1 truncate text-[13px] text-ink/80">
          <span className="font-semibold text-fg">{lead.title}</span>
          {lead.body && <span className="text-muted"> — {lead.body}</span>}
        </p>
        {lead.publishAt && (
          <span className="shrink-0 text-[11px] text-muted">
            {formatInTimezone(lead.publishAt, "Africa/Accra")}
          </span>
        )}
      </div>
    </div>
  );
}
