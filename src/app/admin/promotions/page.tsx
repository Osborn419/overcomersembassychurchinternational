import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { can } from "@/lib/rbac";
import { Badge } from "@/components/ui";
import {
  ArchivePromotionButton,
  PromotionApprovalControls,
  PromotionForm,
} from "@/components/admin/promotion-forms";
import { listPromotionCampaigns } from "@/lib/promotions/store";
import { PROMOTION_SLOT_LABELS } from "@/lib/promotions/model";
import { formatInTimezone } from "@/lib/academy/periods";

export const metadata = { title: "Media & promotions" };
export const dynamic = "force-dynamic";

function dateLabel(value: string | null): string {
  return value
    ? formatInTimezone(value, "Africa/Accra", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "no expiry";
}

export default async function PromotionsAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  const actor = await requireAdmin("promotions.manage");
  const params = await searchParams;
  const campaigns = await listPromotionCampaigns();
  const editing = campaigns.find((campaign) => campaign.id === params.edit);
  const pending = campaigns.filter((campaign) => campaign.approvalStatus === "pending" && !campaign.archivedAt);
  const canApprove = can(actor, "promotions.approve");

  return (
    <div className="space-y-6" data-testid="promotions-manager">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-fg">Media &amp; Promotions Manager</h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
            Prepare campaign artwork, destinations, schedules and fixed placements. Submissions stay
            private until the Super Admin approves them.
          </p>
        </div>
        <Badge tone={pending.length ? "pending" : "success"}>{pending.length} waiting</Badge>
      </header>

      {canApprove && pending.length > 0 && (
        <section className="card p-5" aria-labelledby="promotion-review-heading">
          <h2 id="promotion-review-heading" className="text-[13px] font-semibold text-fg">
            Promotions awaiting your approval
          </h2>
          <ul className="mt-4 space-y-4">
            {pending.map((campaign) => (
              <li key={campaign.id} className="rounded-[14px] border border-rule p-4" data-testid="pending-promotion">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg text-fg">{campaign.title}</h3>
                    <p className="mt-1 text-[11.5px] text-muted">
                      {campaign.destinationUrl} · {dateLabel(campaign.startsAt)} to {dateLabel(campaign.endsAt)}
                    </p>
                  </div>
                  <Link href={`/admin/promotions?edit=${campaign.id}`} className="text-[11.5px] font-semibold text-gold-deep hover:underline">
                    Review in editor
                  </Link>
                </div>
                <p className="mt-2 text-[12px] text-fg-soft">{campaign.description}</p>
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

      <div className="grid items-start gap-5 xl:grid-cols-[1fr_1.1fr]">
        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">All campaigns ({campaigns.length})</h2>
          </div>
          <ul className="divide-y divide-line">
            {campaigns.map((campaign) => (
              <li key={campaign.id} className="space-y-3 px-5 py-4" data-testid="promotion-campaign">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[12.5px] font-semibold text-fg">{campaign.title}</p>
                      <Badge tone={campaign.state === "live" ? "success" : campaign.state === "pending" ? "pending" : campaign.state === "rejected" ? "warn" : "neutral"}>
                        {campaign.state}
                      </Badge>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted">
                      {dateLabel(campaign.startsAt)} to {dateLabel(campaign.endsAt)}
                    </p>
                    <p className="mt-1 text-[11px] text-muted">
                      {campaign.placements.map((placement) => PROMOTION_SLOT_LABELS[placement.slot]).join(", ") || "No placements"}
                    </p>
                  </div>
                  <Link href={`/admin/promotions?edit=${campaign.id}`} className="shrink-0 text-[11.5px] font-semibold text-gold-deep hover:underline">
                    Edit
                  </Link>
                </div>
                {!campaign.archivedAt && <ArchivePromotionButton campaign={campaign} />}
              </li>
            ))}
            {campaigns.length === 0 && (
              <li className="px-5 py-8 text-center text-[12.5px] text-muted">No campaigns yet. Create the first draft in the editor.</li>
            )}
          </ul>
        </section>

        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">
            {editing ? `Edit ${editing.title}` : "Create a campaign"}
          </h2>
          <p className="mb-4 mt-1 text-[11.5px] leading-relaxed text-muted">
            Artwork uses the existing media library. A draft or submission is never publicly visible.
          </p>
          <PromotionForm key={editing?.id ?? "new"} campaign={editing} canApprove={canApprove} />
          {editing && (
            <Link href="/admin/promotions" className="mt-3 inline-block text-[11.5px] text-muted hover:text-fg">
              Cancel edit / create a new campaign
            </Link>
          )}
        </section>
      </div>
    </div>
  );
}
