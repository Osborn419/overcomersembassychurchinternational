import { NextResponse } from "next/server";
import { defaultPaymentService } from "@/lib/payments/service";
import { siteUrl } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/payments/callback — where the provider returns the donor.
 *
 * The query string is a HINT only (Paystack appends ?reference=, Flutterwave
 * appends ?transaction_id=&tx_ref=). Nothing here trusts it: the handler
 * re-verifies server-side with the provider API, applies the verified
 * outcome, and only then redirects to the status page that shows the stored
 * state — including a receipt, only if verification succeeded.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const reference =
    url.searchParams.get("reference") ?? url.searchParams.get("tx_ref") ?? "";
  const providerTransactionId = url.searchParams.get("transaction_id");
  const base = siteUrl();

  if (!/^OECI-PAY-[0-9]{8}-[0-9a-f]{16,64}$/.test(reference)) {
    return NextResponse.redirect(new URL("/giving", base));
  }

  const service = defaultPaymentService();
  if (service.config.enabled && service.config.provider !== "mock") {
    await service
      .verifyAndApply(reference, {
        providerTransactionId,
        source: "callback",
      })
      .catch(() => null);
  }
  return NextResponse.redirect(new URL(`/giving/result?ref=${encodeURIComponent(reference)}`, base));
}
