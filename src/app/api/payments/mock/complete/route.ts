import { NextResponse } from "next/server";
import { defaultPaymentService } from "@/lib/payments/service";
import { siteUrl } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/payments/mock/complete — sandbox result submission.
 * Guarded by the mock-provider check inside the service; with any real
 * provider configured this route refuses. On success it applies the outcome
 * through the exact verified path (receipt issued once, ledger verified)
 * and returns the donor to the result page.
 */
export async function POST(request: Request) {
  const service = defaultPaymentService();
  const base = siteUrl();
  if (service.config.provider !== "mock" || !service.config.enabled) {
    return NextResponse.redirect(new URL("/giving", base));
  }
  const form = await request.formData().catch(() => null);
  const reference = String(form?.get("reference") ?? "");
  const result = String(form?.get("result") ?? "");
  if (!/^OECI-PAY-[0-9]{8}-[0-9a-f]{16,64}$/.test(reference) || !["succeeded", "failed", "cancelled"].includes(result)) {
    return NextResponse.redirect(new URL("/giving", base));
  }
  await service
    .recordSandboxOutcome(reference, result as "succeeded" | "failed" | "cancelled")
    .catch(() => undefined);
  return NextResponse.redirect(
    new URL(`/giving/result?ref=${encodeURIComponent(reference)}`, base),
  );
}
