import { requireAdmin } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { readRows } from "@/lib/db/normalise";
import { Badge, Notice } from "@/components/ui";
import { formatInTimezone } from "@/lib/academy/periods";
import { PrayerResponseForm } from "@/components/admin/prayer-form";
import {
  auditPrivatePrayerRead,
  canReadPrivatePrayer,
  normaliseVisibility,
  visibilityFilter,
} from "@/lib/prayer";

export const metadata = { title: "Prayer requests" };
export const dynamic = "force-dynamic";

export default async function PrayerAdminPage() {
  const actor = await requireAdmin("prayer.respond");

  // Especially-private requests are visible to the Head Pastor alone.
  const filter = visibilityFilter(actor);
  const requests = readRows<{
    id: string;
    requester_label: string | null;
    body: string;
    visibility: string;
    consent_publish: boolean;
    status: string;
    created_at: string;
    pastoral_note: string | null;
    assigned_name: string | null;
  }>(
    await q(
      `SELECT r.id, r.requester_label, r.body, r.visibility, r.consent_publish, r.status,
              r.created_at, r.pastoral_note, p.full_name AS assigned_name
         FROM prayer_requests r
         LEFT JOIN profiles p ON p.id = r.assigned_to
        WHERE ${filter.clause}
        ORDER BY (r.status = 'open') DESC, r.created_at DESC
        LIMIT 100`,
      filter.params,
    ),
  );

  // Record every private read — without the prayer text reaching the log.
  const privateIds = requests
    .filter((request) => normaliseVisibility(request.visibility) === "head_pastor")
    .map((request) => request.id);
  await auditPrivatePrayerRead(actor, privateIds);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Prayer requests</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          Confidential pastoral care. These requests are never published. Sharing a testimony requires
          the member&apos;s explicit consent, which is shown below where given.
        </p>
        {!canReadPrivatePrayer(actor) && (
          <p className="mt-2 max-w-2xl text-[12px] leading-relaxed text-muted">
            Requests marked <strong>especially private</strong> are addressed to the Head Pastor only
            and are not shown here.
          </p>
        )}
      </header>

      <Notice tone="info" title="Handling with care">
        Read only what you need to pray and respond. Do not copy requests elsewhere, and never discuss
        them outside the pastoral team.
      </Notice>

      <ul className="space-y-3">
        {requests.map((request) => (
          <li key={request.id} className="card p-5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[12.5px] font-semibold text-fg">
                {request.requester_label ?? "Anonymous"}
              </p>
              <Badge tone={request.status === "open" ? "gold" : "success"}>{request.status}</Badge>
              <Badge tone={normaliseVisibility(request.visibility) === "head_pastor" ? "ink" : "neutral"}>
                {normaliseVisibility(request.visibility) === "head_pastor" ? "Especially private — Head Pastor only" : "Pastoral team"}
              </Badge>
              {request.consent_publish && <Badge tone="success">Consented to share anonymously</Badge>}
              <span className="text-[10.5px] text-muted">{formatInTimezone(request.created_at)}</span>
            </div>
            <p className="mt-2 whitespace-pre-line text-[13px] leading-relaxed text-fg-soft">{request.body}</p>
            {request.pastoral_note && (
              <p className="mt-2 rounded-lg bg-subtle px-3 py-2 text-[12px] text-muted">
                <span className="font-semibold">Note:</span> {request.pastoral_note}
              </p>
            )}
            <div className="mt-3 border-t border-rule pt-3">
              <PrayerResponseForm requestId={request.id} currentNote={request.pastoral_note ?? ""} status={request.status} />
            </div>
          </li>
        ))}
        {requests.length === 0 && (
          <li className="card p-8 text-center text-[12.5px] text-muted">No prayer requests at the moment.</li>
        )}
      </ul>
    </div>
  );
}
