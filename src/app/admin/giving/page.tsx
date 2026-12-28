import { requireAdmin } from "@/lib/auth/guards";
import { Badge, EmptyState, Notice, Stat } from "@/components/ui";
import { GivingForm, VerifyGivingForm } from "@/components/admin/ops-forms";
import {
  PAYMENT_METHODS,
  categoryLabel,
  formatGhs,
  listGiving,
  methodLabel,
  providerStatus,
  summariseGiving,
} from "@/lib/ops/finance";
import { listRecentPayments } from "@/lib/payments/service";
import { ReconcilePaymentForm } from "@/components/admin/payment-admin-forms";
import Link from "next/link";

export const metadata = { title: "Giving" };
export const dynamic = "force-dynamic";

function monthStart(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export default async function GivingPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; method?: string }>;
}) {
  await requireAdmin("finance.view");
  const params = await searchParams;
  const to = params.to && ISO_DATE.test(params.to) ? params.to : new Date().toISOString().slice(0, 10);
  const from = params.from && ISO_DATE.test(params.from) ? params.from : monthStart();
  const method = PAYMENT_METHODS.some((entry) => entry.value === params.method) ? params.method : undefined;

  const records = await listGiving(from, to, method);
  const totals = summariseGiving(records);
  const provider = providerStatus();
  const onlinePayments = await listRecentPayments(25).catch(() => []);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl text-fg">Giving and reconciliation</h1>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-muted">
          Money is recorded after it arrives, against the Mobile Money reference on the statement. A
          hand-typed Mobile Money line is never shown as verified until the finance officer checks it
          against MTN and presses Verify.
        </p>
      </header>

      <Notice tone="info">
        {provider.liveCheckoutEnabled
          ? "Online giving is live. Provider-verified payments appear below and in the ledger as verified — only after server-side verification."
          : provider.configured
            ? `A payment provider is configured in ${provider.mode} mode (${provider.provider}). ${provider.reason}`
            : `No payment is taken on this site yet. ${provider.reason}`}
      </Notice>

      <section className="card overflow-hidden" aria-label="Online payments">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 className="text-[13px] font-semibold text-fg">Online payments</h2>
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/giving/categories" className="btn btn-ghost btn-sm">Giving categories</Link>
            <a href={`/admin/giving/payments/export?from=${from}&to=${to}`} className="btn btn-ghost btn-sm">
              Export payments CSV
            </a>
          </div>
        </div>
        {onlinePayments.length === 0 ? (
          <p className="px-5 py-4 text-[12.5px] text-muted">No online payments yet. Manual Mobile Money recording below is unaffected.</p>
        ) : (
          <ul className="divide-y divide-line">
            {onlinePayments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[13px] font-semibold text-fg">{formatGhs(payment.amountPesewas)}</p>
                    <Badge tone="neutral">{categoryLabel(payment.category)}</Badge>
                    <Badge
                      tone={
                        payment.status === "succeeded" ? "success"
                        : payment.status === "needs_review" ? "warn"
                        : payment.status === "failed" || payment.status === "cancelled" || payment.status === "expired" ? "warn"
                        : "pending"
                      }
                    >
                      {payment.status}
                    </Badge>
                    <span className="text-[10.5px] uppercase tracking-wide text-muted">{payment.provider}</span>
                  </div>
                  <p className="mt-0.5 break-all text-[11px] text-muted">
                    {payment.ourReference}
                    {payment.providerReference ? ` · provider ${payment.providerReference}` : ""}
                    {payment.receiptNo ? ` · ${payment.receiptNo}` : ""}
                    {payment.donorName ? ` · ${payment.donorName}` : ""}
                    {payment.createdAt ? ` · ${payment.createdAt.slice(0, 10)}` : ""}
                  </p>
                  {payment.status === "needs_review" && (
                    <p className="mt-0.5 text-[11px] text-danger-fg">
                      Provider amount did not match our record — check with the provider before issuing any receipt.
                    </p>
                  )}
                </div>
                {(payment.status === "pending" || payment.status === "processing" || payment.status === "needs_review") && (
                  <ReconcilePaymentForm reference={payment.ourReference} />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <form className="card flex flex-wrap items-end gap-3 p-4" method="get">
        <label className="text-[11.5px] font-medium text-muted">
          From
          <input type="date" name="from" defaultValue={from} className="field-input mt-1 h-9 text-[12px]" />
        </label>
        <label className="text-[11.5px] font-medium text-muted">
          To
          <input type="date" name="to" defaultValue={to} className="field-input mt-1 h-9 text-[12px]" />
        </label>
        <label className="text-[11.5px] font-medium text-muted">
          Method
          <select name="method" defaultValue={method ?? ""} className="field-input mt-1 h-9 text-[12px]">
            <option value="">All methods</option>
            {PAYMENT_METHODS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn btn-ghost btn-sm">
          Apply
        </button>
        <a
          href={`/admin/giving/export?from=${from}&to=${to}${method ? `&method=${method}` : ""}`}
          className="btn btn-ghost btn-sm"
        >
          Export CSV
        </a>
      </form>

      <section className="card grid gap-6 p-5 sm:grid-cols-4">
        <Stat value={formatGhs(totals.total)} label="Recorded" hint={`${totals.count} entries`} />
        <Stat value={formatGhs(totals.verified)} label="Verified against the statement" />
        <Stat value={formatGhs(totals.unverified)} label="Not yet verified" />
        <Stat value={formatGhs(totals.total === 0 ? 0 : Math.round(totals.total / Math.max(1, totals.count)))} label="Average entry" />
      </section>

      <div className="grid gap-5 lg:grid-cols-[0.9fr_1.4fr]">
        <section className="card p-5">
          <h2 className="text-[13px] font-semibold text-fg">Record money received</h2>
          <div className="mt-4">
            <GivingForm today={to} />
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="border-b border-rule px-5 py-4">
            <h2 className="text-[13px] font-semibold text-fg">
              Ledger {from} → {to} ({records.length})
            </h2>
          </div>
          {records.length === 0 ? (
            <div className="p-5">
              <EmptyState title="Nothing recorded in this period" body="Change the dates, or record the first entry." />
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {records.map((record) => (
                <li key={record.id} className="space-y-1.5 px-5 py-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[13px] font-semibold text-fg">{formatGhs(record.amountPesewas)}</p>
                    <Badge tone="neutral">{categoryLabel(record.category)}</Badge>
                    <Badge tone={record.status === "verified" ? "success" : record.status === "failed" ? "warn" : "pending"}>
                      {record.status}
                    </Badge>
                    <span className="text-[10.5px] text-muted">{record.paidOn}</span>
                  </div>
                  <p className="text-[11.5px] text-muted">
                    {methodLabel(record.method)}
                    {record.transactionRef ? ` · ref ${record.transactionRef}` : ""}
                    {record.receiptNo ? ` · ${record.receiptNo}` : ""}
                  </p>
                  <p className="text-[11.5px] text-muted">
                    {record.donorName ?? "Donor not named"}
                    {record.note ? ` · ${record.note}` : ""}
                  </p>
                  {record.method === "provider" ? (
                    <p className="mt-1 text-[11px] text-muted">Online payment — verified through the provider above.</p>
                  ) : (
                    <VerifyGivingForm id={record.id} status={record.status} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card p-5">
        <h2 className="text-[13px] font-semibold text-fg">By category</h2>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {totals.byCategory.length === 0 ? (
            <li className="text-[12px] text-muted">No entries in this period.</li>
          ) : (
            totals.byCategory.map((row) => (
              <li key={row.category} className="flex items-center justify-between border-b border-line pb-1.5 text-[12px]">
                <span className="text-muted">{categoryLabel(row.category)}</span>
                <span className="font-semibold text-fg">{formatGhs(row.amount)}</span>
              </li>
            ))
          )}
        </ul>
      </section>
    </div>
  );
}
