import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { PageHero } from "@/components/site/page-hero";
import { Badge, Notice } from "@/components/ui";
import { PrintButton } from "@/components/portal/print-button";
import { defaultPaymentService } from "@/lib/payments/service";
import { categoryLabel, formatGhs } from "@/lib/ops/finance";
import { paymentConfig } from "@/lib/payments/config";
import { CHURCH } from "@/lib/church";

export const metadata: Metadata = {
  title: "Giving result",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/**
 * Donor-facing payment result + digital receipt.
 *
 * This page reads ONLY the server-stored state. A receipt exists here solely
 * because the payment service verified the payment with the provider and
 * allocated a receipt number — a browser redirect can never conjure one.
 * For in-flight payments the page asks the server to re-verify once (which
 * is itself server-side) and otherwise reports the stored status honestly.
 */
export default async function GivingResultPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const { ref } = await searchParams;
  const config = paymentConfig();
  const service = defaultPaymentService();

  if (!ref || !/^OECI-PAY-[0-9]{8}-[0-9a-f]{16,64}$/.test(ref)) {
    return (
      <>
        <Breadcrumbs trail={[{ name: "Giving", path: "/giving" }, { name: "Result", path: "/giving/result" }]} />
        <PageHero eyebrow="Giving" title="We could not find that payment." intro="Check the reference on your confirmation, or contact the church office." />
      </>
    );
  }

  let status = await service.getPublicStatus(ref).catch(() => null);
  if (status && (status.status === "pending" || status.status === "processing") && config.enabled && config.provider !== "mock") {
    status = (await service.verifyAndApply(ref, { source: "callback" }).catch(() => null)) ?? status;
  }

  return (
    <>
      <Breadcrumbs trail={[{ name: "Giving", path: "/giving" }, { name: "Result", path: "/giving/result" }]} />
      <PageHero
        eyebrow="Giving"
        title="Thank you for giving."
        intro="This page shows the verified state held by the church office — it updates from the payment provider, not from messages on the phone you paid with."
      />
      <div className="container-page max-w-2xl py-14">
        {!status ? (
          <Notice tone="warning" title="Payment not found">
            We have no record of reference {ref}. If money left your wallet or card, please contact
            the church office on {CHURCH.contact.phone} with this reference — do not send again until we confirm.
          </Notice>
        ) : status.status === "succeeded" && status.receiptNo ? (
          <section className="card p-6 sm:p-8" aria-label="Payment receipt">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-xl text-fg">Receipt {status.receiptNo}</h2>
              <Badge tone="success">Verified</Badge>
            </div>
            <dl className="mt-5 space-y-2.5 text-[13.5px]">
              <div className="flex justify-between gap-4"><dt className="text-muted">Amount</dt><dd className="font-semibold text-fg">{formatGhs(status.amountPesewas)} {status.currency}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted">Category</dt><dd className="text-fg">{categoryLabel(status.category)}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted">Date</dt><dd className="text-fg">{status.paidOn}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted">Paid by</dt><dd className="text-fg">{status.channel ? status.channel.replace(/_/g, " ") : "Online payment"}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted">Reference</dt><dd className="break-all text-right text-fg">{status.reference}</dd></div>
            </dl>
            <p className="mt-5 text-[12px] leading-relaxed text-muted">
              {CHURCH.name} · {CHURCH.contact.phone}. Please keep this receipt
              reference. If anything above looks wrong, contact the church office.
            </p>
            <div className="mt-5 flex flex-wrap gap-3 print:hidden">
              <PrintButton label="Print / save receipt" />
              <Link href="/giving" className="btn btn-ghost btn-sm">Back to giving</Link>
            </div>
          </section>
        ) : (
          <section className="card p-6 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-xl text-fg">Payment {status?.status}</h2>
              <Badge tone={status?.status === "failed" || status?.status === "cancelled" ? "warn" : "pending"}>{status?.status}</Badge>
            </div>
            {status && (
              <dl className="mt-5 space-y-2.5 text-[13.5px]">
                <div className="flex justify-between gap-4"><dt className="text-muted">Amount</dt><dd className="font-semibold text-fg">{formatGhs(status.amountPesewas)} {status.currency}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-muted">Category</dt><dd className="text-fg">{categoryLabel(status.category)}</dd></div>
                <div className="flex justify-between gap-4"><dt className="text-muted">Reference</dt><dd className="break-all text-right text-fg">{status.reference}</dd></div>
              </dl>
            )}
            <p className="mt-5 text-[12.5px] leading-relaxed text-muted">
              {status?.status === "pending" || status?.status === "processing"
                ? "We are still confirming this payment with the provider. Please keep this page's reference and check back shortly — a receipt appears here only once the payment is verified. If money has left your wallet, it has not been lost; contact the office on " + CHURCH.contact.phone + " with the reference if it does not settle."
                : status?.status === "needs_review"
                  ? "This payment needs a check by the church office before a receipt can be issued. Please contact the office on " + CHURCH.contact.phone + " with the reference above."
                  : "This payment did not complete, and no receipt has been issued. If money left your wallet, contact the church office on " + CHURCH.contact.phone + " with the reference above before trying again."}
            </p>
            <div className="mt-5">
              <Link href="/giving" className="btn btn-ghost btn-sm">Back to giving</Link>
            </div>
          </section>
        )}
      </div>
    </>
  );
}
