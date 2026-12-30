import Link from "next/link";
import { requireActor } from "@/lib/auth/guards";
import { q } from "@/lib/db";
import { Badge, ButtonLink, EmptyState, Stat } from "@/components/ui";
import { categoryLabel, formatGhs } from "@/lib/ops/finance";

export const metadata = { title: "My giving" };
export const dynamic = "force-dynamic";

type GivingRow = {
  id: string;
  amountPesewas: number;
  currency: string;
  category: string;
  paidOn: string;
  recordStatus: string;
  paymentStatus: string | null;
  receiptNo: string | null;
  paymentReference: string | null;
  channel: string | null;
};

function statusLabel(row: GivingRow): string {
  return row.paymentStatus ?? row.recordStatus;
}

function statusTone(status: string): "success" | "pending" | "warn" | "neutral" {
  if (status === "succeeded" || status === "verified") return "success";
  if (status === "pending" || status === "processing") return "pending";
  if (
    status === "failed" ||
    status === "cancelled" ||
    status === "expired" ||
    status === "needs_review" ||
    status === "refunded" ||
    status === "partially_refunded"
  ) return "warn";
  return "neutral";
}

function statusText(status: string): string {
  const labels: Record<string, string> = {
    succeeded: "Paid",
    verified: "Verified",
    pending: "Pending",
    processing: "Processing",
    failed: "Failed",
    cancelled: "Cancelled",
    expired: "Expired",
    needs_review: "Being checked",
    refunded: "Refunded",
    partially_refunded: "Partially refunded",
  };
  return labels[status] ?? "Recorded";
}

/**
 * A member may see only giving records that are explicitly linked to their
 * own authenticated profile. The profile ID comes from the server session,
 * never from a query parameter or form field.
 */
export default async function MyGivingPage() {
  const actor = await requireActor("/portal/giving");
  const rows = await q<GivingRow>(
    `SELECT g.id,
            g.amount_pesewas AS "amountPesewas",
            g.currency,
            g.category,
            to_char(g.paid_on, 'YYYY-MM-DD') AS "paidOn",
            g.status AS "recordStatus",
            p.status AS "paymentStatus",
            g.receipt_no AS "receiptNo",
            p.our_reference AS "paymentReference",
            p.channel
       FROM giving_records g
       LEFT JOIN payment_transactions p ON p.giving_record_id = g.id
      WHERE g.donor_profile_id = $1
      ORDER BY g.created_at DESC
      LIMIT 50`,
    [actor.id],
  );

  const confirmed = rows
    .filter((row) => row.paymentStatus === "succeeded" || row.recordStatus === "verified")
    .reduce((sum, row) => sum + Number(row.amountPesewas), 0);
  const awaiting = rows.filter((row) => {
    const status = statusLabel(row);
    return status === "pending" || status === "processing";
  }).length;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Member account</p>
          <h1 className="mt-2 font-display text-2xl text-fg">My giving</h1>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
            View giving records linked to your member account. A receipt appears only after an online
            payment has been verified, or the church office has verified a recorded contribution.
          </p>
        </div>
        <ButtonLink href="/giving">Give to OECI</ButtonLink>
      </header>

      <section className="card grid gap-5 p-5 sm:grid-cols-3">
        <Stat value={formatGhs(confirmed)} label="Confirmed in latest 50" />
        <Stat value={rows.length} label="Records shown" />
        <Stat value={awaiting} label="Awaiting confirmation" />
      </section>

      {rows.length === 0 ? (
        <EmptyState
          title="No giving records linked yet"
          body="When you give online while signed in, the record will appear here. Contributions sent directly by Mobile Money may need the church office to link them to your member account."
          action={<ButtonLink href="/giving">Go to giving</ButtonLink>}
        />
      ) : (
        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">Your recent records</h2>
            <p className="mt-1 text-[11.5px] text-muted">Showing the latest {rows.length} records linked to this account.</p>
          </div>
          <ul className="divide-y divide-line">
            {rows.map((row) => {
              const status = statusLabel(row);
              return (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-fg">{categoryLabel(row.category)}</p>
                    <p className="mt-1 text-[11.5px] text-muted">
                      {row.paidOn}
                      {row.channel ? ` · ${row.channel.replace(/_/g, " ")}` : ""}
                      {row.receiptNo ? ` · Receipt ${row.receiptNo}` : ""}
                    </p>
                    <div className="mt-2">
                      <Badge tone={statusTone(status)}>{statusText(status)}</Badge>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-display text-lg text-fg">{formatGhs(Number(row.amountPesewas))}</span>
                    {row.paymentReference && (
                      <Link
                        href={`/giving/result?ref=${encodeURIComponent(row.paymentReference)}`}
                        className="text-[11.5px] font-semibold text-gold-deep underline-offset-4 hover:underline"
                      >
                        View details
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <p className="text-[11.5px] leading-relaxed text-muted">
        This page shows only records linked to your account. It does not expose another member’s giving
        information. If a contribution you made is missing, contact the church office so it can be checked.
      </p>
    </div>
  );
}
