import { NextResponse } from "next/server";
import { rateLimit } from "@/lib/ratelimit";
import { getActor } from "@/lib/auth/session";
import { parseAmountToPesewas } from "@/lib/ops/finance";
import { defaultPaymentService, PaymentServiceError } from "@/lib/payments/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/payments/create
 *
 * Server-creates a payment for the configured provider and returns only the
 * browser-safe checkout handoff (Paystack Popup access code or local sandbox
 * URL). The amount is parsed here into integer pesewas —
 * anything the browser sends beyond amount/category/donor details is ignored.
 * When no provider is configured the endpoint answers 503 with an honest
 * message; the giving page does not render the form in that state, this is a
 * backstop, not the UX.
 */
export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!rateLimit(`giving-create:${ip}`, 10, 60 * 15).allowed) {
    return NextResponse.json(
      { ok: false, message: "Too many payment attempts. Please wait a little while and try again." },
      { status: 429 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, message: "The request could not be read." }, { status: 400 });
  }

  const amountRaw = typeof body.amount === "string" ? body.amount : "";
  const parsed = parseAmountToPesewas(amountRaw);
  if ("error" in parsed) {
    return NextResponse.json({ ok: false, message: parsed.error }, { status: 400 });
  }

  const service = defaultPaymentService();
  if (!service.config.enabled) {
    return NextResponse.json(
      { ok: false, message: service.config.reason, configured: false },
      { status: 503 },
    );
  }

  try {
    const actor = await getActor().catch(() => null);
    const result = await service.createPayment({
      amountPesewas: parsed.pesewas,
      category: typeof body.category === "string" ? body.category : "",
      donorName: typeof body.donorName === "string" ? body.donorName.slice(0, 120) : null,
      donorEmail: typeof body.donorEmail === "string" ? body.donorEmail.slice(0, 254) : null,
      donorPhone: typeof body.donorPhone === "string" ? body.donorPhone.slice(0, 40) : null,
      donorProfileId: actor?.id ?? null,
    });
    return NextResponse.json({
      ok: true,
      checkoutUrl: result.checkoutUrl,
      accessCode: result.accessCode,
      checkoutMode: result.checkoutMode,
      reference: result.reference,
      mode: result.mode,
    });
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      const status = error.code === "not_configured" ? 503 : 400;
      return NextResponse.json({ ok: false, message: error.message }, { status });
    }
    return NextResponse.json(
      { ok: false, message: "The payment could not be started. Please try again or use Mobile Money below." },
      { status: 500 },
    );
  }
}
