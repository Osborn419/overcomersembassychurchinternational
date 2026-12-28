import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { Badge } from "@/components/ui";
import { ApprovalActions } from "@/components/admin/approval-forms";
import { PromotionApprovalControls } from "@/components/admin/promotion-forms";
import { listPromotionCampaigns } from "@/lib/promotions/store";
import {
  countAwaitingConfirmation,
  listProgrammesAwaitingConfirmation,
  listRecentlyReviewed,
  type ProgrammeQueueItem,
} from "@/lib/admin/approvals";
import { EMPTY_EVENT_MEDIA, getEventMedia, type EventMedia } from "@/lib/media/store";
import { formatInTimezone } from "@/lib/academy/periods";
import { programmeDateLong } from "@/lib/confirmed-programmes";
import { churchDate } from "@/lib/programmes";

export const metadata = { title: "Confirm programmes" };
export const dynamic = "force-dynamic";

/**
 * The Super Admin's confirmation queue.
 *
 * Everything an events administrator submits lands here, with the details and the
 * media exactly as they will appear if approved, so the decision can be made
 * without opening the editor. Approving publishes; rejecting keeps it private and
 * records the reason.
 *
 * `requireAdmin("events.approve")` is the page gate; the actions themselves check
 * the same permission again, because a page guard cannot protect an endpoint.
 */
export default async function ApprovalsPage() {
  await requireAdmin("events.approve");

  const pending = await listProgrammesAwaitingConfirmation();
  const recent = await listRecentlyReviewed(5);
  const total = await countAwaitingConfirmation();
  const mediaByEvent = await getEventMedia([...pending, ...recent].map((item) => item.id));
  const pendingPromotions = (await listPromotionCampaigns()).filter(
    (campaign) => campaign.approvalStatus === "pending" && !campaign.archivedAt,
  );

  return (
    <div className="space-y-6" data-testid="approvals-page">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-fg">Programmes awaiting your confirmation</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-muted">
            A programme prepared by an events administrator is not public until you approve it here.
            Check the date, the venue and the media before publishing.
          </p>
        </div>
        <Badge tone={total > 0 ? "pending" : "success"}>{total} waiting</Badge>
      </header>

      {pending.length === 0 ? (
        <section className="card p-8 text-center">
          <p className="text-[13px] font-semibold text-fg">Nothing is waiting for confirmation.</p>
          <p className="mx-auto mt-1 max-w-md text-[12px] text-muted">
            Submissions from the events administrator appear here. Programmes you publish yourself skip
            the queue.
          </p>
        </section>
      ) : (
        <ul className="space-y-4">
          {pending.map((item) => (
            <li key={item.id}>
              <ProgrammeCard item={item} media={mediaByEvent.get(item.id) ?? EMPTY_EVENT_MEDIA} />
            </li>
          ))}
        </ul>
      )}

      {pendingPromotions.length > 0 && (
        <section className="card p-5" aria-labelledby="promotion-approvals-heading" data-testid="promotion-approvals">
          <h2 id="promotion-approvals-heading" className="text-[13px] font-semibold text-fg">
            Media promotions awaiting your approval
          </h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
            Review the campaign, its artwork and schedule before approving a public placement.
          </p>
          <ul className="mt-4 space-y-4">
            {pendingPromotions.map((campaign) => (
              <li key={campaign.id} className="rounded-[14px] border border-rule p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg text-fg">{campaign.title}</h3>
                    <p className="mt-1 text-[11.5px] text-muted">{campaign.destinationUrl}</p>
                  </div>
                  <Badge tone="pending">waiting</Badge>
                </div>
                {campaign.description && <p className="mt-2 text-[12px] text-fg-soft">{campaign.description}</p>}
                {campaign.mediaUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={campaign.mediaUrl}
                    alt={`Artwork for ${campaign.title}`}
                    className="mt-3 h-28 w-36 rounded-[10px] border border-rule object-cover"
                  />
                )}
                <div className="mt-3"><PromotionApprovalControls campaign={campaign} /></div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {recent.length > 0 && (
        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">Recently reviewed</h2>
          </div>
          <ul className="divide-y divide-line">
            {recent.map((item) => {
              const approved = item.reviewNote === null && item.reviewedAt !== null;
              return (
                <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0">
                    <p className="text-[12.5px] font-semibold text-fg">{item.title}</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {item.reviewedAt
                        ? formatInTimezone(item.reviewedAt, "Africa/Accra", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—"}
                      {item.reviewNote ? ` · ${item.reviewNote}` : ""}
                    </p>
                  </div>
                  <Badge tone={approved ? "success" : "warn"}>
                    {approved ? "approved" : "rejected"}
                  </Badge>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function ProgrammeCard({ item, media }: { item: ProgrammeQueueItem; media: EventMedia }) {
  return (
    <article className="card p-5" data-testid="pending-programme" data-programme-title={item.title}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-[1.15rem] leading-snug text-fg">{item.title}</h2>
          <p className="mt-1 text-[11.5px] text-muted">
            {item.startsAt ? programmeDateLong(churchDate(item.startsAt)) : "date not supplied"}
            {" · "}
            {item.venue ?? "venue not supplied"}
            {" · "}
            {item.category}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {item.replacesPublished && <Badge tone="warn">changes a published programme</Badge>}
          <Badge tone="pending">waiting</Badge>
        </div>
      </div>

      {item.summary && <p className="mt-3 text-[13px] leading-relaxed text-fg-soft">{item.summary}</p>}

      {item.description && (
        <p className="mt-2 whitespace-pre-line text-[12.5px] leading-relaxed text-muted">
          {item.description}
        </p>
      )}

      <dl className="mt-4 grid gap-2 text-[11.5px] sm:grid-cols-3">
        <div>
          <dt className="text-muted">Submitted by</dt>
          <dd className="text-fg-soft">{item.submittedByName ?? item.submittedByEmail ?? "unknown"}</dd>
        </div>
        <div>
          <dt className="text-muted">Submitted</dt>
          <dd className="text-fg-soft">
            {item.submittedAt
              ? formatInTimezone(item.submittedAt, "Africa/Accra", {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-muted">Media</dt>
          <dd className="text-fg-soft">
            {mediaItemsCount(media)} attached
          </dd>
        </div>
      </dl>

      {/* The media exactly as the public page will show it. */}
      <div className="mt-4 grid gap-3 sm:grid-cols-[160px_1fr]" data-testid="pending-media">
        <div className="flex gap-2">
          {media.poster ? (
            <img
              src={media.poster.url}
              alt={`Banner for ${item.title}`}
              className="h-24 w-24 rounded-[10px] border border-rule object-cover"
            />
          ) : (
            <div className="flex h-24 w-24 items-center justify-center rounded-[10px] border border-dashed border-rule text-[10px] text-muted">
              no banner
            </div>
          )}
          <div className="grid grid-cols-2 gap-1">
            {media.photos.slice(0, 4).map((photo) => (
              <img
                key={photo.assetId}
                src={photo.url}
                alt={photo.caption ?? `Photograph for ${item.title}`}
                className="h-[46px] w-[46px] rounded-[6px] border border-rule object-cover"
              />
            ))}
          </div>
        </div>
        <div className="text-[11.5px] text-muted">
          {media.video ? (
            <p className="break-all">
              Video:{" "}
              <a href={media.video.url} target="_blank" rel="noopener noreferrer" className="text-gold-deep hover:underline">
                {media.video.external ? media.video.url : media.video.url.replace(/^.*\//, "")}
              </a>
            </p>
          ) : (
            <p>No video attached.</p>
          )}
          {media.photos.length > 4 && <p className="mt-1">{media.photos.length - 4} more photograph(s).</p>}
          <p className="mt-2">
            <Link href={`/admin/events?edit=${item.id}`} className="text-gold-deep hover:underline">
              Open in the editor
            </Link>
          </p>
        </div>
      </div>

      <ApprovalActions id={item.id} title={item.title} />
    </article>
  );
}

function mediaItemsCount(media: EventMedia): number {
  return (media.poster ? 1 : 0) + media.photos.length + (media.video ? 1 : 0);
}
